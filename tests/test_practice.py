from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from server.app import app
from server.practice import publish_practice
from tests.practice_fixture import TEST_PLAYER, practice_tracks

ORIGIN = 'http://localhost:18765'


def test_publish_practice_when_given_page_then_limits_access_to_one_object() -> None:
    # Arrange
    mock_storage = MagicMock()
    mock_storage.generate_presigned_url.return_value = 'https://example.test/temporary'
    with patch('server.practice.boto3.client', return_value=mock_storage):
        # Act
        url = publish_practice(b'page', 'choir', 'us-west-2')

    # Assert
    uploaded = mock_storage.put_object.call_args.kwargs
    assert uploaded['Body'] == b'page' and uploaded['Bucket'] == 'choir'
    assert uploaded['Key'].startswith('practices/') and uploaded['Key'].endswith('.html')
    assert 'ACL' not in uploaded and uploaded['ContentDisposition'] == 'inline'
    mock_storage.generate_presigned_url.assert_called_once_with(
        'get_object', Params={'Bucket': 'choir', 'Key': uploaded['Key']}, ExpiresIn=604800)
    assert url == 'https://example.test/temporary'


@patch('server.practice.PLAYER', TEST_PLAYER)
def test_practice_when_exporting_locally_then_never_publishes_without_opt_in() -> None:
    # Arrange
    client = TestClient(app, base_url=ORIGIN)
    data = practice_tracks(3, 1).tobytes()
    url = '/api/practice?title=demo&count=3&acappella=false'
    headers = {'Origin': ORIGIN, 'Content-Type': 'application/octet-stream'}

    # Act
    with patch('server.app.publish_practice') as mock_publish, patch('server.app.BUCKET', None):
        local = client.post(url, headers=headers, content=data)
        unconfigured = client.post(url + '&publish=true', headers=headers, content=data)
        wrong_origin = client.post(url, headers={**headers, 'Origin': 'https://example.test'}, content=data)
        oversized = client.post(url, headers={**headers, 'Content-Length': '200000000'}, content=data)
        too_many = client.post(url.replace('count=3', 'count=6'), headers=headers,
                               content=practice_tracks(6, 1).tobytes())

    # Assert
    assert local.status_code == 200 and 'id="practice"' in local.text
    assert unconfigured.status_code == wrong_origin.status_code == 403
    assert oversized.status_code == too_many.status_code == 413
    mock_publish.assert_not_called()


@pytest.mark.parametrize('count', [2, 3])
@patch('server.practice.PLAYER', TEST_PLAYER)
def test_practice_when_publishing_then_returns_only_link_to_packaged_page(count: int) -> None:
    # Arrange
    client = TestClient(app, base_url=ORIGIN)
    headers = {'Origin': ORIGIN, 'Content-Type': 'application/octet-stream'}
    data = practice_tracks(count, 1).tobytes()
    url = f'/api/practice?title=demo&count={count}&acappella=false&publish=true'

    # Act
    with patch('server.app.BUCKET', 'choir'), patch('server.app.REGION', 'us-west-2'), \
            patch('server.app.publish_practice', return_value='https://example.test/url') as mock_publish:
        response = client.post(url, headers=headers, content=data)

    # Assert
    assert response.status_code == 200 and response.text == 'https://example.test/url'
    mock_publish.assert_called_once()
    page, bucket, region = mock_publish.call_args.args
    assert bucket == 'choir' and region == 'us-west-2'
    assert b'<script type="application/json" id="practice">' in page
    assert response.headers['cache-control'] == 'no-store'
