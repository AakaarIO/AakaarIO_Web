"""Bronze -> Silver -> Gold promotion.

Pure with respect to the database: every function here takes and returns
plain records plus a `TransformRunner`, and reads/writes only through
`delta_writer` — no Celery, no Postgres. `workers.pipeline_worker.tasks`
wires this to real DAG nodes; the acceptance criterion ("a CSV driven
through ingestion -> Bronze -> Silver -> Gold -> Warehouse, query-able with
correct row counts and types") is provable directly against this module
with no infrastructure at all, the same "engine/task split" pattern
Phase 4's ingestion worker established.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass

from apps.databelt_api.lakehouse.delta_writer import (
    DeltaWriteResult,
    read_records,
    write_records,
)
from apps.databelt_api.lakehouse.paths import bronze_path, gold_path, silver_path
from apps.databelt_api.transforms.base import TransformResult, TransformRunner


@dataclass(frozen=True, slots=True)
class PromotionResult:
    write: DeltaWriteResult
    transform: TransformResult


def ingest_to_bronze(
    workspace_id: uuid.UUID, dataset_key: str, records: list[dict[str, object]]
) -> DeltaWriteResult:
    """Land raw, as-read records in the Bronze layer — no transform, no
    validation; Bronze is a faithful copy of what the connector read."""
    return write_records(bronze_path(workspace_id, dataset_key), records)


def promote_to_silver(
    workspace_id: uuid.UUID,
    dataset_key: str,
    *,
    runner: TransformRunner,
    config: dict[str, object],
) -> PromotionResult:
    """Read the full Bronze table, apply `runner`, overwrite Silver.

    Silver is always fully rebuilt from Bronze on each promotion (`mode=
    "overwrite"`) rather than incrementally appended to — the simplest
    correct semantics for a phase that does not yet track which Bronze rows
    were already promoted; incremental/CDC promotion is a later-phase TODO.
    """
    source = read_records(bronze_path(workspace_id, dataset_key))
    transformed = runner.run(source, config=config)
    write = write_records(
        silver_path(workspace_id, dataset_key), transformed.records, mode="overwrite"
    )
    return PromotionResult(write=write, transform=transformed)


def promote_to_gold(
    workspace_id: uuid.UUID,
    dataset_key: str,
    *,
    runner: TransformRunner,
    config: dict[str, object],
) -> PromotionResult:
    """Same shape as `promote_to_silver`, one layer up: reads all of
    Silver, applies `runner`, overwrites Gold."""
    source = read_records(silver_path(workspace_id, dataset_key))
    transformed = runner.run(source, config=config)
    write = write_records(
        gold_path(workspace_id, dataset_key), transformed.records, mode="overwrite"
    )
    return PromotionResult(write=write, transform=transformed)


__all__ = ["PromotionResult", "ingest_to_bronze", "promote_to_gold", "promote_to_silver"]
