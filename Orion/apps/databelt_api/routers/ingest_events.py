"""Ingest edge for AakaarIO events — docs/AAKAARIO_INTEGRATION.md §5.2.

    POST /api/v1/ingest/events     X-API-Key (WRITE scope), Idempotency-Key
    {"events": [<envelope>, ...]}  <= 500 events, <= 1 MB
    -> 202 {"accepted": n, "duplicates": n, "rejected": [{event_id, reason}]}

Constant work per request (the Habitat lesson): authenticate, validate each
envelope, insert into the dedupe ledger with ON CONFLICT DO NOTHING, enqueue
one mapping job, return. All CRM writes, lakehouse writes and webhooks happen
in `workers.crm_mapping_worker`. A bad event is rejected individually and
never fails the batch.
"""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel, Field, ValidationError, field_validator
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from shared.audit.service import AuditService
from shared.auth_rbac.api_key_dependencies import ApiKeyPrincipal, require_api_key_scope
from shared.config.settings import get_settings
from shared.db.models.api_key import ApiKeyScope
from shared.db.models.ingested_event import IngestedEvent
from shared.db.session import get_session

log = logging.getLogger("orion.ingest")

router = APIRouter(prefix="/api/v1/ingest", tags=["ingest"])

#: Every event type the platform understands. Unknown types are rejected
#: (and so show up in the reject-rate SLO) instead of silently piling up.
KNOWN_EVENT_TYPES = frozenset(
    {
        "user.registered",
        "user.email_verified",
        "user.2fa_enabled",
        "user.active",
        "user.deleted",
        "credits.changed",
        "discovery.brief_completed",
        "project.generation_started",
        "task.state_changed",
        "task.escalated",
        "audit.event",
        "blueprint.completed",
        "frontend.generated",
        "backend.generated",
        "generation.completed",
        "connect.completed",
        "connect.failed",
        "deploy.succeeded",
        "subscription.changed",
        "deploy.failed",
        "deploy.deleted",
        "app.health_changed",
        "incident.opened",
        "incident.resolved",
        "fix.applied",
        "backup.completed",
        "backup.failed",
        "seo.report",
        "llm.usage",
        "artifact.created",
        "prompt.submitted",
    }
)

#: Secrets must never be stored, whatever a producer sends (§9). Checked at
#: any depth; an event carrying one is rejected, not scrubbed.
DENIED_FIELDS = frozenset(
    {
        "password",
        "new_password",
        "current_password",
        "otp",
        "verification_code",
        "twofa_secret",
        "access_token",
        "refresh_token",
        "api_key",
        "authorization",
        "secret",
    }
)


class Envelope(BaseModel):
    event_id: uuid.UUID
    event_type: str = Field(min_length=3, max_length=64)
    schema_version: int = Field(ge=1, le=100)
    occurred_at: datetime
    source: dict[str, Any] | str
    tenant_key: str = Field(min_length=1, max_length=64)
    subject: dict[str, Any]
    trace_id: str | None = Field(default=None, max_length=64)
    payload: dict[str, Any] = Field(default_factory=dict)

    @field_validator("occurred_at")
    @classmethod
    def _aware(cls, value: datetime) -> datetime:
        return value if value.tzinfo else value.replace(tzinfo=UTC)


class IngestBatch(BaseModel):
    events: list[dict[str, Any]] = Field(min_length=1)


def _denied_field(value: Any) -> str | None:
    if isinstance(value, dict):
        for key, inner in value.items():
            if str(key).lower() in DENIED_FIELDS:
                return str(key)
            found = _denied_field(inner)
            if found:
                return found
    elif isinstance(value, list):
        for inner in value:
            found = _denied_field(inner)
            if found:
                return found
    return None


@router.post("/events", status_code=status.HTTP_202_ACCEPTED)
async def ingest_events(
    request: Request,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    key: Annotated[ApiKeyPrincipal, Depends(require_api_key_scope(ApiKeyScope.WRITE))],
    idempotency_key: Annotated[str | None, Header(alias="Idempotency-Key", max_length=64)] = None,
) -> dict[str, Any]:
    settings = get_settings()
    length = int(request.headers.get("content-length") or 0)
    if length > settings.ingest_max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="batch too large"
        )
    raw = await request.body()
    if len(raw) > settings.ingest_max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="batch too large"
        )
    try:
        batch = IngestBatch.model_validate_json(raw)
    except ValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="malformed batch"
        ) from exc
    if len(batch.events) > settings.ingest_max_events:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"at most {settings.ingest_max_events} events per batch",
        )

    rejected: list[dict[str, str]] = []
    rows: list[dict[str, Any]] = []
    for raw_event in batch.events:
        event_id = str(raw_event.get("event_id", ""))[:64]
        try:
            env = Envelope.model_validate(raw_event)
        except ValidationError:
            rejected.append({"event_id": event_id, "reason": "invalid envelope"})
            continue
        if env.event_type not in KNOWN_EVENT_TYPES:
            rejected.append(
                {"event_id": event_id, "reason": f"unknown event_type {env.event_type}"}
            )
            continue
        denied = _denied_field(raw_event.get("payload"))
        if denied:
            rejected.append({"event_id": event_id, "reason": f"denied field {denied}"})
            continue
        rows.append(
            {
                "workspace_id": key.workspace_id,
                "event_id": env.event_id,
                "event_type": env.event_type,
                "tenant_key": env.tenant_key,
                "occurred_at": env.occurred_at,
                "envelope": env.model_dump(mode="json"),
            }
        )

    inserted: list[uuid.UUID] = []
    if rows:
        stmt = (
            insert(IngestedEvent)
            .values(rows)
            .on_conflict_do_nothing(constraint="uq_ingested_events_workspace_id_event_id")
            .returning(IngestedEvent.event_id)
        )
        inserted = list((await session.execute(stmt)).scalars().all())

    await AuditService(session, key.workspace_id).record(
        action="ingest.batch",
        entity_type="api_key",
        entity_id=key.api_key_id,
        actor_id=None,
        after={
            "accepted": len(inserted),
            "duplicates": len(rows) - len(inserted),
            "rejected": len(rejected),
            "idempotency_key": idempotency_key,
        },
    )
    # Commit before enqueueing, so the worker can never look for rows that
    # are not yet visible to it.
    await session.commit()

    if inserted:
        from workers.crm_mapping_worker.tasks import map_events_task

        try:
            map_events_task.apply_async(
                kwargs={"workspace_id": str(key.workspace_id)}, queue="ingest.crm"
            )
        except Exception as exc:
            log.warning("could not enqueue mapping job (%s); the periodic sweep will map them", exc)

    return {
        "accepted": len(inserted),
        "duplicates": len(rows) - len(inserted),
        "rejected": rejected,
    }


__all__ = ["DENIED_FIELDS", "KNOWN_EVENT_TYPES", "router"]
