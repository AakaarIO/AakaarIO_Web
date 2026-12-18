"""GitHub: commits, branches, pull requests and issues of the chosen repositories.

Revision ID: 0034_github_tracking
Revises: 0033_habits
Create Date: 2026-12-27
"""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0034_github_tracking"
down_revision: str | None = "0033_habits"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
TS = sa.DateTime(timezone=True)
TABLES = ("github_commits", "github_branches", "github_pulls", "github_issues")


def _entity(
    table: str,
    *columns: sa.Column[Any],
    constraints: tuple[sa.Constraint, ...] = (),
    task: bool = True,
) -> None:
    """A tenant-owned table in one repository: id, workspace_id, created_by, timestamps."""
    extra = [sa.Column("task_id", UUID, nullable=True)] if task else []
    fks = (
        [
            sa.ForeignKeyConstraint(
                ["task_id"], ["tasks.id"], name=f"fk_{table}_task_id_tasks", ondelete="SET NULL"
            )
        ]
        if task
        else []
    )
    op.create_table(
        table,
        sa.Column("id", UUID, server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("workspace_id", UUID, nullable=False),
        sa.Column("created_by", UUID, nullable=True),
        sa.Column("created_at", TS, server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", TS, server_default=sa.text("now()"), nullable=False),
        sa.Column("repo_id", sa.BigInteger(), nullable=False),
        sa.Column("repo", sa.String(200), nullable=False),
        *columns,
        *extra,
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
        *fks,
        *constraints,
    )
    op.create_index(f"ix_{table}_workspace_id", table, ["workspace_id"])
    op.create_index(f"ix_{table}_created_by", table, ["created_by"])
    if task:
        op.create_index(f"ix_{table}_task_id", table, ["task_id"])


def upgrade() -> None:
    _entity(
        "github_commits",
        sa.Column("sha", sa.String(40), nullable=False),
        sa.Column("author_login", sa.String(100), nullable=True),
        sa.Column("author_name", sa.String(200), nullable=True),
        sa.Column("title", sa.String(300), server_default="", nullable=False),
        sa.Column("message", sa.Text(), server_default="", nullable=False),
        sa.Column("committed_at", TS, nullable=True),
        sa.Column("url", sa.String(400), server_default="", nullable=False),
        sa.Column("branch", sa.String(255), nullable=True),
        constraints=(
            sa.UniqueConstraint("workspace_id", "repo_id", "sha", name="uq_github_commits_sha"),
        ),
    )
    op.create_index(
        "ix_github_commits_repo_at", "github_commits", ["workspace_id", "repo_id", "committed_at"]
    )
    _entity(
        "github_branches",
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("head_sha", sa.String(40), nullable=True),
        sa.Column("protected", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("pushed_at", TS, nullable=True),
        sa.Column("deleted", sa.Boolean(), server_default="false", nullable=False),
        constraints=(
            sa.UniqueConstraint("workspace_id", "repo_id", "name", name="uq_github_branches_name"),
        ),
    )
    _entity(
        "github_pulls",
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(300), server_default="", nullable=False),
        sa.Column("state", sa.String(8), nullable=False),
        sa.Column("draft", sa.Boolean(), server_default="false", nullable=False),
        sa.Column("author", sa.String(100), nullable=True),
        sa.Column("head", sa.String(255), nullable=True),
        sa.Column("base", sa.String(255), nullable=True),
        sa.Column("url", sa.String(400), server_default="", nullable=False),
        sa.Column("opened_at", TS, nullable=True),
        sa.Column("changed_at", TS, nullable=False),
        sa.Column("merged_at", TS, nullable=True),
        sa.Column("closed_at", TS, nullable=True),
        constraints=(
            sa.UniqueConstraint("workspace_id", "repo_id", "number", name="uq_github_pulls_number"),
            sa.CheckConstraint(
                "state IN ('open', 'closed', 'merged')", name="ck_github_pulls_state"
            ),
        ),
    )
    op.create_index(
        "ix_github_pulls_repo_at", "github_pulls", ["workspace_id", "repo_id", "changed_at"]
    )
    _entity(
        "github_issues",
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(300), server_default="", nullable=False),
        sa.Column("state", sa.String(8), nullable=False),
        sa.Column("author", sa.String(100), nullable=True),
        sa.Column("assignees", postgresql.JSONB(), server_default="[]", nullable=False),
        sa.Column("labels", postgresql.JSONB(), server_default="[]", nullable=False),
        sa.Column("url", sa.String(400), server_default="", nullable=False),
        sa.Column("opened_at", TS, nullable=True),
        sa.Column("changed_at", TS, nullable=False),
        sa.Column("closed_at", TS, nullable=True),
        constraints=(
            sa.UniqueConstraint(
                "workspace_id", "repo_id", "number", name="uq_github_issues_number"
            ),
        ),
        task=False,
    )
    op.create_index(
        "ix_github_issues_repo_at", "github_issues", ["workspace_id", "repo_id", "changed_at"]
    )


def downgrade() -> None:
    for table in reversed(TABLES):
        op.drop_table(table)
