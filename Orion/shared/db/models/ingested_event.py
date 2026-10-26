"""`IngestedEvent` — the dedupe ledger and replay log for the ingest edge
(docs/AAKAARIO_INTEGRATION.md §5.2).

The unique (workspace_id, event_id) constraint is the idempotency guarantee:
the ingest API inserts with ON CONFLICT DO NOTHING, so a batch replayed by
the AakaarIO relay (at-least-once) can never be mapped twice. The envelope is
kept until pruned so a failed mapping can be replayed after a fix.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, Index, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class IngestedEvent(WorkspaceEntity):
    __tablename__ = "ingested_events"
    __table_args__ = (
        UniqueConstraint(
            "workspace_id", "event_id", name="uq_ingested_events_workspace_id_event_id"
        ),
        Index("ix_ingested_events_pending", "workspace_id", "status"),
        Index("ix_ingested_events_tenant", "workspace_id", "tenant_key", "event_type"),
    )

    event_id: Mapped[uuid.UUID] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    event_type: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    tenant_key: Mapped[str] = mapped_column(String(64), nullable=False)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    envelope: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    # pending -> mapped | failed
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="pending")
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    processed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


__all__ = ["IngestedEvent"]
