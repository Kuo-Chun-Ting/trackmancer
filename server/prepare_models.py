"""Fetch the pinned weights for both native and container builds."""
from hashlib import file_digest
from http.client import IncompleteRead
import os
from pathlib import Path
from shutil import copyfileobj
from tempfile import TemporaryDirectory
from urllib.error import URLError
from urllib.request import urlopen

M0TET = 'https://huggingface.co/solbon1212/m0tet/resolve/415bac5b5400dd2363bf5d62b940453894943254'
VESPA = 'https://huggingface.co/solbon1212/vespa/resolve/08e1ae1386e04ef4d4130cb025641bd99cb32621'
DEMUCS = 'https://dl.fbaipublicfiles.com/demucs/hybrid_transformer/955717e8-8726e21a.th'


def matches(path: Path, expected: str) -> bool:
    if not path.is_file():
        return False
    with path.open('rb') as source:
        return file_digest(source, 'sha256').hexdigest() == expected


def download(url: str, path: Path, expected: str) -> None:
    if matches(path, expected):
        return
    print(f'Downloading {path}', flush=True)
    path.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=path.parent) as tmp:
        partial = Path(tmp) / path.name
        for attempt in range(3):
            try:
                with urlopen(url, timeout=90) as response, partial.open('wb') as output:
                    copyfileobj(response, output)
                if not matches(partial, expected):
                    raise ValueError(f'Checksum mismatch for {path}')
                break
            except (URLError, TimeoutError, ConnectionError, IncompleteRead, ValueError):
                if attempt == 2:
                    raise
        partial.chmod(0o644)
        partial.replace(path)


def prepare_models() -> None:
    weights = Path(__file__).resolve().parents[1] / '.weights'
    cache = Path(os.getenv('XDG_CACHE_HOME', '~/.cache')).expanduser()
    torch = Path(os.getenv('TORCH_HOME', cache / 'torch')).expanduser()
    download(f'{M0TET}/train_config.yaml', weights / 'm0tet/train_config.yaml',
             'c1f9832b4437e33cdcd6607b92dcb27719b6dacfe71fa3222e8f55d7545b245c')
    download(f'{M0TET}/model.safetensors', weights / 'm0tet/model.safetensors',
             '11146077de012b896a43271985dc4309cd9df83a52d54b881bcd1b8b4cf38399')
    download(f'{VESPA}/head/config.json', weights / 'vespa/head/config.json',
             '6a6411881ca5ca32d7630d5c613143d3dd718cc8fe401a1698d7cd625e162487')
    download(f'{VESPA}/head/model.safetensors', weights / 'vespa/head/model.safetensors',
             'c1b072d17a844e51edc7e0d55f0f7493a5e6c3bc32634c3b8fb9b56865e91fc6')
    download(DEMUCS, torch / 'hub/checkpoints/955717e8-8726e21a.th',
             '8726e21a993978c7ba086d3872e7608d7d5bfca646ca4aca459ffda844faa8b4')


if __name__ == '__main__':
    prepare_models()
