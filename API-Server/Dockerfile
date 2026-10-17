# AakaarIO API — one image, four roles (pick with the command):
#   api      uvicorn app.cai:app                                   (default)
#   worker   celery -A app.workers.celery_app worker -Q aakaario.pipeline,aakaario.deploy
#   beat     celery -A app.workers.celery_app beat                  (relay + health schedule)
#   migrate  python -m app.core.migrate                             (pre-deploy job)
FROM python:3.13-slim AS builder
ENV PIP_DISABLE_PIP_VERSION_CHECK=1 UV_COMPILE_BYTECODE=1
RUN pip install --no-cache-dir uv==0.8.17
WORKDIR /build
# Install the versions pinned in uv.lock (what the project is developed and tested on),
# not whatever is newest today: newer SQLModel is stricter about datetimes and broke billing.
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
EXPOSE 8100
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8100/api/status', timeout=2)" || exit 1
# Several worker processes per container; scale containers for more. Proxy
# headers are honoured only from the gateway (TRUSTED_PROXY_HOPS in config).
CMD ["uvicorn", "app.cai:app", "--host", "0.0.0.0", "--port", "8100", "--workers", "4", "--proxy-headers", "--forwarded-allow-ips", "*", "--timeout-keep-alive", "30"]
