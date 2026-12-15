"""ORION AEGIS: departments, access policies (deny / JIT grants), agent identities.

Revision ID: 0025_aegis
Revises: 0024_nova_model_usage
Create Date: 2026-12-18
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0025_aegis"
down_revision: str | None = "0024_nova_model_usage"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
TS = sa.DateTime(timezone=True)
JSONB = postgresql.JSONB()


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


def _fk(table: str, column: str, target: str, ondelete: str) -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column], [f"{target}.id"], name=f"fk_{table}_{column}_{target}", ondelete=ondelete
    )


def upgrade() -> None:
    _entity(
        "departments",
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        constraints=(
            sa.UniqueConstraint("workspace_id", "name", name="uq_departments_workspace_id_name"),
        ),
    )
    _entity(
        "department_managers",
        sa.Column("department_id", UUID, nullable=False),
        sa.Column("user_id", UUID, nullable=False),
        constraints=(
            _fk("department_managers", "department_id", "departments", "CASCADE"),
            _fk("department_managers", "user_id", "users", "CASCADE"),
            sa.UniqueConstraint(
                "department_id", "user_id", name="uq_department_managers_department_id_user_id"
            ),
        ),
    )
    op.create_index(
        "ix_department_managers_department_id", "department_managers", ["department_id"]
    )
    op.create_index("ix_department_managers_user_id", "department_managers", ["user_id"])

    op.add_column("teams", sa.Column("department_id", UUID, nullable=True))
    op.create_foreign_key(
        "fk_teams_department_id_departments",
        "teams",
        "departments",
        ["department_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index("ix_teams_department_id", "teams", ["department_id"])

    _entity(
        "agent_identities",
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column("owner_id", UUID, nullable=False),
        sa.Column("capabilities", JSONB, server_default="[]", nullable=False),
        sa.Column("permissions", JSONB, server_default="[]", nullable=False),
        sa.Column("is_active", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("revoked_at", TS, nullable=True),
        constraints=(
            _fk("agent_identities", "owner_id", "users", "CASCADE"),
            sa.UniqueConstraint(
                "workspace_id", "name", name="uq_agent_identities_workspace_id_name"
            ),
        ),
    )
    op.create_index("ix_agent_identities_owner_id", "agent_identities", ["owner_id"])

    _entity(
        "access_policies",
        sa.Column("effect", sa.String(8), nullable=False),
        sa.Column("permission", sa.String(160), nullable=False),
        sa.Column("user_id", UUID, nullable=True),
        sa.Column("agent_id", UUID, nullable=True),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("expires_at", TS, nullable=True),
        sa.Column("revoked_at", TS, nullable=True),
        sa.Column("revoked_by", UUID, nullable=True),
        sa.Column("extra", JSONB, server_default="{}", nullable=False),
        constraints=(
            _fk("access_policies", "user_id", "users", "CASCADE"),
            _fk("access_policies", "agent_id", "agent_identities", "CASCADE"),
            _fk("access_policies", "revoked_by", "users", "SET NULL"),
            sa.CheckConstraint("effect IN ('allow', 'deny')", name="ck_access_policies_effect"),
            sa.CheckConstraint(
                "(user_id IS NULL) <> (agent_id IS NULL)", name="ck_access_policies_one_subject"
            ),
            sa.CheckConstraint(
                "effect = 'deny' OR expires_at IS NOT NULL",
                name="ck_access_policies_grant_expires",
            ),
        ),
    )
    op.create_index("ix_access_policies_user_id", "access_policies", ["user_id"])
    op.create_index("ix_access_policies_agent_id", "access_policies", ["agent_id"])


def downgrade() -> None:
    op.drop_table("access_policies")
    op.drop_table("agent_identities")
    op.drop_index("ix_teams_department_id", table_name="teams")
    op.drop_constraint("fk_teams_department_id_departments", "teams", type_="foreignkey")
    op.drop_column("teams", "department_id")
    op.drop_table("department_managers")
    op.drop_table("departments")
