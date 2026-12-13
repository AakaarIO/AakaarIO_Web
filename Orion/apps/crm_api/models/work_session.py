"""Work sessions (sprints) and the reports saved while they run."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class WorkSession(WorkspaceEntity):
    """A period of work. `team_id` NULL means the whole company."""

    __tablename__ = "work_sessions"
    __table_args__ = (CheckConstraint("ends_on >= starts_on", name="dates"),)

    name: Mapped[str] = mapped_column(String(120), nullable=False)
    goal: Mapped[str | None] = mapped_column(Text, nullable=True)
    team_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("teams.id", ondelete="SET NULL"), nullable=True, index=True
    )
    starts_on: Mapped[date] = mapped_column(Date, nullable=False)
    ends_on: Mapped[date] = mapped_column(Date, nullable=False)
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class SessionReport(WorkspaceEntity):
    """Figures as they stood at the end of `as_of`. Written once, never updated."""

    __tablename__ = "session_reports"
    __table_args__ = (
        UniqueConstraint(
            "session_id", "kind", "week", name="uq_session_reports_session_id_kind_week"
        ),
        CheckConstraint("kind IN ('mid_week', 'week', 'final')", name="kind"),
    )

    session_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("work_sessions.id", ondelete="CASCADE"), nullable=False
    )
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    week: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    as_of: Mapped[date] = mapped_column(Date, nullable=False)
    data: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)


__all__ = ["SessionReport", "WorkSession"]
