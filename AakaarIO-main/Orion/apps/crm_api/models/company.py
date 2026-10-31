"""Company — the organisation a Contact belongs to and a Deal is done with."""

from __future__ import annotations

from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class Company(WorkspaceEntity):
    __tablename__ = "companies"

    name: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    domain: Mapped[str | None] = mapped_column(String(255), nullable=True)
    industry: Mapped[str | None] = mapped_column(String(100), nullable=True)

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<Company {self.name}>"


__all__ = ["Company"]
