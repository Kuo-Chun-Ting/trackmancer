"""Create a full-length practice page without accessing a user's music library."""

from pathlib import Path
import sys

import numpy as np

from server.practice import build_practice
from server.separation import OUTPUT_RATE


def main(path: Path) -> None:
    time = np.arange(180 * OUTPUT_RATE) / OUTPUT_RATE
    tracks = np.empty((6, len(time)), dtype=np.float32)
    for i in range(len(tracks)):
        tracks[i] = 0.2 * np.sin(2 * np.pi * (300 + 55 * i) * time)
    page = build_practice('三分鐘</script><b>練習</b>', tracks, acappella=False)
    path.write_bytes(page)


if __name__ == '__main__':
    main(Path(sys.argv[1]))
