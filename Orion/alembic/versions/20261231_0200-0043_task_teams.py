"""Tasks belong to a team; priority gains Urgent (shown as P0).

* tasks.team_id: the team the work is for. Only its members can be given it.
  Filled in for existing tasks from their session's team, else from the team
  their assignee is in, when that person is in exactly one.
* priority: 'urgent' joins low, medium and high (P0 to P3).

Revision ID: 0043_task_teams
Revises: 0042_automation_cards
Create Date: 2026-12-31
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0043_task_teams"
down_revision: str | None = "0042_automation_cards"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("tasks", sa.Column("team_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.create_foreign_key(
        "fk_tasks_team_id_teams", "tasks", "teams", ["team_id"], ["id"], ondelete="SET NULL"
    )
    op.create_index("ix_tasks_team_id", "tasks", ["team_id"])
    op.drop_constraint("ck_tasks_priority", "tasks", type_="check")
    op.create_check_constraint(
        "ck_tasks_priority", "tasks", "priority IN ('urgent', 'high', 'medium', 'low')"
    )
    op.execute(
        "UPDATE tasks t SET team_id = s.team_id FROM work_sessions s "
        "WHERE t.session_id = s.id AND s.team_id IS NOT NULL"
    )
    op.execute(
        "UPDATE tasks t SET team_id = one.team_id FROM ("
        "  SELECT m.user_id, min(m.team_id::text)::uuid AS team_id FROM team_members m"
        "  GROUP BY m.user_id HAVING count(*) = 1"
        ") one WHERE t.team_id IS NULL AND t.assigned_to = one.user_id"
    )


def downgrade() -> None:
    op.execute("UPDATE tasks SET priority = 'high' WHERE priority = 'urgent'")
    op.drop_constraint("ck_tasks_priority", "tasks", type_="check")
    op.create_check_constraint("ck_tasks_priority", "tasks", "priority IN ('low', 'medium', 'high')")
    op.drop_index("ix_tasks_team_id", table_name="tasks")
    op.drop_constraint("fk_tasks_team_id_teams", "tasks", type_="foreignkey")
    op.drop_column("tasks", "team_id")
