#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
if ! command -v uv >/dev/null; then
  echo "需要 uv，請參閱 README.md。"
  exit 1
fi
if [ ! -x .venv/bin/python ]; then uv venv --python 3.11 .venv; fi
uv pip install -r server/requirements.txt
uv pip install --no-deps -r server/models.txt
uv pip check

.venv/bin/python server/prepare_models.py
.venv/bin/python -c 'from demucs.pretrained import get_model; get_model("htdemucs")'
