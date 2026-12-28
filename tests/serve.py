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
    if sys.argv[1:] == ['--sharing-page']:
        # Only render the configured home page. The live test server cannot publish.
        os.environ['TRACKMANCER_BUCKET'] = 'test-choir'
        os.environ['TRACKMANCER_REGION'] = 'us-west-2'
        from fastapi.testclient import TestClient
        from server.app import app

        response = TestClient(app, base_url='http://localhost:18765').get('/')
        response.raise_for_status()
        sys.stdout.buffer.write(response.content)
        return
    os.environ.pop('TRACKMANCER_BUCKET', None)
    os.environ.pop('TRACKMANCER_REGION', None)
    with TemporaryDirectory() as directory:
        root = Path(directory)
        filename = '二部和聲.wav'
        copyfile(VOCAL_MIX, root / filename)
        (root / 'links.json').write_text(json.dumps({filename: 'https://example.org/choir'}))
        os.environ['TRACKMANCER_LIBRARY'] = directory
        uvicorn.run('server.app:app', host='127.0.0.1', port=18765, access_log=False)


if __name__ == '__main__':
    run()
