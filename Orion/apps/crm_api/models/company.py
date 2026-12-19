"""Company — the organisation a Contact belongs to and a Deal is done with."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import ForeignKey, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class Company(WorkspaceEntity):
    __tablename__ = "companies"

    name: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    domain: Mapped[str | None] = mapped_column(String(255), nullable=True)
    industry: Mapped[str | None] = mapped_column(String(100), nullable=True)
    size: Mapped[str | None] = mapped_column(String(30), nullable=True)
    phone: Mapped[str | None] = mapped_column(String(50), nullable=True)
    headquarters: Mapped[str | None] = mapped_column(String(200), nullable=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="prospect")
    owner: Mapped[str | None] = mapped_column(String(120), nullable=True)
    # The teammate who owns it. `owner` keeps their name for display (and the
    # free-text owners saved before owner_id existed).
    owner_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    tags: Mapped[list[Any]] = mapped_column(JSONB, nullable=False, server_default="[]")

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<Company {self.name}>"


__all__ = ["Company"]
