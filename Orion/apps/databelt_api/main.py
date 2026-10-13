"""Data Belt API — data engineering. Runs on :8001.

Sources, ingestion (Phase 4), pipelines/quality/schema-registry (Phase 5),
and ad-hoc Warehouse queries (Phase 6) are mounted. Semantic layer,
embeddings and streaming arrive in later phases.
"""

from __future__ import annotations

from fastapi import FastAPI

from apps.databelt_api.routers import (
    api_keys,
    embeddings,
    external,
    ingest_events,
    ingestion,
    integrations,
    logs,
    pipelines,
    runs,
    semantic,
    sources,
    streaming,
    warehouse,
    webhooks,
)
from shared.api import create_app

app: FastAPI = create_app(
    title="ORION Data Belt API",
    description="Data engineering: sources, ingestion, pipelines, quality, lakehouse, warehouse.",
    routers=[
        runs.router,
        sources.router,
        ingestion.router,
        ingest_events.router,
        pipelines.router,
        warehouse.router,
        semantic.router,
        embeddings.router,
        streaming.router,
        api_keys.router,
        external.router,
        webhooks.router,
        logs.router,
        integrations.router,
    ],
    service="databelt-api",
    port=8001,
)

__all__ = ["app"]
