from pathlib import Path
import asyncio
import json
import os

import numpy as np
from botocore.exceptions import BotoCoreError, ClientError
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, RedirectResponse, Response
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .separation import MAX_VOICES, separate
from .practice import MAX_SAMPLES, PLAYER, build_practice, publish_practice

ROOT = Path(__file__).resolve().parents[1]
LIBRARY = Path(os.getenv("TRACKMANCER_LIBRARY", ROOT / "library"))
AUDIO_TYPES = {".wav", ".mp3", ".flac", ".ogg", ".m4a", ".aac", ".webm", ".mp4", ".mov"}
MAX_PCM = 44100 * 2 * 2 * 600
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])
inference = asyncio.Lock()
BUCKET = os.getenv('TRACKMANCER_BUCKET')
REGION = os.getenv('TRACKMANCER_REGION')


def recordings() -> dict[str, Path]:
    return {
        file.name: file for file in sorted(LIBRARY.glob("*"))
        if file.suffix.lower() in AUDIO_TYPES and file.is_file()
        and not file.is_symlink() and not file.name.startswith(".")
    }


@app.get("/")
def home(request: Request) -> Response:
    # Keep a single, named browser origin for the embedded player and saved recordings.
    if request.url.hostname == '127.0.0.1':
        return RedirectResponse(str(request.url.replace(hostname='localhost')), status_code=307)
    html = PLAYER.read_text()
    marker = '<meta name="trackmancer-engine" content="local">'
    if BUCKET and REGION:
        marker += '<meta name="trackmancer-share" content="s3">'
    return HTMLResponse(html.replace("</head>", marker + "</head>", 1),
                        headers={"Cache-Control": "no-store", "X-Frame-Options": "DENY"})


@app.get("/api/library")
def list_songs() -> list[dict[str, str]]:
    index = LIBRARY / "links.json"
    links = {}
    if index.is_file() and not index.is_symlink():
        links = json.loads(index.read_text())
    return [{"id": name, "title": path.stem, "link": links.get(name, "")}
            for name, path in recordings().items()]


@app.get("/api/recording")
def recording(song: str) -> FileResponse:
    path = recordings().get(song)
    if path is None:
        raise HTTPException(404, "這首歌已移出曲庫。")
    if path.stat().st_size > 120 * 1024**2:
        raise HTTPException(413, "曲庫錄音超過 120 MiB。")
    return FileResponse(path, headers={"Cache-Control": "no-store"})


def check_request(request: Request) -> None:
    if request.headers.get("origin") != str(request.base_url).rstrip("/"):
        raise HTTPException(403, "請在練習室內開始分離。")
    if request.headers.get("content-type") != "application/octet-stream":
        raise HTTPException(415, "需要 PCM 音訊。")


@app.post("/api/practice")
async def practice(request: Request, count: int, title: str, acappella: bool, publish: bool = False) -> Response:
    check_request(request)
    if publish and not (BUCKET and REGION):
        raise HTTPException(403, '尚未設定分享空間。')
    size = request.headers.get('content-length', '')
    if (not 2 <= count <= MAX_VOICES + 1 or not size.isdecimal() or not 0 < int(size) <= MAX_SAMPLES * 4
            or int(size) % (count * 4)):
        raise HTTPException(413, '聲部資料不完整或過長。')
    samples = np.frombuffer(await request.body(), dtype='<f4').reshape(count, -1)
    try:
        page = await asyncio.to_thread(build_practice, title, samples, acappella)
    except ValueError as error:
        raise HTTPException(422, str(error)) from error
    if publish:
        try:
            link = await asyncio.to_thread(publish_practice, page, BUCKET, REGION)
        except (BotoCoreError, ClientError) as error:
            raise HTTPException(502, '無法產生連結，請檢查分享空間與權限。') from error
        return Response(link, media_type='text/plain', headers={'Cache-Control': 'no-store'})
    return Response(page, media_type='text/html', headers={'Cache-Control': 'no-store'})


@app.post("/api/separate")
async def split_recording(request: Request, acappella: bool = False) -> Response:
    check_request(request)
    if inference.locked():
        raise HTTPException(409, "上一首歌曲仍在分離中，請稍後再試。")
    async with inference:
        pcm = await read_pcm(request)
        try:
            tracks = await asyncio.to_thread(separate, pcm, acappella=acappella)
        except ValueError as error:
            raise HTTPException(422, str(error)) from error
        return Response(tracks.tobytes(), media_type="application/octet-stream",
                        headers={"X-Parts": str(len(tracks)), "Cache-Control": "no-store"})


async def read_pcm(request: Request) -> np.ndarray:
    length = request.headers.get("content-length", "")
    if not length.isdecimal() or not 44100 * 4 <= int(length) <= MAX_PCM or int(length) % 4:
        raise HTTPException(413, "錄音需介於 1 秒與 10 分鐘之間。")
    body = await request.body()
    if len(body) != int(length):
        raise HTTPException(400, "音訊傳送不完整。")
    return np.frombuffer(body, dtype="<i2").reshape(-1, 2).astype(np.float32) / 32768
