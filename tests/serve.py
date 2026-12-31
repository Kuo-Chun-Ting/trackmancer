"""Host a disposable catalogue with the same vocal recording used by the tab player."""

import json
import os
import sys
from pathlib import Path
from shutil import copyfile
from tempfile import TemporaryDirectory

import uvicorn

from server import practice
from .practice_fixture import TEST_PLAYER, VOCAL_MIX


def run() -> None:
    # Set before uvicorn imports server.app so the page and exports use the same test build.
    practice.PLAYER = TEST_PLAYER
    for name in ('TRACKMANCER_BUCKET', 'TRACKMANCER_REGION', 'TRACKMANCER_API_HOST', 'TRACKMANCER_FRONTEND_ORIGIN'):
        os.environ.pop(name, None)
    if sys.argv[1:] == ['--split']:
        from .prepare_voices import write_wav
        from .voices import RATE, stems, stereo_mix

        write_wav(TEST_PLAYER.with_name('cloud-duet.wav'), stereo_mix(stems('M1 M3', RATE * 4)))
        os.environ['TRACKMANCER_API_HOST'] = 'localhost'
        os.environ['TRACKMANCER_FRONTEND_ORIGIN'] = 'http://localhost:18971'
        uvicorn.run('server.app:app', host='127.0.0.1', port=18972, access_log=False)
        return
    with TemporaryDirectory() as directory:
        root = Path(directory)
        filename = '二部和聲.wav'
        copyfile(VOCAL_MIX, root / filename)
        (root / 'links.json').write_text(json.dumps({filename: 'https://example.org/choir'}))
        os.environ['TRACKMANCER_LIBRARY'] = directory
        uvicorn.run('server.app:app', host='127.0.0.1', port=18765, access_log=False)


if __name__ == '__main__':
    run()
