"""Team access: what an Admin hands a team from a list, and the permissions behind it.

* team_access: one row per item given to a team (all members, its leads, or one
  person), or taken back from one person. With no team: given to one person
  directly, or blocked for them whatever their teams say (the People list).
* workspaces.access_settings: the company's choices, such as keeping the GitHub
  page for teams given it.
* New permissions: databelt:read, github:read, github:report, automations:own,
  automations:act. Roles are filled in so that nobody gains or loses anything
  today: whoever could see tasks keeps the GitHub page (github:read), whoever
  could create tasks can still report issues (github:report), whoever could
  change pipelines can open the Data Belt (databelt:read), and full-access
  (Owner and Admin) roles get every new permission.

Revision ID: 0045_team_access
Revises: 0044_github_events
Create Date: 2026-12-31
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0045_team_access"
down_revision: str | None = "0044_github_events"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
TS = sa.DateTime(timezone=True)
T = "team_access"

NEW = [
    ("databelt", "read", "Open the Data Belt to look, without changing anything"),
    ("github", "read", "See the GitHub page: activity, commits, branches, pull requests, issues"),
    ("github", "report", "Report issues into the repositories an Admin opened for it"),
    ("automations", "own", "Build, test, schedule and run their own automations"),
    ("automations", "act", "Use steps that change things in their own automations"),
]
# (new permission, roles that hold this one get it)
FROM = [("github:read", "tasks:read"), ("github:report", "tasks:write"), ("databelt:read", "pipelines:write")]


def upgrade() -> None:
    op.create_table(
        T,
        sa.Column("id", UUID, server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("workspace_id", UUID, nullable=False),
        sa.Column("created_by", UUID, nullable=True),
        sa.Column("created_at", TS, server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", TS, server_default=sa.text("now()"), nullable=False),
        sa.Column("team_id", UUID, nullable=True),
        sa.Column("item", sa.String(40), nullable=False),
        sa.Column("applies_to", sa.String(8), server_default="members", nullable=False),
        sa.Column("user_id", UUID, nullable=True),
        sa.Column("effect", sa.String(8), server_default="grant", nullable=False),
        sa.PrimaryKeyConstraint("id", name=f"pk_{T}"),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], name=f"fk_{T}_workspace_id_workspaces", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["created_by"], ["users.id"], name=f"fk_{T}_created_by_users", ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["team_id"], ["teams.id"], name=f"fk_{T}_team_id_teams", ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=f"fk_{T}_user_id_users", ondelete="CASCADE"),
        sa.CheckConstraint("applies_to IN ('members', 'leads', 'person')", name=f"ck_{T}_applies_to"),
        sa.CheckConstraint("effect IN ('grant', 'exclude')", name=f"ck_{T}_effect"),
        sa.CheckConstraint("(applies_to = 'person') = (user_id IS NOT NULL)", name=f"ck_{T}_person_named"),
        sa.CheckConstraint("effect = 'grant' OR applies_to = 'person'", name=f"ck_{T}_exclude_one_person"),
        sa.CheckConstraint("team_id IS NOT NULL OR applies_to = 'person'", name=f"ck_{T}_no_team_is_one_person"),
    )  # fmt: skip
    for column in ("workspace_id", "created_by", "team_id", "user_id"):
        op.create_index(f"ix_{T}_{column}", T, [column])
    op.add_column("workspaces", sa.Column("access_settings", postgresql.JSONB(), server_default="{}", nullable=False))

    for resource, action, description in NEW:
        op.execute(
            sa.text(
                "INSERT INTO permissions (id, resource, action, description, created_at, updated_at) "
                "VALUES (gen_random_uuid(), :r, :a, :d, now(), now()) ON CONFLICT (resource, action) DO NOTHING"
            ).bindparams(r=resource, a=action, d=description)
        )
    grant = (
        "INSERT INTO role_permissions (role_id, permission_id) "
        "SELECT DISTINCT rp.role_id, new.id FROM role_permissions rp "
        "JOIN permissions held ON held.id = rp.permission_id "
        "JOIN permissions new ON new.resource || ':' || new.action = :new "
        "WHERE held.resource || ':' || held.action = :held "
        "AND NOT EXISTS (SELECT 1 FROM role_permissions x WHERE x.role_id = rp.role_id AND x.permission_id = new.id)"
    )
    for new, held in FROM:
        op.execute(sa.text(grant).bindparams(new=new, held=held))
    # Full-access roles (they hold workspace:admin) get every new permission.
    for resource, action, _ in NEW:
        op.execute(sa.text(grant).bindparams(new=f"{resource}:{action}", held="workspace:admin"))


def downgrade() -> None:
    op.execute(
        "DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE "
        "(resource, action) IN (('databelt','read'),('github','read'),('github','report'),"
        "('automations','own'),('automations','act')))"
    )
    op.execute(
        "DELETE FROM permissions WHERE (resource, action) IN (('databelt','read'),('github','read'),"
        "('github','report'),('automations','own'),('automations','act'))"
    )
    op.drop_column("workspaces", "access_settings")
    op.drop_table(T)
