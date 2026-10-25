"""The Run row — the only channel through which progress reaches the API layer.

global_rule 5: every long-running operation creates one of these and is driven
through `shared.runs.state_machine`. Workers write progress here; routers only
ever read it.

`output` is deliberately typed as a JSONB blob of *summary* data (row counts,
durations, artifact URIs). Connector credentials must never reach it —
`RunService` redacts defensively, see global_rule 6.
"""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import DateTime, Enum, Index, Integer, Numeric, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity
from shared.runs.state_machine import RunState


class Run(WorkspaceEntity):
    __tablename__ = "runs"
    __table_args__ = (
        # "What is happening in this workspace right now" and "history for
        # this pipeline" are both served by this composite.
        Index("ix_runs_workspace_state", "workspace_id", "state"),
        Index("ix_runs_workspace_target", "workspace_id", "target_type", "target_id"),
    )

    # What kind of work this is ("ingestion", "pipeline", "quality", ...) and
    # which entity it acts on. Kept as loose strings rather than an FK because
    # Runs are shared across both services and every future domain table.
    run_type: Mapped[str] = mapped_column(String(100), nullable=False)
    target_type: Mapped[str | None] = mapped_column(String(100), nullable=True)
    target_id: Mapped[str | None] = mapped_column(String(100), nullable=True)

    state: Mapped[RunState] = mapped_column(
        Enum(RunState, name="run_state", native_enum=True, validate_strings=True),
        nullable=False,
        default=RunState.QUEUED,
        server_default=RunState.QUEUED.value,
        index=True,
    )

    attempt: Mapped[int] = mapped_column(Integer, nullable=False, server_default="1")

    # 0-100. Generic across every run_type — a pipeline run reports percent
    # of steps done, an ingestion run reports percent of estimated rows read.
    # Bounds are enforced at the schema layer, same as Lead.score.
    progress: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, server_default="0")
    # Ingestion-specific, but kept on the shared row rather than a
    # per-run_type table — Phase 4's own instruction not to copy-paste the
    # run concept per module extends to not forking its schema either.
    records_processed: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")

    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    # Populated on FAILED. Free text so worker tracebacks survive intact —
    # already redacted by the time it lands here.
    error: Mapped[str | None] = mapped_column(Text, nullable=True)
    output: Mapped[dict[str, Any] | None] = mapped_column(JSONB, nullable=True)

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<Run {self.run_type} {self.state.value} attempt={self.attempt}>"


__all__ = ["Run"]
