"""`SemanticQueryService` — the one code path every consumer of a named
metric goes through: `apps.databelt_api.routers.semantic` (the semantic
API) and `apps.crm_api.routers.analytics` (CRM Analytics) both construct
one of these around the same shared `registry`, so "Revenue" resolves
identically no matter which app asks for it.
"""

from __future__ import annotations

import uuid

from apps.databelt_api.semantic.compiler import Filter, compile_metric_query
from apps.databelt_api.semantic.registry import MetricDefinition, MetricRegistry, registry
from apps.databelt_api.warehouse.base import QueryResult, WarehouseAdapter

QUERY_TIMEOUT_S = 30.0
MAX_ROWS = 10_000


def execute_metric(
    adapter: WarehouseAdapter,
    metric: MetricDefinition,
    *,
    dimensions: list[str] | None = None,
    filters: list[Filter] | None = None,
) -> QueryResult:
    """Compile and run an already-resolved `MetricDefinition`. This is the
    path DB-backed routers use — resolving the definition from Postgres
    (async) happens *before* this call, which is why it takes a
    definition, not a name (see `apps.databelt_api.services.
    semantic_metric.SemanticMetricService.get_definition`)."""
    sql = compile_metric_query(metric, dimensions=dimensions, filters=filters, literal=adapter.literal)
    # The sandboxed path (one read-only statement, no file/network access,
    # bounded time and rows) — a metric's own filters are authored text too.
    return adapter.execute_user_query(sql, timeout_s=QUERY_TIMEOUT_S, max_rows=MAX_ROWS)


def run_metric(workspace_id: uuid.UUID, metric: MetricDefinition, *, dimensions: list[str] | None = None,
               filters: list[Filter] | None = None) -> QueryResult:
    """What the API routers call (in a worker thread): the workspace's
    warehouse opened read-only, the metric run, the connection closed."""
    from apps.databelt_api.warehouse.factory import open_warehouse

    with open_warehouse(workspace_id, read_only=True) as adapter:
        return execute_metric(adapter, metric, dimensions=dimensions, filters=filters)


class SemanticQueryService:
    """Convenience wrapper around the in-process `MetricRegistry` — used
    directly by tests and anywhere a metric name can be resolved
    synchronously, with no DB round-trip. Real routers use
    `execute_metric` with a DB-resolved definition instead; see the
    module docstring on `apps.databelt_api.models.semantic_metric` for
    why an in-process registry alone cannot be the cross-process source of
    truth."""

    def __init__(
        self, adapter: WarehouseAdapter, *, metric_registry: MetricRegistry = registry
    ) -> None:
        self._adapter = adapter
        self._registry = metric_registry

    def query_metric(
        self,
        name: str,
        *,
        dimensions: list[str] | None = None,
        filters: list[Filter] | None = None,
    ) -> QueryResult:
        metric = self._registry.get(name)
        return execute_metric(self._adapter, metric, dimensions=dimensions, filters=filters)


__all__ = ["SemanticQueryService", "execute_metric", "run_metric"]
