# AakaarIO API. One image, several roles (pick with the command):
#   api           uvicorn app.cai:app                         (default)
#   migrate       python -m app.core.migrate                  (one-off, before the api)
#   boss worker   python -m app.agents.boss.worker            (BOSS_WORKER=external)
#   outbox relay  python -m app.workers.outbox_relay          (OUTBOX_RELAY=external)
FROM python:3.13-slim AS builder
ENV PIP_DISABLE_PIP_VERSION_CHECK=1 UV_COMPILE_BYTECODE=1
RUN pip install --no-cache-dir uv==0.12.16
WORKDIR /build
# Exactly the versions in uv.lock, which is what the tests run against.
COPY pyproject.toml uv.lock ./
RUN uv export --frozen --no-hashes --no-dev --no-emit-project -o /tmp/requirements.lock \
 && uv venv /opt/venv && VIRTUAL_ENV=/opt/venv uv pip install --no-cache -r /tmp/requirements.lock

FROM python:3.13-slim
RUN groupadd --system aakaario && useradd --system --gid aakaario --home-dir /app aakaario
WORKDIR /app
COPY --from=builder /opt/venv /opt/venv
COPY alembic.ini ./
COPY migrations ./migrations
COPY app ./app
COPY agents ./agents
COPY models ./models
COPY utils ./utils
RUN mkdir -p /app/artifacts /app/Database && chown -R aakaario:aakaario /app
ENV PATH="/opt/venv/bin:$PATH" PYTHONPATH=/app PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
USER aakaario
EXPOSE 8000
HEALTHCHECK --interval=10s --timeout=3s --start-period=30s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8000/api/status', timeout=2)" || exit 1
# One process: Boss runs, the outbox relay and the Site Host / Maintenance
# workers run on its threads (the *_WORKER=inline defaults). To scale out, set
# them to external, run the worker roles above, and add --workers here.
# Proxy headers are trusted from the gateway only (it is the sole way in).
CMD ["uvicorn", "app.cai:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*", "--timeout-keep-alive", "30"]
