"""CRM mapping worker for the AakaarIO integration (Agent 6).

    ingest API -> ingested_events (pending) -> map_events_task (queue ingest.crm)
        -> CRM upserts (AakaarioMapper)        same transaction, per event savepoint
        -> Bronze append (lakehouse)            best effort, replayable from the ledger
        -> Maintenance webhooks                 after commit, via the webhook DLQ path

Rows are claimed with FOR UPDATE SKIP LOCKED in (occurred_at, event_id)
order, so N workers drain one workspace in parallel without double-mapping,
and per-customer ordering holds within each batch. A poison event is marked
failed (and kept for replay) instead of blocking the rest.
"""

from __future__ import annotations

import json
import logging
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, select

from shared.db.models.ingested_event import IngestedEvent
from shared.db.session import get_sessionmaker
from shared.queue.celery_app import celery_app
from shared.queue.task_runner import run_task_coroutine

log = logging.getLogger("orion.crm_mapping")

BATCH = 500
# The ledger is for dedupe and replay only; Bronze (lakehouse) is the long-term
# store. At ~20M events/day a week is ~140M rows — partition by day (see
# docs/AAKAARIO_INTEGRATION.md §6.4) before going past that.
RETENTION = timedelta(days=7)


def is_aakaario_workspace(workspace_id: uuid.UUID) -> bool:
    """True only for the workspace configured as AakaarIO's (ORION_AAKAARIO_WORKSPACE_ID)."""
    from shared.config.settings import get_settings

    configured = (get_settings().aakaario_workspace_id or "").strip()
    return bool(configured) and configured == str(workspace_id)


async def map_pending(workspace_id: uuid.UUID, *, limit: int = BATCH) -> dict[str, int]:
    from apps.crm_api.services.aakaario_mapping import AakaarioMapper, MappingOutcome

    outcome = MappingOutcome()
    mapped = failed = 0
    bronze: list[dict[str, Any]] = []
    async with get_sessionmaker()() as session:
        rows = list(
            (
                await session.execute(
                    select(IngestedEvent)
                    .where(
                        IngestedEvent.workspace_id == workspace_id,
                        IngestedEvent.status == "pending",
                    )
                    .order_by(IngestedEvent.occurred_at, IngestedEvent.event_id)
                    .limit(limit)
                    .with_for_update(skip_locked=True)
                )
            )
            .scalars()
            .all()
        )
        mapper = AakaarioMapper(session, workspace_id)
        # Only AakaarIO's own workspace speaks for AakaarIO. Any customer can
        # mint a WRITE key in their workspace and post events; mapping those
        # would let them write tasks into *another* customer's CRM (the mirror
        # is keyed by the event's tenant_key). Elsewhere events are kept as
        # analytics (Bronze) only.
        trusted = is_aakaario_workspace(workspace_id)
        now = datetime.now(UTC)
        for row in rows:
            try:
                if trusted:
                    async with session.begin_nested():
                        await mapper.apply(row, outcome)
                row.status = "mapped"
                mapped += 1
            except Exception as exc:
                log.exception("mapping %s %s failed", row.event_type, row.event_id)
                row.status = "failed"
                row.error = f"{type(exc).__name__}: {exc}"[:2000]
                failed += 1
            row.processed_at = now
            bronze.append(
                {
                    "event_id": str(row.event_id),
                    "event_type": row.event_type,
                    "tenant_key": row.tenant_key,
                    "occurred_at": row.occurred_at.isoformat(),
                    "received_at": row.created_at.isoformat(),
                    "envelope": json.dumps(row.envelope, separators=(",", ":")),
                }
            )
        await session.commit()

        if outcome.webhooks:
            await _signal(session, workspace_id, outcome.webhooks)
            await session.commit()

    _write_bronze(workspace_id, bronze)
    return {"mapped": mapped, "failed": failed, "claimed": len(rows)}


def _write_bronze(workspace_id: uuid.UUID, records: list[dict[str, Any]]) -> None:
    if not records:
        return
    try:
        from apps.databelt_api.lakehouse.delta_writer import write_records
        from apps.databelt_api.lakehouse.paths import bronze_path

        write_records(bronze_path(workspace_id, "aakaario_events"), records)
    except Exception as exc:
        log.warning("bronze append failed (%s); events remain in ingested_events", exc)


async def _signal(
    session: Any, workspace_id: uuid.UUID, webhooks: list[tuple[str, dict[str, Any]]]
) -> None:
    """Orion -> Maintenance Agent (§5.3): enqueue signed deliveries."""
    from shared.streaming.factory import build_broker
    from shared.webhooks.repository import WebhookSubscriptionRepository
    from workers.webhook_worker.delivery import enqueue_delivery
    from workers.webhook_worker.tasks import deliver_webhook_task

    repo = WebhookSubscriptionRepository(session, workspace_id)
    broker = build_broker()
    targets: set[str] = set()
    for event_type, data in webhooks:
        for sub in await repo.list_active_for_event(event_type):
            enqueue_delivery(
                broker,
                subscription_id=sub.id,
                url=sub.url,
                secret=sub.secret,
                event={"type": event_type, "workspace_id": str(workspace_id), **data},
            )
            targets.add(str(sub.id))
    for sub_id in targets:
        try:
            deliver_webhook_task.delay(subscription_id=sub_id)
        except Exception as exc:
            log.warning("webhook delivery not scheduled for %s: %s", sub_id, exc)


@celery_app.task(name="ingest.map_events")
def map_events_task(*, workspace_id: str, limit: int = BATCH) -> dict[str, int]:
    total = {"mapped": 0, "failed": 0, "claimed": 0}
    ws = uuid.UUID(workspace_id)
    # Drain: keep going while full batches come back.
    for _ in range(20):
        result = run_task_coroutine(map_pending(ws, limit=limit))
        for key in total:
            total[key] += result[key]
        if result["claimed"] < limit:
            break
    return total


async def _sweep() -> dict[str, int]:
    """Safety net: map anything a lost enqueue left pending, prune old rows."""
    async with get_sessionmaker()() as session:
        workspaces = list(
            (
                await session.execute(
                    select(IngestedEvent.workspace_id)
                    .where(IngestedEvent.status == "pending")
                    .distinct()
                )
            )
            .scalars()
            .all()
        )
        cutoff = datetime.now(UTC) - RETENTION
        pruned = (
            await session.execute(
                delete(IngestedEvent).where(
                    IngestedEvent.status == "mapped", IngestedEvent.processed_at < cutoff
                )
            )
        ).rowcount or 0
        await session.commit()
    for ws in workspaces:
        await map_pending(ws)
    return {"workspaces": len(workspaces), "pruned": int(pruned)}


@celery_app.task(name="ingest.sweep")
def sweep_task() -> dict[str, int]:
    return run_task_coroutine(_sweep())


__all__ = ["map_events_task", "map_pending", "sweep_task"]
