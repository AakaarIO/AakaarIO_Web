"""Picks the Warehouse adapter for a workspace: `ClickHouseAdapter` when a
live server is configured (`ORION_CLICKHOUSE_HOST`), `DuckDBWarehouseAdapter`
against a workspace-scoped local file otherwise — the same "no infra
configured -> fall back to the embedded engine that still proves real
behaviour" shape `quality.checks`/this phase's other pure modules use.

The DuckDB file is persistent (not `:memory:`) so a table created by one
pipeline run's WAREHOUSE_LOAD node is still query-able after the run ends —
the point of a warehouse, not just a scratch space for one node call.
"""

from __future__ import annotations

import uuid

from apps.databelt_api.warehouse.base import WarehouseAdapter
from shared.config.settings import get_settings


def build_adapter(workspace_id: uuid.UUID) -> WarehouseAdapter:
    settings = get_settings()
    if settings.clickhouse_host:
        from apps.databelt_api.warehouse.clickhouse_adapter import ClickHouseAdapter

        return ClickHouseAdapter(
            host=settings.clickhouse_host,
            port=settings.clickhouse_port,
            username=settings.clickhouse_user,
            password=settings.clickhouse_password.get_secret_value(),
            secure=settings.clickhouse_secure,
        )

    from apps.databelt_api.warehouse.duckdb_adapter import DuckDBWarehouseAdapter

    base = settings.lakehouse_base_uri.rstrip("/")
    return DuckDBWarehouseAdapter(db_path=f"{base}/warehouse/{workspace_id}.duckdb")


__all__ = ["build_adapter"]
