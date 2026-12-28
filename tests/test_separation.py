from unittest.mock import MagicMock, patch

import numpy as np
import pytest
from numpy.typing import NDArray
from scipy.signal import resample_poly

from server.separation import SEGMENT_SECONDS, _match_overlap, separate

Audio = NDArray[np.float32]
RATE = 44_100


def make_mix() -> Audio:
    return _stereo(sum(_probes()))


def _stereo(mono: Audio) -> Audio:
    return np.column_stack((mono, mono))


def _probes() -> tuple[Audio, Audio, Audio]:
    time = np.arange(8 * RATE) / RATE
    rng = np.random.default_rng(17)
    low = _vowel(time, 151, 5.2, 1, rng)
    high = _vowel(time, 287, 4.9, 1.12, rng)
    pulse = 0.24 * np.sin(time * 2 * np.pi * 90) * np.exp(-10 * (time % 0.5))
    return high, low, pulse.astype(np.float32)


def _vowel(time: NDArray[np.float64], pitch: int, rate: float, scale: float,
           rng: np.random.Generator) -> Audio:
    # Sustained vowel glide with vibrato, changing formants and breaths.
    age = time % 1.23
    grid = np.arange(0, 10, 0.032)
    jitter = np.interp(time, grid, rng.normal(0, 0.004, len(grid)))
    hz = pitch * (1 + jitter + 0.009 * np.sin(2 * np.pi * rate * time)
                  - 0.1 * np.exp(-18 * age) + 0.21 * np.sin(time * 1.8 + scale * 5))
    phase = 2 * np.pi * np.cumsum(hz) / RATE
    envelope = np.clip(np.sin(np.pi * age / 1.23) * 3, 0, 1)
    formants = [
        (560 + 220 * np.sin(time * 5.1), 110, 1),
        (1670 + 450 * np.cos(time * 4.6), 155, 0.75),
        (2780 + 180 * np.sin(time * 2.1), 165, 0.5),
        (3550, 210, 0.35),
    ]
    sound = np.zeros_like(time)
    for harmonic in range(1, 24):
        gain = sum(g * np.exp(-((hz * harmonic - f * scale) / w) ** 2) for f, w, g in formants)
        sound += (0.09 + gain) * np.sin(harmonic * (phase + 0.15)) / harmonic ** 0.93
    breath = (1 - envelope) * rng.normal(0, 0.01, len(time))
    return (0.38 * (envelope * (sound + rng.normal(0, 0.002, len(time))) + breath)).astype(np.float32)


def test_separate_when_mixed_duet_then_muting_is_selective_and_sum_restores_song() -> None:
    # Arrange
    references = [np.tile(probe, 4) for probe in _probes()]
    samples = _stereo(sum(references))
    original = resample_poly(samples[:, 0], 24_000, RATE)

    # Act
    parts = separate(samples, acappella=False)

    # Assert
    assert parts.dtype == np.dtype('<f4')
    assert parts.shape == (3, 32 * 24_000)
    np.testing.assert_allclose(parts.sum(axis=0), original, rtol=0, atol=1e-6)
    for i in range(2):
        muted = np.delete(parts, i, axis=0).sum(axis=0)
        for j, reference in enumerate(references):
            probe = resample_poly(reference, 24_000, RATE)
            db = 20 * np.log10(abs(np.dot(muted, probe) / np.dot(original, probe)))
            print(f'mute {i}, reference {j}: {db:.2f} dB')
            if i == j:
                assert db <= -10
            else:
                assert abs(db) <= 3


def test_separate_when_single_singer_then_no_fake_harmony() -> None:
    # Arrange
    high, _, _ = _probes()

    # Act & Assert
    with pytest.raises(ValueError, match='兩個聲部'):
        separate(_stereo(high), acappella=True)


def test_separate_when_short_final_segment_then_keeps_original_duration() -> None:
    # Arrange
    high, low, _ = _probes()
    frames = round(SEGMENT_SECONDS * RATE / 256) * 256 + 11
    samples = _stereo(np.resize(high + low, frames))
    original = resample_poly(samples[:, 0], 24_000, RATE)

    # Act
    parts = separate(samples, acappella=True)

    # Assert
    assert parts.shape == (3, len(original))
    np.testing.assert_allclose(parts.sum(axis=0), original, rtol=0, atol=1e-6)


def test_separate_when_second_voice_is_residue_then_rejects_mix() -> None:
    # Arrange
    voice = np.linspace(-0.2, 0.2, RATE, dtype=np.float32)
    stub_model = MagicMock(hop=256)
    stub_model.separate.return_value = {
        'active': np.array([True, True]),
        'sources': np.stack([voice, 0.001 * voice]),
        'f0': np.array([[200.0], [400.0]]),
    }

    # Act & Assert
    with patch('server.separation._vespa', return_value=stub_model):
        with pytest.raises(ValueError, match='兩個聲部'):
            separate(_stereo(voice), acappella=True)


def test_separate_when_silent_then_rejects_before_inference() -> None:
    # Arrange
    silence = np.zeros((RATE * 2, 2), dtype=np.float32)

    # Act & Assert
    with pytest.raises(ValueError, match='音量'):
        separate(silence, acappella=False)


def test_match_overlap_when_two_voices_swap_then_restores_order_and_keeps_silent_slots() -> None:
    # Arrange
    first = np.array([[1, -1, 1, -1], [1, 1, -1, -1], [0, 0, 0, 0], [0, 0, 0, 0]], dtype=np.float32)
    second = first[[1, 0, 2, 3]] * 0.8

    # Act
    order = _match_overlap(first, second)

    # Assert
    np.testing.assert_array_equal(order, [1, 0, 2, 3])
