"""Work tracking: real task fields and history, sessions (sprints), saved reports.

* tasks gain stage, priority, kind, size, the original due date, when work was
  handed in, and how often it was sent back. `status` stays as the open/closed
  flag other features read; the model keeps the two in step.
* task_events records each change to a stage, due date, assignee or session.
* work_sessions is a period of work of any length; session_reports keeps the
  mid-week, weekly and final figures as they were at the time.

Revision ID: 0019_work_tracking
Revises: 0018_access_levels
Create Date: 2026-12-14
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0019_work_tracking"
down_revision: str | None = "0018_access_levels"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
TS = sa.DateTime(timezone=True)


def _entity(table: str, *columns: sa.Column, constraints: tuple = ()) -> None:
    """A tenant-owned table: id, workspace_id, created_by, timestamps (rule 2)."""
    op.create_table(
        table,
        sa.Column("id", UUID, server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("workspace_id", UUID, nullable=False),
        sa.Column("created_by", UUID, nullable=True),
        sa.Column("created_at", TS, server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", TS, server_default=sa.text("now()"), nullable=False),
        *columns,
        sa.PrimaryKeyConstraint("id", name=f"pk_{table}"),
        sa.ForeignKeyConstraint(
            ["workspace_id"],
            ["workspaces.id"],
            name=f"fk_{table}_workspace_id_workspaces",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"], ["users.id"], name=f"fk_{table}_created_by_users", ondelete="SET NULL"
        ),
        *constraints,
    )
    op.create_index(f"ix_{table}_workspace_id", table, ["workspace_id"])
    op.create_index(f"ix_{table}_created_by", table, ["created_by"])


def upgrade() -> None:
    _entity(
        "work_sessions",
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("goal", sa.Text(), nullable=True),
        sa.Column("team_id", UUID, nullable=True),
        sa.Column("starts_on", sa.Date(), nullable=False),
        sa.Column("ends_on", sa.Date(), nullable=False),
        sa.Column("closed_at", TS, nullable=True),
        constraints=(
            sa.ForeignKeyConstraint(
                ["team_id"],
                ["teams.id"],
                name="fk_work_sessions_team_id_teams",
                ondelete="SET NULL",
            ),
            sa.CheckConstraint("ends_on >= starts_on", name="ck_work_sessions_dates"),
        ),
    )
    op.create_index("ix_work_sessions_team_id", "work_sessions", ["team_id"])
    _entity(
        "session_reports",
        sa.Column("session_id", UUID, nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("week", sa.SmallInteger(), nullable=False),
        sa.Column("as_of", sa.Date(), nullable=False),
        sa.Column("data", postgresql.JSONB(), nullable=False),
        constraints=(
            sa.ForeignKeyConstraint(
                ["session_id"],
                ["work_sessions.id"],
                name="fk_session_reports_session_id_work_sessions",
                ondelete="CASCADE",
            ),
            sa.UniqueConstraint(
                "session_id", "kind", "week", name="uq_session_reports_session_id_kind_week"
            ),
            sa.CheckConstraint(
                "kind IN ('mid_week', 'week', 'final')", name="ck_session_reports_kind"
            ),
        ),
    )

    for column in (
        sa.Column("stage", sa.String(16), server_default="todo", nullable=False),
        sa.Column("priority", sa.String(8), server_default="medium", nullable=False),
        sa.Column("kind", sa.String(8), server_default="task", nullable=False),
        sa.Column("size", sa.String(1), server_default="M", nullable=False),
        sa.Column("original_due_date", sa.Date(), nullable=True),
        sa.Column("submitted_at", TS, nullable=True),
        sa.Column("sent_back", sa.SmallInteger(), server_default="0", nullable=False),
        sa.Column("session_id", UUID, nullable=True),
        sa.Column("session_added_at", TS, nullable=True),
    ):
        op.add_column("tasks", column)
    op.execute(
        "UPDATE tasks SET original_due_date = due_date,"
        " submitted_at = CASE WHEN status = 'COMPLETED' THEN completed_at END,"
        " stage = CASE WHEN status = 'COMPLETED' THEN 'done' ELSE 'todo' END"
    )
    op.create_check_constraint(
        "ck_tasks_stage", "tasks", "stage IN ('todo', 'in_progress', 'review', 'done')"
    )
    op.create_check_constraint(
        "ck_tasks_priority", "tasks", "priority IN ('low', 'medium', 'high')"
    )
    op.create_check_constraint("ck_tasks_kind", "tasks", "kind IN ('task', 'bug')")
    op.create_check_constraint("ck_tasks_size", "tasks", "size IN ('S', 'M', 'L')")
    op.create_foreign_key(
        "fk_tasks_session_id_work_sessions",
        "tasks",
        "work_sessions",
        ["session_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index("ix_tasks_session_id", "tasks", ["session_id"])

    _entity(
        "task_events",
        sa.Column("task_id", UUID, nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("before", sa.String(200), nullable=True),
        sa.Column("after", sa.String(200), nullable=True),
        constraints=(
            sa.ForeignKeyConstraint(
                ["task_id"], ["tasks.id"], name="fk_task_events_task_id_tasks", ondelete="CASCADE"
            ),
        ),
    )
    op.create_index("ix_task_events_task_id", "task_events", ["task_id"])


def downgrade() -> None:
    op.drop_table("task_events")
    op.drop_index("ix_tasks_session_id", table_name="tasks")
    op.drop_constraint("fk_tasks_session_id_work_sessions", "tasks", type_="foreignkey")
    for name in ("stage", "priority", "kind", "size"):
        op.drop_constraint(f"ck_tasks_{name}", "tasks", type_="check")
    for column in (
        "session_added_at", "session_id", "sent_back", "submitted_at", "original_due_date",
        "size", "kind", "priority", "stage",
    ):  # fmt: skip
        op.drop_column("tasks", column)
    op.drop_table("session_reports")
    op.drop_table("work_sessions")
