"""Notes on a contact or company, shared with everyone who can see the record."""

from __future__ import annotations

import uuid

from sqlalchemy import CheckConstraint, Index, String, Text
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class RecordNote(WorkspaceEntity):
    __tablename__ = "record_notes"
    __table_args__ = (
        CheckConstraint("entity_type IN ('contact', 'company', 'lead')", name="entity_type"),
        Index("ix_record_notes_entity", "entity_type", "entity_id"),
    )

    entity_type: Mapped[str] = mapped_column(String(10), nullable=False)
    entity_id: Mapped[uuid.UUID] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)


__all__ = ["RecordNote"]
