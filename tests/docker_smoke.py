"""Run python -m tests.docker_smoke LOCAL_URL or python -m tests.docker_smoke API_URL FRONTEND_ORIGIN."""
import base64
from io import BytesIO
import json
import sys

import httpx
import numpy as np
from scipy.signal import resample_poly
import soundfile as sf

from tests.voices import RATE, Audio, stems, stereo_mix

PRACTICE = b'<script type="application/json" id="practice">'
OUTPUT_RATE = 24_000


def check_studio(origin: str) -> None:
    port = httpx.URL(origin).port
    if not port or port == 8765 or origin.rstrip('/') != f'http://localhost:{port}':
        raise SystemExit('請指定獨立的本機測試網址，例如 http://localhost:18766。')
    with httpx.Client(base_url=origin, trust_env=False, timeout=30) as client:
        page = client.get('/').raise_for_status().content
        assert PRACTICE not in page
        config = client.get('/api/config').raise_for_status().json()
        assert isinstance(config['sharing'], bool)
        assert client.get('/health').status_code == 204
        assert isinstance(client.get('/api/library').raise_for_status().json(), list)
        client.headers.update({'Origin': str(client.base_url).rstrip('/'), 'Content-Type': 'application/octet-stream'})
        tracks = check_separation(client)
        check_export(client, tracks)
    print(f'通過首頁、曲庫、真人和聲分離與離線匯出。人聲 {len(tracks) - 1} 軌，伴奏 1 軌。')


def check_api(api: str, frontend: str) -> None:
    # Arrange
    headers = {'Origin': frontend, 'Accept-Encoding': 'gzip'}
    with httpx.Client(base_url=api, headers=headers, trust_env=False, timeout=60) as client:
        # Act
        assert client.get('/health').status_code == 204
        for path in ('/', '/api/config', '/api/library', '/api/recording'):
            assert client.get(path).status_code == 404, path
        for path in ('/api/separate', '/api/practice'):
            preflight = client.options(path, headers={
                'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type',
            }).raise_for_status()
            assert preflight.headers['access-control-allow-origin'] == frontend
            assert 'POST' in preflight.headers['access-control-allow-methods']
            assert 'content-type' in preflight.headers['access-control-allow-headers'].lower()

        # Assert
        client.headers['Content-Type'] = 'application/octet-stream'
        tracks = check_separation(client, remote=True)
        check_export(client, tracks, remote=True)
    print(f'通過跨域分離、gzip 與離線匯出。人聲 {len(tracks) - 1} 軌，伴奏 1 軌。')


def check_response(response: httpx.Response, remote: bool) -> None:
    response.raise_for_status()
    if remote:
        assert response.headers['access-control-allow-origin'] == response.request.headers['origin']
        assert response.headers['content-encoding'] == 'gzip'
    else:
        assert 'content-encoding' not in response.headers


def check_separation(client: httpx.Client, *, remote: bool = False) -> Audio:
    mix = stereo_mix(stems('M1 M3', RATE * 4))
    pcm = np.rint(mix * 32767).astype('<i2')
    response = client.post('/api/separate?acappella=false', content=pcm.tobytes(), timeout=180)
    check_response(response, remote)
    if remote:
        assert 'x-parts' in response.headers['access-control-expose-headers'].lower()
    count = int(response.headers['X-Parts'])
    assert 3 <= count <= 5, f'預期至少兩條人聲與伴奏，共收到 {count} 軌。'
    tracks = np.frombuffer(response.content, dtype='<f4').reshape(count, 4 * OUTPUT_RATE)
    original = resample_poly(pcm[:, 0].astype(np.float32) / 32768, OUTPUT_RATE, RATE)
    np.testing.assert_allclose(tracks.sum(axis=0), original, rtol=0, atol=1e-6)
    return tracks


def check_export(client: httpx.Client, tracks: Audio, *, remote: bool = False) -> None:
    params = {'title': 'How Long Choir', 'count': len(tracks), 'acappella': False, 'publish': False}
    response = client.post('/api/practice', params=params, content=tracks.tobytes())
    check_response(response, remote)
    _, marker, data = response.content.partition(PRACTICE)
    assert marker, '匯出頁缺少內嵌音軌。'
    practice = json.loads(data.split(b'</script>', 1)[0])
    assert practice['title'] == params['title']
    for encoded, track in zip(practice['audio'], tracks, strict=True):
        decoded, rate = sf.read(BytesIO(base64.b64decode(encoded)))
        assert rate == OUTPUT_RATE
        np.testing.assert_allclose(decoded, track / practice['scale'], rtol=0, atol=1 / 32768)


if __name__ == '__main__':
    if len(sys.argv) == 2:
        check_studio(sys.argv[1])
    elif len(sys.argv) == 3:
        check_api(sys.argv[1], sys.argv[2])
    else:
        raise SystemExit(__doc__)
