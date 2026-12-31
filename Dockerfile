FROM node:24-bookworm-slim AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY index.html tsconfig.json vite.config.ts playwright*.config.ts ./
COPY src/ src/
COPY tests/*.ts tests/
RUN npm run build

FROM python:3.11-slim-bookworm AS weights
WORKDIR /app
ENV TORCH_HOME=/app/.weights/torch
COPY server/prepare_models.py server/
RUN python server/prepare_models.py

FROM python:3.11-slim-bookworm AS dependencies
WORKDIR /build
RUN apt-get update && apt-get install -y --no-install-recommends build-essential \
    && python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"
COPY server/requirements.txt server/docker-constraints.txt ./
RUN --mount=type=cache,target=/root/.cache/pip \
    pip install --extra-index-url https://download.pytorch.org/whl/cpu \
        -c docker-constraints.txt -r requirements.txt
COPY server/models.txt ./
RUN --mount=type=cache,target=/root/.cache/pip \
    pip install --no-deps -r models.txt && pip check

FROM python:3.11-slim-bookworm AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends libsndfile1 libgomp1 \
    && rm -rf /var/lib/apt/lists/* && useradd --create-home --uid 1000 app
WORKDIR /app
ENV PATH="/opt/venv/bin:$PATH" \
    TORCH_HOME=/app/.weights/torch \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1
COPY --from=dependencies /opt/venv /opt/venv
COPY --from=weights /app/.weights .weights/
COPY server/separation.py server/
USER app
RUN --network=none python -c "from server.separation import torch, _demucs, _vespa; assert torch.version.cuda is None; _demucs(); _vespa()"
COPY server/app.py server/practice.py server/
COPY --from=frontend /app/dist/index.html dist/
EXPOSE 8765
HEALTHCHECK --interval=20s --timeout=5s --start-period=45s --start-interval=2s \
    CMD ["python", "-c", "import os; from urllib.request import Request, urlopen; urlopen(Request('http://127.0.0.1:8765/health', headers={'Host': os.getenv('TRACKMANCER_API_HOST') or 'localhost'}), timeout=4).close()"]
CMD ["uvicorn", "server.app:app", "--host", "0.0.0.0", "--port", "8765", "--no-access-log"]
