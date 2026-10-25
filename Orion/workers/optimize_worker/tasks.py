"""Storage & Optimize Celery tasks: the DB-aware wiring around the pure
`apps.databelt_api.lakehouse.optimize` functions, same engine/task split as
every other worker in this project.

`compact_dataset_task` compacts one (workspace, dataset_key, layer) Delta
table and needs no database at all — it operates purely on the table's own
path. `compact_all_task` is the Celery Beat entrypoint (registered in
`shared.queue.celery_app`'s `beat_schedule`): it enumerates every dataset
that has ever had a schema registered, across every workspace, and
compacts each of its Bronze/Silver/Gold tables that actually exist.

Enumerating across every workspace is a deliberate, narrow exception to
global_rule 2 — this is a system maintenance job, not a tenant-facing read,
the same reasoning that lets `shared.auth_rbac.repository.PermissionRepository`
query the permission catalog unscoped.
"""

from __future__ import annotations

import uuid
from typing import Any

from apps.databelt_api.lakehouse.delta_writer import table_exists
from apps.databelt_api.lakehouse.optimize import CompactionResult, compact_table
from apps.databelt_api.lakehouse.paths import Layer, bronze_path, gold_path, silver_path
from shared.db.session import get_sessionmaker
from shared.queue.celery_app import celery_app
from shared.queue.task_runner import run_task_coroutine

_LAYER_PATHS = {"bronze": bronze_path, "silver": silver_path, "gold": gold_path}


@celery_app.task(name="optimize.compact_dataset")
def compact_dataset_task(*, workspace_id: str, dataset_key: str, layer: Layer) -> dict[str, Any]:
    path_fn = _LAYER_PATHS.get(layer)
    if path_fn is None:
        raise ValueError(f"unknown layer '{layer}' (expected bronze, silver, or gold)")

    table_uri = path_fn(uuid.UUID(workspace_id), dataset_key)
    if not table_exists(table_uri):
        return {"skipped": True, "reason": "table does not exist"}

    result: CompactionResult = compact_table(table_uri)
    return {
        "files_before": result.files_before,
        "files_after": result.files_after,
        "rows_before": result.rows_before,
        "rows_after": result.rows_after,
        "data_unchanged": result.data_unchanged,
    }


async def _enumerate_datasets() -> list[tuple[uuid.UUID, str]]:
    from sqlalchemy import select

    from apps.databelt_api.models.schema_registry import SchemaRegistryEntry

    session_factory = get_sessionmaker()
    async with session_factory() as session:
        result = await session.execute(
            select(SchemaRegistryEntry.workspace_id, SchemaRegistryEntry.dataset_key)
        )
        return [(row.workspace_id, row.dataset_key) for row in result]


@celery_app.task(name="optimize.compact_all")
def compact_all_task() -> dict[str, Any]:
    datasets = run_task_coroutine(_enumerate_datasets())
    compacted = 0
    for workspace_id, dataset_key in datasets:
        for layer in ("bronze", "silver", "gold"):
            outcome = compact_dataset_task(
                workspace_id=str(workspace_id), dataset_key=dataset_key, layer=layer
            )
            if not outcome.get("skipped"):
                compacted += 1
    return {"datasets_seen": len(datasets), "tables_compacted": compacted}


__all__ = ["compact_all_task", "compact_dataset_task"]
