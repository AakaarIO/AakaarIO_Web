# AakaarIO API-Server (security review F7). Used by the platform stack in
# Orion/infra/aakaario-platform/docker-compose.yml.
#
# ENVIRONMENT defaults to production here, so the server refuses to start
# without a real SECRET_KEY. Behind a reverse proxy, set TRUSTED_PROXY_HOPS
# (not uvicorn's --proxy-headers) so rate limits key on the real client.
# One worker on purpose: canvas collaboration rooms live in this process's memory
# (app/api/canvas_sync.py), so a second worker would split collaborators into
# separate rooms. Raise this only after rooms move to Redis pub/sub (S2).
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    ENVIRONMENT=production \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy

WORKDIR /app
COPY --from=ghcr.io/astral-sh/uv:0.5.11 /uv /usr/local/bin/uv

COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY . .
RUN useradd --system --uid 10001 --home /app app \
 && mkdir -p /app/Database /app/artifacts \
 && chown -R app:app /app/Database /app/artifacts
USER 10001

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD ["/app/.venv/bin/python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/status', timeout=4)"]
CMD ["/app/.venv/bin/uvicorn", "app.cai:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
