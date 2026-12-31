from unittest.mock import MagicMock, patch

import numpy as np
import pytest
from scipy.signal import resample_poly

from server.separation import OUTPUT_RATE, SEGMENT_SECONDS, _match_overlap, separate
from tests.voices import MIXER_PAIRS, RATE, mute_changes, stems, stereo_mix


def test_separate_when_mixed_duet_then_muting_is_selective_and_sum_restores_song() -> None:
    # Arrange
    tracks = stems('M1 M3')
    samples = stereo_mix(tracks)
    original = resample_poly(samples[:, 0], OUTPUT_RATE, RATE)
    reference = resample_poly(tracks, OUTPUT_RATE, RATE, axis=1)

    # Act
    parts = separate(samples, acappella=False)

    # Assert
    assert parts.dtype == np.dtype('<f4')
    np.testing.assert_allclose(parts.sum(axis=0), original, rtol=0, atol=1e-6)
    changes = mute_changes(reference, parts)
    assert parts.shape == (3, 32 * OUTPUT_RATE), f'靜音後各原聲部變動 dB\n{changes}'
    assert np.all(changes.diagonal() <= -10), changes
    assert np.all(np.abs(changes[[0, 1], [1, 0]]) <= 3), changes


def test_separate_when_five_voices_are_detected_then_first_four_and_remainder_restore_song() -> None:
    # Arrange. Stand in for the five ordered model outputs with real vocal pairs.
    groups = [stems(pair, 2 * RATE).sum(axis=0) / 6 for pair in MIXER_PAIRS]
    samples = stereo_mix(np.stack(groups))
    expected = resample_poly(np.stack([*groups[:4], groups[4] + groups[5]]), OUTPUT_RATE, RATE, axis=1)

    # Act
    with patch('server.separation._split_voices', return_value=groups[:5]):
        parts = separate(samples, acappella=True)

    # Assert
    np.testing.assert_allclose(parts, expected, rtol=0, atol=1e-6)
    np.testing.assert_allclose(parts.sum(axis=0), resample_poly(samples[:, 0], OUTPUT_RATE, RATE), atol=1e-6)


def test_separate_when_model_reports_one_voice_then_no_fake_harmony() -> None:
    # Arrange. A model decision is simulated, never a solo recording.
    samples = stereo_mix(stems('M1 M3', RATE * 2))
    stub_model = MagicMock(hop=256)
    stub_model.separate.return_value = {
        'active': np.array([True]), 'sources': samples[:, 0][None, :], 'f0': np.array([[330.0]]),
    }

    # Act
    with patch('server.separation._vespa', return_value=stub_model):
        parts = separate(samples, acappella=True)

    # Assert
    assert parts.shape == (2, OUTPUT_RATE * 2)
    np.testing.assert_allclose(parts[0], resample_poly(samples[:, 0], OUTPUT_RATE, RATE), atol=1e-6)
    np.testing.assert_allclose(parts[1], 0, atol=1e-6)


def test_separate_when_short_final_segment_then_keeps_original_duration() -> None:
    # Arrange
    frames = round(SEGMENT_SECONDS * RATE / 256) * 256 + 11
    samples = stereo_mix(stems('H1 M2', frames))
    original = resample_poly(samples[:, 0], OUTPUT_RATE, RATE)

    # Act
    parts = separate(samples, acappella=True)

    # Assert
    np.testing.assert_allclose(parts.sum(axis=0), original, rtol=0, atol=1e-6)
    assert parts.shape == (3, len(original))


def test_separate_when_second_voice_is_residue_then_keeps_one_voice() -> None:
    # Arrange
    samples = stereo_mix(stems('M1 M3', RATE * 2))
    voice = samples[:, 0]
    stub_model = MagicMock(hop=256)
    stub_model.separate.return_value = {
        'active': np.array([True, True]),
        'sources': np.stack([voice, 0.001 * voice]),
        'f0': np.array([[330.0], [220.0]]),
    }

    # Act
    with patch('server.separation._vespa', return_value=stub_model):
        parts = separate(samples, acappella=True)

    # Assert
    assert parts.shape == (2, OUTPUT_RATE * 2)
    np.testing.assert_allclose(parts[0], resample_poly(samples[:, 0], OUTPUT_RATE, RATE), atol=1e-6)
    np.testing.assert_allclose(parts[1], 0, atol=1e-6)


def test_separate_when_too_quiet_then_rejects_before_inference() -> None:
    # Arrange
    quiet = stereo_mix(stems('M1 M3', RATE * 2)) * 1e-6

    # Act & Assert
    with patch('server.separation._extract_vocals') as mock_extract:
        with pytest.raises(ValueError, match='音量'):
            separate(quiet, acappella=False)
        mock_extract.assert_not_called()


def test_match_overlap_when_two_voices_swap_then_restores_order_and_keeps_silent_slots() -> None:
    # Arrange
    pair = stems('M1 M3', 3 * RATE)
    first = np.vstack([pair, pair * 0])
    second = first[[1, 0, 2, 3]] * 0.8

    # Act
    order = _match_overlap(first, second)

    # Assert
    np.testing.assert_array_equal(order, [1, 0, 2, 3])


@pytest.mark.parametrize('detected', [0, 1])
def test_separate_when_harmony_is_unclear_then_preserves_full_vocal_stem(detected: int) -> None:
    # Arrange. Each group contains two overlapping human parts.
    vocals = stems('M1 M3', RATE * 2).sum(axis=0)
    remainder = stems('H1 L2', RATE * 2).sum(axis=0)
    samples = stereo_mix(np.stack([vocals, remainder]))
    estimates = [vocals * 0.6] if detected else []

    # Act
    with patch('server.separation._extract_vocals', return_value=vocals), \
            patch('server.separation._split_voices', return_value=estimates):
        parts = separate(samples, acappella=False)

    # Assert
    expected = resample_poly(np.stack([vocals, remainder]), OUTPUT_RATE, RATE, axis=1)
    np.testing.assert_allclose(parts, expected, rtol=0, atol=1e-6)


def test_separate_when_no_vocals_are_detected_then_rejects_empty_estimates() -> None:
    # Arrange
    samples = stereo_mix(stems('M1 M3', RATE * 2))

    # Act & Assert
    with patch('server.separation._extract_vocals', return_value=samples[:, 0] * 0):
        with pytest.raises(ValueError, match='無法辨識人聲'):
            separate(samples, acappella=False)
    with patch('server.separation._split_voices', return_value=[]):
        with pytest.raises(ValueError, match='無法辨識人聲'):
            separate(samples, acappella=True)
