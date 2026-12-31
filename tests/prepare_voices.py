"""Prepare a browser fixture from the bundled choir or an authorized local duet."""
from argparse import ArgumentParser
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import wave

import numpy as np
from scipy.signal import resample_poly
import soundfile as sf

from tests.voices import Audio, MIXER_PAIRS, RATE, stems, stereo_mix

ROOT = Path(__file__).parent / 'fixtures' / 'voices'


def read_duet(recording: Path, start: float) -> Audio:
    with sf.SoundFile(recording) as source:
        if start < 0 or source.frames < round((start + 8) * source.samplerate):
            raise ValueError('指定位置之後需要至少八秒真人二部和聲。')
        source.seek(round(start * source.samplerate))
        audio = source.read(8 * source.samplerate, dtype='float32', always_2d=True)
        audio = resample_poly(audio, RATE, source.samplerate, axis=0)
    if audio.shape[1] == 1:
        audio = audio.repeat(2, axis=1)
    if audio.shape != (8 * RATE, 2) or not np.isfinite(audio).all() or audio.std() < 1e-5:
        raise ValueError('錄音需要有聲音的單聲道或立體聲。')
    return audio


def write_wav(path: Path, audio: Audio) -> None:
    with wave.open(str(path), 'wb') as wav:
        wav.setparams((2, 2, RATE, 0, 'NONE', 'not compressed'))
        wav.writeframes(np.round(audio.clip(-1, 1) * 32767).astype('<i2').tobytes())


def write_browser_wavs(directory: Path, audio: Audio) -> None:
    write_wav(directory / 'mix.wav', audio)
    for index, pair in enumerate(MIXER_PAIRS):
        write_wav(directory / f'pair-{index}.wav', stereo_mix(stems(pair, 8 * RATE)))


def prepare(audio: Audio) -> None:
    ROOT.mkdir(mode=0o700, exist_ok=True)
    with TemporaryDirectory(dir=ROOT) as tmp:
        mix, movie = Path(tmp) / 'mix.wav', Path(tmp) / 'duet.webm'
        write_browser_wavs(Path(tmp), audio)
        subprocess.run([
            'ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x202338:s=320x200:r=25:d=8',
            '-i', str(mix), '-map', '0:v', '-map', '1:a', '-c:v', 'libvpx-vp9', '-deadline', 'realtime',
            '-c:a', 'libopus', '-b:a', '160k', str(movie),
        ], check=True)
        for file in Path(tmp).iterdir():
            file.replace(ROOT / file.name)


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    parser.add_argument('recording', nargs='?', type=Path, help='已確認有兩個以上真人聲部同時演唱的本機錄音')
    parser.add_argument('--start', type=float, default=0, help='八秒和聲片段的起點（秒）')
    parser.add_argument('--wav-only', action='store_true', help='只產生單元測試使用的 WAV，不需要 ffmpeg')
    args = parser.parse_args()
    if args.recording is None and args.start:
        parser.error('--start 只適用於指定本機錄音。')
    audio = read_duet(args.recording, args.start) if args.recording else stereo_mix(stems('M1 M3', 8 * RATE))
    if args.wav_only:
        ROOT.mkdir(mode=0o700, exist_ok=True)
        write_browser_wavs(ROOT, audio)
    else:
        prepare(audio)
