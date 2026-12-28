"""Measure real harmony separation. Run with --strict to gate ten-second windows too."""
import sys

import numpy as np
from scipy.optimize import linear_sum_assignment
from scipy.signal import resample_poly

from server.separation import OUTPUT_RATE, OVERLAP_SECONDS, SEGMENT_SECONDS, _vespa, analysis_windows, separate
from tests.voices import Audio, RATE, mute_changes, stems, stereo_mix

# One song. The order is the intended high-to-low order, fixed before inference.
CASES = ('M1 M3', 'M1 M2', 'M1 M2 M3', 'H1 M1 M2 L1', 'H2 M4 M3 L2', 'H2 M1 M3 L1')


def correlations(reference: Audio, estimates: Audio) -> np.ndarray:
    with np.errstate(invalid='ignore'):
        return np.corrcoef(reference, estimates)[:len(reference), len(reference):]


def matching(corr: np.ndarray) -> np.ndarray:
    order = np.full(len(corr), -1)
    rows, cols = linear_sum_assignment(np.abs(corr), maximize=True)
    order[rows] = cols
    return order


def compare_windows(reference: Audio, voices: Audio, expected: np.ndarray,
                    windows: list[tuple[int, int]]) -> tuple[int, int]:
    independent = joint = 0
    for start, end in windows:
        corr = correlations(reference[:, start:end], voices[:, start:end])
        if not np.isfinite(corr).all():
            independent += 1
            joint += 1
            print(f'{start / OUTPUT_RATE:.3f}–{end / OUTPUT_RATE:.3f} 秒，無法確認配對')
            continue
        best = np.abs(corr).argmax(axis=1)
        paired = matching(corr)
        independent += int(not np.array_equal(best, expected))
        joint += int(not np.array_equal(paired, expected))
        if not np.array_equal(best, expected) or not np.array_equal(paired, expected):
            print(f'{start / OUTPUT_RATE:.3f}–{end / OUTPUT_RATE:.3f} 秒，逐部 {best + 1}，一對一 {paired + 1}')
    print(f'共 {len(windows)} 段，逐部不符 {independent} 段，一對一不符 {joint} 段')
    return independent, joint


def si_sdr(correlation: float) -> float:
    # For zero-mean signals, squared Pearson r is the fraction of projected energy.
    power = np.clip(correlation ** 2, 1e-15, 1 - 1e-15)
    return 10 * np.log10(power / (1 - power))


def diagnose(names: str, tracks: Audio, acappella: bool, strict: bool) -> bool:
    samples = stereo_mix(tracks)
    labels = names.split()
    mode = '清唱' if acappella else '預設'
    print(f'\nHow Long Choir · {names} · {len(samples) / RATE:.5f} 秒 · {mode}', flush=True)
    reference = resample_poly(tracks, OUTPUT_RATE, RATE, axis=1)
    original = resample_poly(samples[:, 0], OUTPUT_RATE, RATE)
    try:
        parts = separate(samples, acappella=acappella)
    except ValueError as error:
        print(error)
        return False
    voices = parts[:-1]
    print(f'參考 {len(labels)} 部，估計 {len(voices)} 部，另有殘音軌')
    if parts.shape[1] != len(original) or not np.isfinite(parts).all():
        print('長度或輸出數值錯誤')
        return False
    peak = np.max(np.abs(original - parts.sum(axis=0)))
    print(f'重組最大誤差 {peak:.3g}')
    passed = len(voices) == len(labels) and peak <= 1e-6
    levels = np.sqrt(np.mean(voices ** 2, axis=1))
    print('各估計人聲 RMS 相對最強人聲', (levels / levels.max()).round(3))
    corr = correlations(reference, voices)
    if not np.isfinite(corr).all():
        print('無法比對輸出')
        return False
    order = matching(corr)
    print('整段配對（0 表示缺少聲部）', order + 1)
    selective = report_voices(labels, reference, original, parts, corr, order)
    if np.any(order == -1):
        return False
    stable = check_windows(reference, voices, order, len(samples), strict)
    return passed and selective and stable and np.array_equal(order, np.arange(len(labels)))


