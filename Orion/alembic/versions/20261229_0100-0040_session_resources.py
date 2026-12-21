"""Session resources: documents, links and queries kept with a work session.

Revision ID: 0040_session_resources
Revises: 0039_lead_notes
Create Date: 2026-12-29
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0040_session_resources"
down_revision: str | None = "0039_lead_notes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
TS = sa.DateTime(timezone=True)


def _entity(table: str) -> list[sa.SchemaItem]:
    """The columns and keys every workspace table carries."""
    return [
        sa.Column("id", UUID, server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("workspace_id", UUID, nullable=False),
        sa.Column("created_by", UUID, nullable=True),
        sa.Column("created_at", TS, server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", TS, server_default=sa.text("now()"), nullable=False),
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
    ]


def _indexes(table: str, *extra: str) -> None:
    for column in ("workspace_id", "created_by", *extra):
        op.create_index(f"ix_{table}_{column}", table, [column])


def upgrade() -> None:
    op.create_table(
        "session_files",
        *_entity("session_files"),
        sa.Column("session_id", UUID, nullable=False),
        sa.Column("kind", sa.String(8), nullable=False),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("size", sa.Integer(), nullable=True),
        sa.Column("sha256", sa.String(64), nullable=True),
        sa.Column("url", sa.Text(), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("wrapped_key", sa.LargeBinary(), nullable=True),
        sa.ForeignKeyConstraint(
            ["session_id"],
            ["work_sessions.id"],
            name="fk_session_files_session_id_work_sessions",
            ondelete="CASCADE",
        ),
        sa.CheckConstraint("kind IN ('file', 'link')", name="ck_session_files_kind"),
        sa.CheckConstraint(
            "(kind = 'file' AND wrapped_key IS NOT NULL AND size IS NOT NULL)"
            " OR (kind = 'link' AND url IS NOT NULL)",
            name="ck_session_files_shape",
        ),
    )
    _indexes("session_files", "session_id")
    op.create_table(
        "session_file_blobs",
        sa.Column("file_id", UUID, nullable=False),
        sa.Column("ciphertext", sa.LargeBinary(), nullable=False),
        sa.PrimaryKeyConstraint("file_id", name="pk_session_file_blobs"),
        sa.ForeignKeyConstraint(
            ["file_id"],
            ["session_files.id"],
            name="fk_session_file_blobs_file_id_session_files",
            ondelete="CASCADE",
        ),
    )
    op.create_table(
        "session_queries",
        *_entity("session_queries"),
        sa.Column("session_id", UUID, nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("body", sa.Text(), nullable=True),
        sa.Column("status", sa.String(10), server_default="open", nullable=False),
        sa.Column("resolved_by", UUID, nullable=True),
        sa.Column("resolved_at", TS, nullable=True),
        sa.ForeignKeyConstraint(
            ["session_id"],
            ["work_sessions.id"],
            name="fk_session_queries_session_id_work_sessions",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["resolved_by"],
            ["users.id"],
            name="fk_session_queries_resolved_by_users",
            ondelete="SET NULL",
        ),
        sa.CheckConstraint("status IN ('open', 'resolved')", name="ck_session_queries_status"),
    )
    _indexes("session_queries", "session_id")
    op.create_table(
        "session_query_replies",
        *_entity("session_query_replies"),
        sa.Column("query_id", UUID, nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.ForeignKeyConstraint(
            ["query_id"],
            ["session_queries.id"],
            name="fk_session_query_replies_query_id_session_queries",
            ondelete="CASCADE",
        ),
    )
    _indexes("session_query_replies", "query_id")


def downgrade() -> None:
    op.drop_table("session_query_replies")
    op.drop_table("session_queries")
    op.drop_table("session_file_blobs")
    op.drop_table("session_files")
