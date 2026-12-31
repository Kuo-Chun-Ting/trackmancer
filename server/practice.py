import base64
from io import BytesIO
import json
from pathlib import Path
from uuid import uuid4

import boto3
from botocore.config import Config
import numpy as np
import soundfile as sf

from .separation import Audio, OUTPUT_RATE, MAX_TRACK_SECONDS, MAX_VOICES

PLAYER = Path(__file__).resolve().parents[1] / 'dist' / 'index.html'
MAX_PAGE = 120 * 1024**2
MAX_SAMPLES = MAX_TRACK_SECONDS * OUTPUT_RATE
LINK_SECONDS = 7 * 24 * 60 * 60


def build_practice(title: str, samples: Audio, acappella: bool) -> bytes:
    count, length = samples.shape
    if (not 2 <= count <= MAX_VOICES + 1 or not OUTPUT_RATE <= length <= 600 * OUTPUT_RATE
            or samples.size > MAX_SAMPLES or not np.isfinite(samples).all()):
        raise ValueError('聲部資料不完整或過長。')
    scale = max(1.0, float(np.max(abs(samples))))
    payload = {
        'title': title[:180], 'acappella': acappella, 'scale': scale,
        'audio': [_flac(track / scale) for track in samples],
    }
    data = json.dumps(payload).replace('<', r'\u003c')
    embedded = f'<script type="application/json" id="practice">{data}</script>'
    page = PLAYER.read_text().replace('</head>', embedded + '</head>', 1).encode()
    if len(page) > MAX_PAGE:
        raise ValueError('網頁超過 120 MiB，請縮短錄音。')
    return page


def _flac(track: Audio) -> str:
    buffer = BytesIO()
    sf.write(buffer, track, OUTPUT_RATE, format='FLAC', subtype='PCM_16')
    return base64.b64encode(buffer.getvalue()).decode('ascii')


def publish_practice(page: bytes, bucket: str, region: str) -> str:
    client = boto3.client('s3', region_name=region, config=Config(signature_version='s3v4'))
    obj = {'Bucket': bucket, 'Key': f'practices/{uuid4().hex}.html'}
    client.put_object(**obj, Body=page, ContentType='text/html; charset=utf-8',
                      ContentDisposition='inline', CacheControl='private, no-store')
    return client.generate_presigned_url('get_object', Params=obj, ExpiresIn=LINK_SECONDS)
