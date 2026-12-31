from hashlib import sha256
from http.client import IncompleteRead
from io import BytesIO
from pathlib import Path
from unittest.mock import patch

import pytest

from server.prepare_models import download


def test_download_when_cache_matches_then_skips_network(tmp_path: Path) -> None:
    # Arrange
    target = tmp_path / 'config.json'
    target.write_bytes(b'{}')

    # Act
    with patch('server.prepare_models.urlopen') as mock_open:
        download('https://example.invalid/config.json', target, sha256(b'{}').hexdigest())

    # Assert
    mock_open.assert_not_called()


def test_download_when_interrupted_then_installs_only_verified_file(tmp_path: Path) -> None:
    # Arrange
    target = tmp_path / 'model' / 'config.json'
    responses = [IncompleteRead(b'{'), BytesIO(b'{'), BytesIO(b'{}')]

    # Act
    with patch('server.prepare_models.urlopen', side_effect=responses):
        download('https://example.invalid/config.json', target, sha256(b'{}').hexdigest())

    # Assert
    assert target.read_bytes() == b'{}'
    assert list(target.parent.iterdir()) == [target]


def test_download_when_checksum_keeps_failing_then_preserves_existing_file(tmp_path: Path) -> None:
    # Arrange
    target = tmp_path / 'config.json'
    target.write_bytes(b'{"version":1}')

    # Act & Assert
    with patch('server.prepare_models.urlopen', side_effect=lambda *args, **kwargs: BytesIO(b'{')):
        with pytest.raises(ValueError, match='Checksum mismatch'):
            download('https://example.invalid/config.json', target, sha256(b'{}').hexdigest())
    assert target.read_bytes() == b'{"version":1}'
    assert list(tmp_path.iterdir()) == [target]
