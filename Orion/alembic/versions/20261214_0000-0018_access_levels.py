"""Access levels, reporting lines and workspace invitations.

Every member gets a level: 5 Owner, 4 Admin, 3 Manager, 2 Team Lead, 1 Employee
(shared/auth_rbac/levels.py), and may report to someone above them.

Existing members keep the access they have: whoever the workspace was created
for becomes its Owner, everyone else who can administer it becomes an Admin,
and the rest start as Employees with their current roles untouched.

Revision ID: 0018_access_levels
Revises: 0017_meeting_video
Create Date: 2026-12-14
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0018_access_levels"
down_revision: str | None = "0017_meeting_video"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)

_ADMINS = """
    SELECT ur.user_id FROM user_roles ur
    JOIN roles r ON r.id = ur.role_id
    JOIN role_permissions rp ON rp.role_id = r.id
    JOIN permissions p ON p.id = rp.permission_id
    WHERE p.resource = 'workspace' AND p.action = 'admin'
"""


def upgrade() -> None:
    op.add_column(
        "users", sa.Column("level", sa.SmallInteger(), server_default="1", nullable=False)
    )
    op.create_check_constraint("ck_users_level", "users", "level BETWEEN 1 AND 5")
    op.add_column("users", sa.Column("manager_id", UUID, nullable=True))
    op.create_foreign_key(
        "fk_users_manager_id_users", "users", "users", ["manager_id"], ["id"], ondelete="SET NULL"
    )
    op.create_index("ix_users_manager_id", "users", ["manager_id"])

    op.execute(f"UPDATE users SET level = 4 WHERE id IN ({_ADMINS})")
    # The AakaarIO account the workspace belongs to.
    op.execute(
        "UPDATE users u SET level = 5 FROM workspaces w "
        "WHERE w.id = u.workspace_id AND w.external_ref IS NOT NULL "
        "AND u.external_ref = w.external_ref"
    )
    # Workspaces made by an operator have no such account: the first active admin owns them.
    op.execute(
        "UPDATE users SET level = 5 WHERE id IN ("
        " SELECT DISTINCT ON (a.workspace_id) a.id FROM users a"
        " WHERE a.level = 4 AND a.is_active AND NOT EXISTS ("
        "  SELECT 1 FROM users o WHERE o.workspace_id = a.workspace_id AND o.level = 5)"
        " ORDER BY a.workspace_id, a.created_at, a.id)"
    )

    op.create_table(
        "workspace_invites",
        sa.Column("id", UUID, server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("workspace_id", UUID, nullable=False),
        sa.Column("created_by", UUID, nullable=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.Column("email", sa.String(320), nullable=False),
        sa.Column("level", sa.SmallInteger(), nullable=False),
        sa.Column("manager_id", UUID, nullable=True),
        sa.Column("token_hash", sa.String(64), nullable=False),
        sa.Column("status", sa.String(16), server_default="pending", nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("accepted_by", UUID, nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_workspace_invites"),
        sa.ForeignKeyConstraint(
            ["workspace_id"],
            ["workspaces.id"],
            name="fk_workspace_invites_workspace_id_workspaces",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
            name="fk_workspace_invites_created_by_users",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["manager_id"],
            ["users.id"],
            name="fk_workspace_invites_manager_id_users",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["accepted_by"],
            ["users.id"],
            name="fk_workspace_invites_accepted_by_users",
            ondelete="SET NULL",
        ),
        sa.UniqueConstraint("token_hash", name="uq_workspace_invites_token_hash"),
        sa.CheckConstraint("level BETWEEN 1 AND 5", name="ck_workspace_invites_level"),
        sa.CheckConstraint(
            "status IN ('pending', 'accepted', 'revoked')", name="ck_workspace_invites_status"
        ),
    )
    op.create_index("ix_workspace_invites_workspace_id", "workspace_invites", ["workspace_id"])
    op.create_index("ix_workspace_invites_created_by", "workspace_invites", ["created_by"])
    # One open invitation per person per workspace.
    op.create_index(
        "uq_workspace_invites_open",
        "workspace_invites",
        ["workspace_id", "email"],
        unique=True,
        postgresql_where=sa.text("status = 'pending'"),
    )


def downgrade() -> None:
    op.drop_table("workspace_invites")
    op.drop_index("ix_users_manager_id", table_name="users")
    op.drop_constraint("fk_users_manager_id_users", "users", type_="foreignkey")
    op.drop_column("users", "manager_id")
    op.drop_constraint("ck_users_level", "users", type_="check")
    op.drop_column("users", "level")
