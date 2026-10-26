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

import threading
import uuid
from collections.abc import Iterator
from contextlib import contextmanager

from apps.databelt_api.warehouse.base import WarehouseAdapter
from shared.config.settings import get_settings

_locks: dict[uuid.UUID, threading.Lock] = {}
_locks_guard = threading.Lock()


def _lock_for(workspace_id: uuid.UUID) -> threading.Lock:
    with _locks_guard:
        return _locks.setdefault(workspace_id, threading.Lock())


@contextmanager
def open_warehouse(workspace_id: uuid.UUID, *, read_only: bool = False) -> Iterator[WarehouseAdapter]:
    """One workspace warehouse connection at a time in this process, always
    closed afterwards. DuckDB keeps a single handle per file per process, so a
    reader and a writer that overlap would fail with "file handle conflict";
    `read_only=True` gives the user-query sandbox (see DuckDBWarehouseAdapter)."""
    with _lock_for(workspace_id):
        adapter = build_adapter(workspace_id, read_only=read_only)
        try:
            yield adapter
        finally:
            close = getattr(adapter, "close", None)
            if close:
                close()


def build_adapter(workspace_id: uuid.UUID, *, read_only: bool = False) -> WarehouseAdapter:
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
    return DuckDBWarehouseAdapter(db_path=f"{base}/warehouse/{workspace_id}.duckdb", read_only=read_only)


__all__ = ["build_adapter", "open_warehouse"]
