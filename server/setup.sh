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

download_weight() {
  local repo="$1" revision="$2" file="$3"
  local output=".weights/$repo/$file"
  mkdir -p "$(dirname "$output")"
  curl -fsSL --retry 2 "https://huggingface.co/solbon1212/$repo/resolve/$revision/$file" -o "$output.partial"
  mv "$output.partial" "$output"
}
for file in train_config.yaml model.safetensors; do
  download_weight m0tet 415bac5b5400dd2363bf5d62b940453894943254 "$file"
done
for file in head/config.json head/model.safetensors; do
  download_weight vespa 08e1ae1386e04ef4d4130cb025641bd99cb32621 "$file"
done
.venv/bin/python -c 'from demucs.pretrained import get_model; get_model("htdemucs")'
