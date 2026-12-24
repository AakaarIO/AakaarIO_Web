"""Task — a to-do or a bug, optionally attached to a Lead or Deal, assigned to
a User and planned into a work session. `task.completed` is the event Phase 3's
automation engine hooks.

`stage` is where the work stands (todo → in_progress → review → done). `status`
is the older open/closed flag that integrations and filters read; the listener
at the bottom keeps the two in step whichever one is written.
"""

from __future__ import annotations

import enum
import uuid
from datetime import UTC, date, datetime
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    event,
    inspect,
)
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class TaskStatus(str, enum.Enum):
    OPEN = "OPEN"
    COMPLETED = "COMPLETED"


class Task(WorkspaceEntity):
    __tablename__ = "tasks"
    # Idempotent upserts from integrations (e.g. AakaarIO: source "aakaario",
    # id "user:<uid>"). Unique per workspace, so a replayed event updates the
    # same row instead of creating a duplicate.
    __table_args__ = (
        UniqueConstraint(
            "workspace_id",
            "external_source",
            "external_id",
            name="uq_tasks_workspace_id_external_source_external_id",
        ),
        CheckConstraint("stage IN ('todo', 'in_progress', 'review', 'done')", name="stage"),
        # urgent, high, medium, low: shown as P0 to P3
        CheckConstraint("priority IN ('urgent', 'high', 'medium', 'low')", name="priority"),
        CheckConstraint("kind IN ('task', 'bug')", name="kind"),
        CheckConstraint("size IN ('S', 'M', 'L')", name="size"),
    )
    external_source: Mapped[str | None] = mapped_column(String(40), nullable=True)
    external_id: Mapped[str | None] = mapped_column(String(160), nullable=True)

    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    # The first due date it was given. Timeliness is judged against this one.
    original_due_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    status: Mapped[TaskStatus] = mapped_column(
        Enum(TaskStatus, name="task_status", native_enum=True, validate_strings=True),
        nullable=False,
        default=TaskStatus.OPEN,
        server_default=TaskStatus.OPEN.value,
        index=True,
    )
    stage: Mapped[str] = mapped_column(String(16), nullable=False, server_default="todo")
    priority: Mapped[str] = mapped_column(String(8), nullable=False, server_default="medium")
    kind: Mapped[str] = mapped_column(String(8), nullable=False, server_default="task")
    size: Mapped[str] = mapped_column(String(1), nullable=False, server_default="M")
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    # When the work was handed in. Waiting for approval never makes someone late.
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    sent_back: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="0")

    assigned_to: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )
    lead_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("leads.id", ondelete="CASCADE"), nullable=True, index=True
    )
    deal_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("deals.id", ondelete="CASCADE"), nullable=True, index=True
    )
    session_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("work_sessions.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    session_added_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # The team the work is for: only its members can be given it.
    team_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("teams.id", ondelete="SET NULL"), nullable=True, index=True
    )

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<Task {self.title} {self.stage}>"


class TaskEvent(WorkspaceEntity):
    """One change to a task. `created_by` is who made it."""

    __tablename__ = "task_events"

    task_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False, index=True
    )
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    before: Mapped[str | None] = mapped_column(String(200), nullable=True)
    after: Mapped[str | None] = mapped_column(String(200), nullable=True)


def _keep_in_step(_mapper: Any, _connection: Any, task: Task) -> None:
    state = inspect(task)
    changed = {a.key for a in state.attrs if a.history.has_changes()}
    if "stage" in changed and task.stage is not None:
        task.status = TaskStatus.COMPLETED if task.stage == "done" else TaskStatus.OPEN
    elif "status" in changed:  # written by an integration that only knows open/closed
        task.stage = "done" if task.status == TaskStatus.COMPLETED else "todo"
    if task.status == TaskStatus.COMPLETED:
        task.completed_at = task.completed_at or datetime.now(UTC)
        task.submitted_at = task.submitted_at or task.completed_at
    elif changed & {"stage", "status"}:
        task.completed_at = None
        if task.stage != "review":
            task.submitted_at = None
    if task.original_due_date is None:
        task.original_due_date = task.due_date


event.listen(Task, "before_insert", _keep_in_step)
event.listen(Task, "before_update", _keep_in_step)


__all__ = ["Task", "TaskEvent", "TaskStatus"]
