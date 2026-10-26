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
    lakehouse,
    lineage,
    logs,
    monitoring,
    pipelines,
    quality,
    runs,
    schema_registry,
    semantic,
    sources,
    storage,
    streaming,
    transforms,
    warehouse,
    webhooks,
    workspace_settings,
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
        quality.router,
        transforms.router,
        schema_registry.router,
        lakehouse.router,
        warehouse.router,
        lineage.router,
        semantic.router,
        embeddings.router,
        streaming.router,
        api_keys.router,
        external.router,
        webhooks.router,
        logs.router,
        integrations.router,
        storage.router,
        monitoring.router,
        workspace_settings.router,
    ],
    service="databelt-api",
    port=8001,
)

__all__ = ["app"]
