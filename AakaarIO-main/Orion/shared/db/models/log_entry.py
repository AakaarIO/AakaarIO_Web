"""`LogEntry` — the structured log store. A Postgres table for MVP, per
the phase spec's own instruction ("Loki as a later swap") — `LogService`
is the one write path and `LogQueryService` the one read path, so a future
swap to Loki only touches those two classes, not every caller.
"""

from __future__ import annotations

import enum
import uuid
from typing import Any

from sqlalchemy import Enum, ForeignKey, Index, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class LogLevel(str, enum.Enum):
    DEBUG = "DEBUG"
    INFO = "INFO"
    WARNING = "WARNING"
    ERROR = "ERROR"


class LogEntry(WorkspaceEntity):
    __tablename__ = "log_entries"
    __table_args__ = (
        Index("ix_log_entries_run_id", "run_id"),
        Index("ix_log_entries_level_created_at", "level", "created_at"),
    )

    level: Mapped[LogLevel] = mapped_column(
        Enum(LogLevel, name="log_level", native_enum=True, validate_strings=True), nullable=False
    )
    message: Mapped[str] = mapped_column(Text, nullable=False)
    # All four filter dimensions the spec names, each optional — a log
    # line need not belong to a Run (e.g. a boot-time message), but when
    # it does, `run_id` is what "filter by Run" in the acceptance
    # criterion actually filters on.
    run_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("runs.id", ondelete="SET NULL"), nullable=True
    )
    pipeline_id: Mapped[uuid.UUID | None] = mapped_column(PGUUID(as_uuid=True), nullable=True)
    node_id: Mapped[uuid.UUID | None] = mapped_column(PGUUID(as_uuid=True), nullable=True)
    source: Mapped[str] = mapped_column(String(100), nullable=False)
    context: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default="{}")

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<LogEntry {self.level.value} {self.message[:40]!r}>"


__all__ = ["LogEntry", "LogLevel"]
