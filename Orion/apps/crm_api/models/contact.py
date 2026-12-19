"""Contact — a real person, optionally tied to a Company."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import ForeignKey, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class Contact(WorkspaceEntity):
    __tablename__ = "contacts"
    # Idempotent upserts from integrations (e.g. AakaarIO: source "aakaario",
    # id "user:<uid>"). Unique per workspace, so a replayed event updates the
    # same row instead of creating a duplicate.
    __table_args__ = (
        UniqueConstraint(
            "workspace_id",
            "external_source",
            "external_id",
            name="uq_contacts_workspace_id_external_source_external_id",
        ),
    )
    external_source: Mapped[str | None] = mapped_column(String(40), nullable=True)
    external_id: Mapped[str | None] = mapped_column(String(160), nullable=True)

    first_name: Mapped[str] = mapped_column(String(100), nullable=False)
    last_name: Mapped[str] = mapped_column(String(100), nullable=False)
    email: Mapped[str | None] = mapped_column(String(320), nullable=True, index=True)
    phone: Mapped[str | None] = mapped_column(String(50), nullable=True)
    title: Mapped[str | None] = mapped_column(String(150), nullable=True)

    company_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("companies.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    # The relationship: "customer", "prospect" or "partner".
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="prospect")
    # Who looks after them, as typed (usually a teammate's name).
    owner: Mapped[str | None] = mapped_column(String(120), nullable=True)
    # The teammate who owns it. `owner` keeps their name for display (and the
    # free-text owners saved before owner_id existed).
    owner_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    tags: Mapped[list[Any]] = mapped_column(JSONB, nullable=False, server_default="[]")

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<Contact {self.first_name} {self.last_name}>"


__all__ = ["Contact"]
