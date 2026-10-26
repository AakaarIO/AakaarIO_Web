"""Append-only audit trail (global_rule 4).

Every state-changing Service call writes one row here: who did it, what they
did, to which entity, and the before/after snapshots.

`before`/`after` are JSONB so any entity shape can be captured without a
migration per entity. Whatever a Service passes in must already be redacted —
`shared.audit.service.AuditService` refuses known-secret keys defensively, but
the Service layer is the first line of defence (global_rule 6).
"""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import ForeignKey, Index, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class AuditLog(WorkspaceEntity):
    __tablename__ = "audit_logs"
    __table_args__ = (
        # The dominant read pattern is "recent activity on this entity".
        Index("ix_audit_logs_entity", "workspace_id", "entity_type", "entity_id"),
    )

    # The acting user. NULL means the platform acted (scheduler, system job).
    actor_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    action: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    entity_type: Mapped[str] = mapped_column(String(100), nullable=False)
    entity_id: Mapped[uuid.UUID | None] = mapped_column(PGUUID(as_uuid=True), nullable=True)

    before: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)
    after: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<AuditLog {self.action} {self.entity_type}:{self.entity_id}>"


__all__ = ["AuditLog"]
