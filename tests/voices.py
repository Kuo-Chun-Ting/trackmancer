"""Synchronized takes from the CC0 How Long Choir pack. See fixtures/how-long/README.md."""
from pathlib import Path

import numpy as np
import soundfile as sf
from numpy.typing import NDArray

RATE = 44_100
Audio = NDArray[np.float32]
# The first four pairs use eight distinct takes. Every mixer input contains harmony.
MIXER_PAIRS = ('M1 M3', 'H1 L2', 'H2 M4', 'M2 L1', 'M2 M3', 'H2 M3')
PACK = Path(__file__).parent / 'fixtures' / 'how-long'
TAKES = {
    'H1': 679482, 'H2': 679479,
    'M1': 679484, 'M2': 679480, 'M3': 679478, 'M4': 679483,
    'L1': 679485, 'L2': 679481,
}


def stems(names: str, frames: int = 32 * RATE) -> Audio:
    """Read the same interval of each take, preserving the original level differences."""
    labels = names.split()
    if len(set(labels)) != len(labels) or len(labels) < 2:
        raise ValueError('需要至少兩條不同的演唱分軌。')
    tracks = []
    for label in labels:
        wave, rate = sf.read(PACK / f'{TAKES[label]}.ogg', frames=frames,
                             dtype='float32', always_2d=True)
        if rate != RATE or len(wave) != frames or not np.isfinite(wave).all():
            raise ValueError(f'{label} 錄音不完整或取樣率不符。')
        tracks.append(wave.mean(axis=1))
    audio = np.stack(tracks)
    # Detect a missing or non-overlapping take before inference. Pitch was checked separately.
    blocks = frames // (RATE // 10)
    levels = audio[:, :blocks * (RATE // 10)].reshape(len(tracks), blocks, -1).std(axis=2)
    active = levels > levels.max(axis=1, keepdims=True) * 0.07
    if active.all(axis=0).mean() < 0.5:
        raise ValueError(f'{names} 的共同演唱區段不足。')
    return audio * (0.86 / np.abs(audio.sum(axis=0)).max())


def stereo_mix(tracks: Audio) -> Audio:
    mono = tracks.sum(axis=0)
    return np.column_stack((mono, mono))


def mute_changes(reference: Audio, parts: Audio) -> NDArray[np.float64]:
    """Rows are the faders turned off, columns are original takes. Keep the residual on."""
    ref = reference.astype(np.float64)
    full = parts.sum(axis=0, dtype=np.float64)
    remaining = full - parts[:-1]
    with np.errstate(divide='ignore'):
        return 20 * np.log10(np.abs((remaining @ ref.T) / (ref @ full)))
