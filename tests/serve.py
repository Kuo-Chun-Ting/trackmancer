"""Host a disposable catalogue containing one synthetic mixture for browser tests."""

import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
from scipy.io.wavfile import write
import uvicorn

from .test_separation import make_mix


def run() -> None:
    with TemporaryDirectory() as directory:
        root = Path(directory)
        filename = '雙部滑音.wav'
        write(root / filename, 44100, np.round(make_mix() * 32767).astype('<i2'))
        (root / 'links.json').write_text(json.dumps({filename: 'https://example.org/choir'}))
        os.environ['FADER_LIBRARY'] = directory
        uvicorn.run('server.app:app', host='127.0.0.1', port=18765, access_log=False)


if __name__ == '__main__':
    run()
