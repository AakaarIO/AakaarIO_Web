"""Company documents with per-document access, stored Normal or in the Vault.

Revision ID: 0029_company_documents
Revises: 0028_company_expenses
Create Date: 2026-12-22
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0029_company_documents"
down_revision: str | None = "0028_company_expenses"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
TS = sa.DateTime(timezone=True)


def upgrade() -> None:
    op.create_table(
        "company_documents",
        sa.Column("id", UUID, server_default=sa.text("gen_random_uuid()"), nullable=False),
        sa.Column("workspace_id", UUID, nullable=False),
        sa.Column("created_by", UUID, nullable=True),
        sa.Column("created_at", TS, server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", TS, server_default=sa.text("now()"), nullable=False),
        sa.Column("name", sa.String(255), nullable=False),
        sa.Column("size", sa.Integer(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("storage", sa.String(10), server_default="normal", nullable=False),
        sa.Column("visibility", sa.String(10), server_default="admins", nullable=False),
        sa.Column("allowed", postgresql.JSONB(), server_default="[]", nullable=False),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("wrapped_key", sa.LargeBinary(), nullable=False),
        sa.PrimaryKeyConstraint("id", name="pk_company_documents"),
        sa.ForeignKeyConstraint(
            ["workspace_id"],
            ["workspaces.id"],
            name="fk_company_documents_workspace_id_workspaces",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
            name="fk_company_documents_created_by_users",
            ondelete="SET NULL",
        ),
    )
    op.create_index("ix_company_documents_workspace_id", "company_documents", ["workspace_id"])
    op.create_index("ix_company_documents_created_by", "company_documents", ["created_by"])
    op.create_table(
        "company_document_blobs",
        sa.Column("document_id", UUID, nullable=False),
        sa.Column("ciphertext", sa.LargeBinary(), nullable=False),
        sa.PrimaryKeyConstraint("document_id", name="pk_company_document_blobs"),
        sa.ForeignKeyConstraint(
            ["document_id"],
            ["company_documents.id"],
            name="fk_company_document_blobs_document_id_company_documents",
            ondelete="CASCADE",
        ),
    )


def downgrade() -> None:
    op.drop_table("company_document_blobs")
    op.drop_index("ix_company_documents_created_by", table_name="company_documents")
    op.drop_index("ix_company_documents_workspace_id", table_name="company_documents")
    op.drop_table("company_documents")
