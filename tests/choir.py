"""Run from the repository root with .venv/bin/python -m tests.choir.

Report short-window leakage separately from identity across inference segments.
Run with --strict to additionally fail on any short-window mismatch.
"""
import subprocess
import sys

import numpy as np
from numpy.typing import NDArray
from scipy.optimize import linear_sum_assignment
from scipy.signal import resample_poly

from server.separation import INPUT_RATE, OUTPUT_RATE, analysis_windows, _vespa, separate

Audio = NDArray[np.float32]
PARTS = ('女高音', '女低音', '男高音', '男低音')
SCORES = [('grace', 210.6, 7.2), ('silent', 151.5, 6), ('faithful', 329.75, 8)]


def render_reference(song: str, seconds: float) -> Audio:
    bundle = subprocess.check_output([
        'node_modules/.bin/esbuild', 'tests/score.ts', '--bundle', '--platform=node', '--format=esm',
    ])
    pcm = subprocess.check_output(['node', '--input-type=module', '-', song], input=bundle)
    return np.frombuffer(pcm, dtype='<f4').reshape(4, round(seconds * OUTPUT_RATE))


def split_mix(reference: Audio) -> Audio:
    mono = resample_poly(reference.mean(axis=0), INPUT_RATE, OUTPUT_RATE)
    pcm = np.round(mono.clip(-1, 1) * 32767).astype(np.float32) / 32768
    return separate(np.column_stack((pcm, pcm)), acappella=True)


def describe_changes(mapping: NDArray[np.intp]) -> str:
    return '、'.join(f'{PARTS[i]}→{PARTS[j]}' for i, j in enumerate(mapping) if i != j)


def compare_windows(reference: Audio, voices: Audio, windows: list[tuple[int, int]]) -> tuple[int, int]:
    independent = joint = 0
    for start, end in windows:
        label = f'{start / OUTPUT_RATE:.3f}–{end / OUTPUT_RATE:.3f} 秒'
        with np.errstate(invalid='ignore'):
            corr = np.corrcoef(reference[:, start:end], voices[:, start:end])[:4, 4:]
        if not np.isfinite(corr).all():
            print(label, '含靜音，無法確認配對')
            independent += 1
            joint += 1
            continue
        best = describe_changes(corr.argmax(axis=1))
        rows, cols = linear_sum_assignment(corr, maximize=True)
        matched = describe_changes(cols)
        independent += bool(best)
        joint += bool(matched)
        if best or matched:
            advantage = corr[rows, cols].sum() - corr.trace()
            print(f'{label}，逐部 {best or "一致"}，一對一 {matched or "一致"}，'
                  f'最佳配對比原順序高 {advantage:.4f}')
    print(f'共 {len(windows)} 段，逐部不符 {independent} 段，一對一配對不符 {joint} 段')
    return independent, joint


def intervals(length: int, offset: float, step: float) -> list[tuple[int, int]]:
    boundaries = np.arange(offset, length / OUTPUT_RATE, step)
    return [(round(t * OUTPUT_RATE), min(length, round((t + step) * OUTPUT_RATE))) for t in boundaries]


def report_attenuation(reference: Audio, parts: Audio) -> None:
    summed = parts.sum(axis=0)
    projections = reference @ summed
    print('各部依次歸零後，相對於原混音的投影變動 dB，列為靜音軌，欄為參考聲部')
    for name, track in zip(PARTS, parts[:-1]):
        change = (reference @ (summed - track)) / projections
        print(name, np.round(20 * np.log10(abs(change)), 2))


def diagnose(reference: Audio, parts: Audio, intro: float) -> bool:
    voices = parts[:-1]
    if voices.shape != reference.shape:
        print(f'無法逐部比對，原譜 {reference.shape}，分離結果 {voices.shape}')
        return False
    print('全曲相關矩陣，列為原聲部，欄為依音高排列的輸出')
    print(np.corrcoef(reference, voices)[:4, 4:].round(3))
    report_attenuation(reference, parts)

    length = reference.shape[1]
    windows = analysis_windows(round(length * INPUT_RATE / OUTPUT_RATE), _vespa().hop)
    print('實際推論範圍，含重疊與最後一段')
    _, swaps = compare_windows(reference, voices, [
        (round(a * OUTPUT_RATE / INPUT_RATE), round(b * OUTPUT_RATE / INPUT_RATE)) for a, b in windows
    ])
    step = windows[1][0] / INPUT_RATE
    print(f'另以 {step:.6f} 秒為步長，不重疊')
    _, disjoint = compare_windows(reference, voices, intervals(length, 0, step))
    print(f'短窗 10 秒，略過 {intro} 秒引子')
    independent, joint = compare_windows(reference, voices, intervals(length, intro, 10))
    return swaps == disjoint == 0 and ('--strict' not in sys.argv or not (independent or joint))


def main() -> int:
    failed = []
    for song, seconds, intro in SCORES:
        print(f'\n{song}，全長 {seconds} 秒', flush=True)
        reference = render_reference(song, seconds)
        try:
            parts = split_mix(reference)
        except ValueError as error:
            print(error)
            failed.append(song)
            continue
        if not diagnose(reference, parts, intro):
            failed.append(song)
    print('未符合指定配對條件的曲目', failed)
    return int(bool(failed))


if __name__ == '__main__':
    raise SystemExit(main())
