"""CDC trigger, consumer trigger, and DLQ replay — the operator-facing
surface over `apps.databelt_api.services.cdc`, `workers.streaming_worker
.tasks`, and `.replay`. Enqueues Celery tasks for poll/consume (both do
real DB/broker I/O and belong in the worker, not the request path,
matching global_rule 1); `replay` runs inline since it only touches the
broker, not the database.
"""

from __future__ import annotations

import re
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status

from apps.databelt_api.schemas.streaming import (
    CdcPollRequest,
    CdcPollResponse,
    ConsumeRequest,
    ConsumeResponse,
    ReplayRequest,
    ReplayResponse,
)
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.streaming.factory import build_broker

router = APIRouter(prefix="/api/v1/streaming", tags=["streaming"])


@router.post("/cdc/poll", response_model=CdcPollResponse, status_code=status.HTTP_202_ACCEPTED)
async def trigger_cdc_poll(
    payload: CdcPollRequest,
    principal: Annotated[Principal, Depends(require_permission("streaming", "write"))],
) -> CdcPollResponse:
    from workers.cdc_worker.tasks import cdc_poll_task

    result = cdc_poll_task.delay(
        workspace_id=str(principal.workspace_id),
        table_name=payload.table_name,
        key_column=payload.key_column,
    )
    # In eager mode (tests/local dev without a live worker) `.delay()`
    # already ran synchronously and `.result` holds the real dict; against
    # a live broker+worker it holds an AsyncResult whose value isn't
    # available yet, so the accurate count is only ever known in eager
    # mode — 0 here is a placeholder until a proper job/status endpoint
    # exists (see PHASE_SUMMARY.md's TODOs).
    events = result.result.get("events_published", 0) if hasattr(result, "result") else 0
    return CdcPollResponse(events_published=events)


@router.post("/consume", response_model=ConsumeResponse, status_code=status.HTTP_202_ACCEPTED)
async def trigger_consumer(
    payload: ConsumeRequest,
    principal: Annotated[Principal, Depends(require_permission("streaming", "write"))],
) -> ConsumeResponse:
    from workers.streaming_worker.tasks import consume_cdc_topic_task

    result = consume_cdc_topic_task.delay(
        workspace_id=str(principal.workspace_id),
        table_name=payload.table_name,
        max_attempts=payload.max_attempts,
        batch_size=payload.batch_size,
    )
    data = result.result if hasattr(result, "result") and isinstance(result.result, dict) else {}
    return ConsumeResponse(
        processed=data.get("processed", 0),
        dlq_count=data.get("dlq_count", 0),
        committed_offset=data.get("committed_offset", 0),
    )


@router.post("/dlq/replay", response_model=ReplayResponse)
async def replay_dlq_endpoint(
    payload: ReplayRequest,
    principal: Annotated[Principal, Depends(require_permission("streaming", "write"))],
) -> ReplayResponse:
    from workers.streaming_worker.replay import replay_dlq

    # Only this workspace's CDC topics, and only back into the topic the DLQ
    # belongs to (SEC-005: any topic name used to be accepted).
    # The whole name must be this workspace's CDC topic for one table — a
    # prefix check let "cdc.<ws>.x/../../other" through (security review F22).
    own = re.compile(rf"cdc\.{principal.workspace_id.hex}\.[A-Za-z_][A-Za-z0-9_]*")
    if not (own.fullmatch(payload.original_topic) and payload.dlq_topic == f"{payload.original_topic}.dlq"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only replay this workspace's own dead-letter topics into their source topic")
    result = replay_dlq(
        build_broker(), dlq_topic=payload.dlq_topic, original_topic=payload.original_topic
    )
    return ReplayResponse(replayed=result.replayed, committed_offset=result.committed_offset)


__all__ = ["router"]
