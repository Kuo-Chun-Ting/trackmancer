from functools import cache
from pathlib import Path

import numpy as np
import torch
from demucs.apply import BagOfModels, apply_model
from demucs.pretrained import get_model
from numpy.typing import NDArray
from scipy.optimize import linear_sum_assignment
from scipy.signal import resample_poly
from vespa import VESPA

Audio = NDArray[np.float32]
INPUT_RATE = 44_100
OUTPUT_RATE = 24_000
MAX_VOICES = 4
MAX_TRACK_SECONDS = 1_800
SEGMENT_SECONDS = 30
OVERLAP_SECONDS = 3
WEIGHTS = Path(__file__).resolve().parents[1] / '.weights'
NO_VOCALS = '無法辨識人聲。請換一段人聲較清楚的錄音。'

torch.set_num_threads(4)


def separate(samples: Audio, *, acappella: bool) -> Audio:
    if samples.ndim != 2 or samples.shape[1] != 2 or not np.isfinite(samples).all():
        raise ValueError('音訊資料不完整，請重新選曲。')
    if not INPUT_RATE <= len(samples) <= 600 * INPUT_RATE:
        raise ValueError('錄音需介於 1 秒與 10 分鐘之間。')
    mono = samples.mean(axis=1)
    level = float(mono.std())
    if level < 1e-5:
        raise ValueError('音量太低，無法分析聲部。')

    vocals = mono if acappella else _extract_vocals(samples, level)
    if not np.isfinite(vocals).all() or vocals.std() < level * 0.01:
        raise ValueError(NO_VOCALS)
    voices = _split_voices(vocals, level)[:MAX_VOICES]
    if not acappella and len(voices) < 2:
        # Retain the complete vocal stem even when individual pitches cannot be tracked.
        voices = [vocals]
    if not voices:
        raise ValueError(NO_VOCALS)
    tracks = len(voices) + 1
    if tracks * len(samples) > MAX_TRACK_SECONDS * INPUT_RATE:
        raise ValueError(f'共 {tracks} 軌，請縮短至 {MAX_TRACK_SECONDS // tracks} 秒以內。')

    original = resample_poly(mono, OUTPUT_RATE, INPUT_RATE)
    parts = np.empty((tracks, len(original)), dtype='<f4')
    for index, voice in enumerate(voices):
        parts[index] = resample_poly(voice, OUTPUT_RATE, INPUT_RATE)
    # Keep all material the estimated voices miss, including accompaniment.
    parts[-1] = original - parts[:-1].sum(axis=0)
    return parts


def _extract_vocals(samples: Audio, level: float) -> Audio:
    model = _demucs()
    stereo = torch.from_numpy(samples.T.copy())
    mean = stereo.mean()
    predictions = apply_model(model, ((stereo - mean) / level)[None], shifts=0)
    vocals = predictions[0, model.sources.index('vocals')].mean(0) * level + mean
    return vocals.numpy()


def analysis_windows(length: int, hop: int) -> list[tuple[int, int]]:
    window = round(SEGMENT_SECONDS * INPUT_RATE / hop) * hop
    if length <= window:
        return [(0, length)]
    step = window - round(OVERLAP_SECONDS * INPUT_RATE / hop) * hop
    windows = [(start, start + window) for start in range(0, length - window, step)]
    return [*windows, (length - window, length)]


def _split_voices(vocals: Audio, level: float) -> list[Audio]:
    model = _vespa()
    result = _separate_overlaps(model, vocals)
    voices: list[tuple[float, Audio]] = []
    for slot in np.flatnonzero(result['active']):
        voice = result['sources'][slot, :len(vocals)]
        # Ignore nearly silent estimates below -40 dB relative to the mix.
        if not np.isfinite(voice).all() or voice.std() < level * 0.01:
            continue
        pitch = result['f0'][slot]
        voices.append((float(np.median(pitch[pitch > 0])), voice))
    return [voice for _, voice in sorted(voices, key=lambda pair: pair[0], reverse=True)]


def _separate_overlaps(model: VESPA, vocals: Audio) -> dict[str, np.ndarray]:
    windows = analysis_windows(len(vocals), model.hop)
    if len(windows) == 1:
        return model.separate(vocals, INPUT_RATE, segment_sec=SEGMENT_SECONDS)

    # Run VESPA's timbre matching on full windows, adding context before a short tail.
    chunks = np.concatenate([vocals[start:end] for start, end in windows])
    result = model.separate(chunks, INPUT_RATE, segment_sec=SEGMENT_SECONDS)
    waves = np.split(result['sources'], len(windows), axis=1)
    pitches = np.split(result['f0'], len(windows), axis=1)
    sources = np.empty((len(waves[0]), len(vocals)), dtype=np.float32)
    end = windows[0][1]
    sources[:, :end] = waves[0]
    paths = [pitches[0]]
    for (start, stop), wave, pitch in zip(windows[1:], waves[1:], pitches[1:]):
        overlap = end - start
        order = _match_overlap(sources[:, start:end], wave[:, :overlap])
        fade = np.linspace(0, 1, overlap, dtype=np.float32)
        sources[:, start:end] += (wave[order, :overlap] - sources[:, start:end]) * fade
        sources[:, end:stop] = wave[order, overlap:]
        paths.append(pitch[order, round(overlap / model.hop):])
        end = stop
    f0 = np.concatenate(paths, axis=1)
    return {'sources': sources, 'f0': f0, 'active': (f0 > 0).mean(axis=1) >= 0.02}


def _match_overlap(left: Audio, right: Audio) -> NDArray[np.intp]:
    # Prefer the existing timbre alignment when the shared phrase is ambiguous.
    power = np.sum(left**2, axis=1)[:, None] + np.sum(right**2, axis=1)
    score = 2 * (left @ right.T) / np.maximum(power, 1e-9)
    _, order = linear_sum_assignment(score + np.eye(len(left)) * 0.5, maximize=True)
    return order


@cache
def _demucs() -> BagOfModels:
    return get_model('htdemucs')


@cache
def _vespa() -> VESPA:
    return VESPA.from_pretrained(str(WEIGHTS / 'vespa'), transcriber=str(WEIGHTS / 'm0tet'), device='cpu')
