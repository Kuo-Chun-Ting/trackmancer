from pathlib import Path
from unittest.mock import patch

import numpy as np
import pytest
from fastapi.testclient import TestClient

from server.app import create_app
from tests.practice_fixture import practice_tracks
from tests.voices import RATE, stems, stereo_mix

API_HOST = 'api.example.test'
FRONTEND = 'https://choir.example.test'
LOCAL = 'http://localhost:8765'
SEPARATE = '/api/separate'
PRACTICE = '/api/practice?title=demo&count=2&acappella=false'
UPLOAD = {'Content-Type': 'application/octet-stream'}


def deploy(monkeypatch: pytest.MonkeyPatch, host: str, origin: str) -> TestClient:
    monkeypatch.setenv('TRACKMANCER_API_HOST', host)
    monkeypatch.setenv('TRACKMANCER_FRONTEND_ORIGIN', origin)
    # The cloud ingress ends TLS, so the app receives plain HTTP.
    return TestClient(create_app(), base_url='http://' + API_HOST)


@pytest.fixture
def remote(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    return deploy(monkeypatch, API_HOST, FRONTEND)


@pytest.fixture
def local(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.delenv('TRACKMANCER_API_HOST', raising=False)
    monkeypatch.delenv('TRACKMANCER_FRONTEND_ORIGIN', raising=False)
    return TestClient(create_app(), base_url=LOCAL)


@pytest.mark.parametrize(('host', 'origin'), [
    (API_HOST, ''),
    ('', FRONTEND),
    ('https://' + API_HOST, FRONTEND),
    (API_HOST + ':443', FRONTEND),
    ('*.example.test', FRONTEND),
    (API_HOST, '*'),
    (API_HOST, 'https://*.example.test'),
    (API_HOST, 'http://choir.example.test'),
    (API_HOST, FRONTEND + '/'),
    # Browsers omit the default port, so this value would never match a request.
    (API_HOST, FRONTEND + ':443'),
    (API_HOST, 'http://localhost:80'),
])
def test_create_app_when_setting_is_missing_or_inexact_then_raises_value_error(
        monkeypatch: pytest.MonkeyPatch, host: str, origin: str) -> None:
    # Act & Assert
    with pytest.raises(ValueError, match='TRACKMANCER_'):
        deploy(monkeypatch, host, origin)


@pytest.mark.parametrize('origin', [FRONTEND, 'http://localhost:5173', 'http://127.0.0.1:5173'])
def test_create_app_when_frontend_origin_is_exact_then_allows_preflight(
        monkeypatch: pytest.MonkeyPatch, origin: str) -> None:
    # Arrange
    client = deploy(monkeypatch, API_HOST, origin)
    headers = {'Origin': origin, 'Access-Control-Request-Method': 'POST',
               'Access-Control-Request-Headers': 'content-type'}

    # Act
    response = client.options(SEPARATE, headers=headers)

    # Assert
    assert response.status_code == 200
    assert response.headers['access-control-allow-origin'] == origin
    assert 'POST' in response.headers['access-control-allow-methods']
    assert 'content-type' in response.headers['access-control-allow-headers'].lower()


# Without a song, a registered recording route would answer 422 instead of 404.
@pytest.mark.parametrize('path', ['/', '/api/config', '/api/library', '/api/recording'])
def test_create_app_when_deployed_separately_then_omits_local_routes(remote: TestClient, path: str) -> None:
    # Act
    response = remote.get(path)

    # Assert
    assert response.status_code == 404


@pytest.mark.parametrize('path', [SEPARATE, PRACTICE])
def test_check_request_when_sender_is_frontend_then_returns_readable_size_error(
        remote: TestClient, path: str) -> None:
    # Act
    response = remote.post(path, headers={**UPLOAD, 'Origin': FRONTEND})

    # Assert
    assert response.status_code == 413
    assert response.headers['access-control-allow-origin'] == FRONTEND
    assert response.headers['access-control-expose-headers'] == 'X-Parts'


@pytest.mark.parametrize('path', [SEPARATE, PRACTICE])
@pytest.mark.parametrize('sender', [
    {}, {'Origin': 'https://other.example.test'}, {'Origin': 'http://' + API_HOST},
])
def test_check_request_when_sender_is_not_frontend_then_refuses_upload(
        remote: TestClient, sender: dict[str, str], path: str) -> None:
    # Act
    response = remote.post(path, headers={**UPLOAD, **sender})

    # Assert
    assert response.status_code == 403
    assert 'access-control-allow-origin' not in response.headers


def test_check_request_when_running_locally_then_accepts_only_same_origin(local: TestClient) -> None:
    # Act
    same = local.post(SEPARATE, headers={**UPLOAD, 'Origin': LOCAL})
    foreign = local.post(SEPARATE, headers={**UPLOAD, 'Origin': FRONTEND})

    # Assert
    assert same.status_code == 413
    assert foreign.status_code == 403
    assert 'access-control-allow-origin' not in foreign.headers


@pytest.mark.parametrize(('encoding', 'compressed'), [('gzip', True), ('identity', False)])
def test_split_recording_when_client_negotiates_compression_then_preserves_float32(
        remote: TestClient, encoding: str, compressed: bool) -> None:
    # Arrange
    pcm = np.rint(stereo_mix(stems('M1 M3', RATE)) * 32767).astype('<i2')
    tracks = practice_tracks(3, 1)
    headers = {**UPLOAD, 'Origin': FRONTEND, 'Accept-Encoding': encoding}

    # Act
    with patch('server.app.separate', return_value=tracks):
        response = remote.post(SEPARATE, headers=headers, content=pcm.tobytes())

    # Assert
    assert response.status_code == 200
    assert response.headers['x-parts'] == '3'
    assert response.headers.get('content-encoding') == ('gzip' if compressed else None)
    # TestClient decodes the response like a browser. Compare the original bytes, including low bits.
    assert response.content == tracks.tobytes()


@patch('server.app.BUCKET', 'choir')
@patch('server.app.REGION', 'us-west-2')
def test_practice_when_deployed_separately_then_never_publishes(remote: TestClient) -> None:
    # Act
    response = remote.post(PRACTICE + '&publish=true', headers={**UPLOAD, 'Origin': FRONTEND})

    # Assert
    assert response.status_code == 403


@pytest.mark.parametrize(('host', 'status'), [(API_HOST, 204), ('localhost', 400)])
def test_health_when_deployed_separately_then_accepts_only_api_host(
        remote: TestClient, host: str, status: int) -> None:
    # Act
    response = remote.get('/health', headers={'Host': host})

    # Assert
    assert response.status_code == status


@pytest.mark.parametrize(('region', 'sharing'), [(None, False), ('us-west-2', True)])
def test_local_config_when_storage_settings_differ_then_reports_sharing(
        local: TestClient, region: str | None, sharing: bool) -> None:
    # Act
    with patch('server.app.BUCKET', 'choir'), patch('server.app.REGION', region):
        response = local.get('/api/config')

    # Assert
    assert response.json() == {'sharing': sharing}


def test_home_when_running_locally_then_serves_page_unchanged(local: TestClient, tmp_path: Path) -> None:
    # Arrange
    page = tmp_path / 'index.html'
    page.write_text('<head></head>')

    # Act
    with patch('server.app.PLAYER', page):
        response = local.get('/')

    # Assert
    assert response.content == page.read_bytes()
    assert response.headers['x-frame-options'] == 'DENY'
