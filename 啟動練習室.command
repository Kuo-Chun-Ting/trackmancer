#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.local/bin:$PATH"
url=http://localhost:8765
if curl -fsS "$url/" 2>/dev/null | grep '<meta name="fadermancer-engine"' >/dev/null; then
  open "$url/"
  exit 0
fi
if [[ ! -x .venv/bin/python || ! -s .weights/vespa/head/model.safetensors || ! -s .weights/m0tet/model.safetensors ]]; then
  bash server/setup.sh
fi
echo "正在啟動合唱練習室，使用時請保留這個視窗。"
(
  for attempt in {1..90}; do
    if curl -fsS "$url/api/library" >/dev/null 2>&1; then open "$url/"; break; fi
    sleep 1
  done
) &
exec .venv/bin/python -m uvicorn server.app:app --host 127.0.0.1 --port 8765 --no-access-log
