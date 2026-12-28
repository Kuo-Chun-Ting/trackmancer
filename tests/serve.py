"""Host a disposable catalogue with the same vocal recording used by the tab player."""

import json
import os
from pathlib import Path
from shutil import copyfile
from tempfile import TemporaryDirectory

import uvicorn

from server import practice
from .practice_fixture import TEST_PLAYER, VOCAL_MIX


def run() -> None:
    # Set before uvicorn imports server.app so the page and exports use the same test build.
    practice.PLAYER = TEST_PLAYER
    os.environ.pop('FADER_BUCKET', None)
    os.environ.pop('FADER_REGION', None)
    with TemporaryDirectory() as directory:
        root = Path(directory)
        filename = '二部和聲.wav'
        copyfile(VOCAL_MIX, root / filename)
        (root / 'links.json').write_text(json.dumps({filename: 'https://example.org/choir'}))
        os.environ['FADER_LIBRARY'] = directory
        uvicorn.run('server.app:app', host='127.0.0.1', port=18765, access_log=False)


if __name__ == '__main__':
    run()
