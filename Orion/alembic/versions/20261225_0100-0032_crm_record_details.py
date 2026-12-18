"""Contacts and companies: relationship status, owner, tags and company details; record notes.

Revision ID: 0032_crm_record_details
Revises: 0031_meeting_attendance
Create Date: 2026-12-25
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0032_crm_record_details"
down_revision: str | None = "0031_meeting_attendance"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "record_notes",
        sa.Column("entity_type", sa.String(length=10), nullable=False),
        sa.Column("entity_id", sa.UUID(), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("id", sa.UUID(), server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("workspace_id", sa.UUID(), nullable=False),
        sa.Column("created_by", sa.UUID(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "entity_type IN ('contact', 'company')", name=op.f("ck_record_notes_entity_type")
        ),
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
            name=op.f("fk_record_notes_created_by_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["workspace_id"],
            ["workspaces.id"],
            name=op.f("fk_record_notes_workspace_id_workspaces"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_record_notes")),
    )
    op.create_index(
        op.f("ix_record_notes_created_by"), "record_notes", ["created_by"], unique=False
    )
    op.create_index(
        "ix_record_notes_entity", "record_notes", ["entity_type", "entity_id"], unique=False
    )
    op.create_index(
        op.f("ix_record_notes_workspace_id"), "record_notes", ["workspace_id"], unique=False
    )
    op.add_column("companies", sa.Column("size", sa.String(length=30), nullable=True))
    op.add_column("companies", sa.Column("phone", sa.String(length=50), nullable=True))
    op.add_column("companies", sa.Column("headquarters", sa.String(length=200), nullable=True))
    op.add_column(
        "companies",
        sa.Column("status", sa.String(length=16), server_default="prospect", nullable=False),
    )
    op.add_column("companies", sa.Column("owner", sa.String(length=120), nullable=True))
    op.add_column(
        "companies",
        sa.Column(
            "tags", postgresql.JSONB(astext_type=sa.Text()), server_default="[]", nullable=False
        ),
    )
    op.add_column(
        "contacts",
        sa.Column("status", sa.String(length=16), server_default="prospect", nullable=False),
    )
    op.add_column("contacts", sa.Column("owner", sa.String(length=120), nullable=True))
    op.add_column(
        "contacts",
        sa.Column(
            "tags", postgresql.JSONB(astext_type=sa.Text()), server_default="[]", nullable=False
        ),
    )


def downgrade() -> None:
    op.drop_column("contacts", "tags")
    op.drop_column("contacts", "owner")
    op.drop_column("contacts", "status")
    op.drop_column("companies", "tags")
    op.drop_column("companies", "owner")
    op.drop_column("companies", "status")
    op.drop_column("companies", "headquarters")
    op.drop_column("companies", "phone")
    op.drop_column("companies", "size")
    op.drop_index(op.f("ix_record_notes_workspace_id"), table_name="record_notes")
    op.drop_index("ix_record_notes_entity", table_name="record_notes")
    op.drop_index(op.f("ix_record_notes_created_by"), table_name="record_notes")
    op.drop_table("record_notes")
