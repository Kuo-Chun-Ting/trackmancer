"""Create a full-length practice page without accessing a user's music library."""

from pathlib import Path
import sys

import numpy as np
from scipy.signal import resample_poly

from server import practice
from server.separation import Audio, OUTPUT_RATE
from tests.voices import MIXER_PAIRS, RATE, stems

VOCAL_MIX = Path(__file__).parent / 'fixtures' / 'voices' / 'mix.wav'
TEST_PLAYER = Path(__file__).resolve().parents[1] / '.test-dist' / 'index.html'


def practice_tracks(count: int, seconds: int) -> Audio:
    tracks = np.empty((count, seconds * OUTPUT_RATE), dtype='<f4')
    for index in range(count):
        pair = stems(MIXER_PAIRS[index], 8 * RATE)
        mix = resample_poly(pair.sum(axis=0), OUTPUT_RATE, RATE)
        tracks[index] = np.resize(mix, tracks.shape[1])
    return tracks


def main(path: Path, *, acappella: bool = False) -> None:
    practice.PLAYER = TEST_PLAYER
    tracks = practice_tracks(5, 8 if acappella else 180)
    title = '四部清唱' if acappella else '三分鐘</script><b>練習</b>'
    page = practice.build_practice(title, tracks, acappella=acappella)
    path.write_bytes(page)


if __name__ == '__main__':
    main(Path(sys.argv[1]), acappella='--acappella' in sys.argv[2:])