def report_voices(labels: list[str], reference: Audio, original: Audio, parts: Audio,
                  corr: np.ndarray, order: np.ndarray) -> bool:
    passed = True
    baseline = correlations(reference, original[None, :])[:, 0]
    changes = mute_changes(reference, parts)
    print('每列關閉一個推桿，各欄為原始聲部投影變動 dB，保留殘音')
    print(changes.round(2))
    for i, track in enumerate(order):
        if track == -1:
            print(labels[i], '缺少對應聲部')
            passed = False
            continue
        score = si_sdr(corr[i, track])
        gain = score - si_sdr(baseline[i])
        target = changes[track, i]
        other = np.max(np.abs(np.delete(changes[track], i)))
        ok = target <= -10 and other <= 3
        print(f'{labels[i]} → 軌 {track + 1}，r {corr[i, track]:.3f}，SI-SDR {score:.2f} dB'
              f'（改善 {gain:+.2f}），目標 {target:+.2f} dB，其餘最大變動 {other:.2f} dB，'
              f'{"達標" if ok else "未達標"}')
        passed = passed and ok
    return passed


def check_windows(reference: Audio, voices: Audio, order: np.ndarray, frames: int, strict: bool) -> bool:
    length = reference.shape[1]
    print('各窗對照整段配對')
    hop = _vespa().hop
    windows = analysis_windows(frames, hop)
    print('實際推論窗', end=' ')
    _, swaps = compare_windows(reference, voices, order, [
        (round(a * OUTPUT_RATE / RATE), round(b * OUTPUT_RATE / RATE)) for a, b in windows
    ])
    step = (round(SEGMENT_SECONDS * RATE / hop) - round(OVERLAP_SECONDS * RATE / hop)) * hop
    boundaries = [round(i * OUTPUT_RATE / RATE) for i in range(0, frames, step)] + [length]
    print('不重疊窗', end=' ')
    _, disjoint = compare_windows(reference, voices, order, list(zip(boundaries, boundaries[1:])))
    print('十秒短窗', end=' ')
    short = 10 * OUTPUT_RATE
    independent, joint = compare_windows(reference, voices, order, [
        (a, min(a + short, length)) for a in range(0, length, short)
    ])
    return swaps == disjoint == 0 and (not strict or not (independent or joint))


def main() -> int:
    strict = '--strict' in sys.argv
    failed = []
    # Use the same starting point for the single-window control and the overlapping windows.
    cases = [(names, seconds * RATE, True) for names in CASES for seconds in (24, 32)]
    cases.extend([('M1 M3', seconds * RATE, False) for seconds in (24, 32)])
    hop = _vespa().hop
    window = round(SEGMENT_SECONDS * RATE / hop) * hop
    cases.extend([('H1 M2', window, True), ('H1 M2', window + 11, True)])
    for names, frames, acappella in cases:
        if not diagnose(names, stems(names, frames), acappella, strict):
            print('整組未通過')
            failed.append(f'{names} {frames} 幀 ' + ('清唱' if acappella else '預設'))
        else:
            print('整組通過')
    # Repeat complete 24-second phrases for a normal overlap across two full inference windows.
    length = 2 * window - round(OVERLAP_SECONDS * RATE / hop) * hop
    quartet = np.tile(stems('H2 M4 M3 L2', 24 * RATE), (1, 3))[:, :length]
    if not diagnose('H2 M4 M3 L2', quartet, True, strict):
        print('整組未通過')
        failed.append('H2 M4 M3 L2 重複樂句')
    else:
        print('整組通過')
    print(f'\n未通過 {len(failed)} / {len(cases) + 1} 組', failed)
    return int(bool(failed))


if __name__ == '__main__':
    raise SystemExit(main())
