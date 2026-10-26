"""The Celery task boundary around `consume_topic` — writes CDC change
events straight to the Bronze layer as an append-only event log (`op`,
`before`, `after` per row): the standard "raw CDC lands append-only,
a later MERGE squashes it into Silver" pattern, chosen specifically
because appending a duplicate event (the at-least-once delivery
`consume_topic` itself documents) is harmless at this layer — see
`workers.streaming_worker.pipeline`'s module docstring for why true
exactly-once delivery is not attempted. The Silver-layer MERGE/upsert step
that would deduplicate by key is a later-phase TODO (see PHASE_SUMMARY.md).
"""

from __future__ import annotations

import uuid
from typing import Any

from shared.queue.celery_app import celery_app
from shared.streaming.factory import build_broker
from workers.streaming_worker.pipeline import (
    ConsumeResult,
    PipelineStages,
    QualityGateError,
    ValidationError,
    consume_topic,
)


def _validate_change_event(payload: dict[str, Any]) -> None:
    if payload.get("op") not in ("INSERT", "UPDATE", "DELETE"):
        raise ValidationError(f"invalid op: {payload.get('op')!r}")
    if not payload.get("table"):
        raise ValidationError("missing 'table'")


def _transform_identity(payload: dict[str, Any]) -> dict[str, Any]:
    return payload


def _quality_gate_noop(payload: dict[str, Any]) -> None:
    # A DELETE has no 'after' row to check; an INSERT/UPDATE with a
    # completely empty 'after' is the one structural quality failure this
    # gate rejects — deeper per-column checks belong to the Phase 5
    # quality engine once the destination row shape is known.
    if payload["op"] != "DELETE" and not payload.get("after"):
        raise QualityGateError("INSERT/UPDATE event has no 'after' row")


def _make_bronze_writer(workspace_id: uuid.UUID, table_name: str) -> Any:
    from apps.databelt_api.lakehouse.medallion import ingest_to_bronze

    def write(payload: dict[str, Any]) -> None:
        ingest_to_bronze(workspace_id, f"cdc.{table_name}", [payload])

    return write


@celery_app.task(name="streaming.consume")
def consume_cdc_topic_task(
    *, workspace_id: str, table_name: str, max_attempts: int = 3, batch_size: int = 100
) -> dict[str, int]:
    from apps.databelt_api.services.cdc import cdc_topic

    topic = cdc_topic(uuid.UUID(workspace_id), table_name)
    dlq_topic = f"{topic}.dlq"
    stages = PipelineStages(
        validate=_validate_change_event,
        transform=_transform_identity,
        quality_gate=_quality_gate_noop,
        write=_make_bronze_writer(uuid.UUID(workspace_id), table_name),
    )
    result: ConsumeResult = consume_topic(
        build_broker(),
        topic=topic,
        dlq_topic=dlq_topic,
        group="cdc-to-bronze",
        stages=stages,
        max_attempts=max_attempts,
        batch_size=batch_size,
    )
    return {
        "processed": result.processed,
        "dlq_count": result.dlq_count,
        "committed_offset": result.committed_offset,
    }


__all__ = ["consume_cdc_topic_task"]
