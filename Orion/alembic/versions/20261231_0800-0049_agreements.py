"""Agreements: an uploaded Word document, who must sign it, and their signatures.

Revision ID: 0049_agreements
Revises: 0048_automation_notices
Create Date: 2026-12-31
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0049_agreements"
down_revision: str | None = "0048_automation_notices"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

UUID = postgresql.UUID(as_uuid=True)
TS = sa.DateTime(timezone=True)


def _base() -> list[sa.Column]:
    return [
        sa.Column("id", UUID, primary_key=True, server_default=sa.text("gen_random_uuid()")),
        sa.Column(
            "workspace_id", UUID, sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
            nullable=False, index=True,
        ),
        sa.Column(
            "created_by", UUID, sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
        ),
        sa.Column("created_at", TS, nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", TS, nullable=False, server_default=sa.text("now()")),
    ]  # fmt: skip


def upgrade() -> None:
    op.create_table(
        "agreements",
        *_base(),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("file_name", sa.String(200), nullable=False),
        sa.Column("size", sa.Integer, nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("wrapped_key", sa.LargeBinary, nullable=False),
        sa.Column("closes_at", TS, nullable=False, index=True),
        sa.Column("audience", sa.String(120), nullable=False, server_default=""),
    )
    op.create_table(
        "agreement_blobs",
        *_base(),
        sa.Column(
            "agreement_id", UUID, sa.ForeignKey("agreements.id", ondelete="CASCADE"), nullable=False, unique=True
        ),
        sa.Column("ciphertext", sa.LargeBinary, nullable=False),
    )
    op.create_table(
        "agreement_signers",
        *_base(),
        sa.Column(
            "agreement_id", UUID, sa.ForeignKey("agreements.id", ondelete="CASCADE"), nullable=False, index=True
        ),
        sa.Column("user_id", UUID, sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("mention", sa.String(200), nullable=True),
        sa.Column("mention_by", sa.String(8), nullable=True),
        sa.Column("signed_at", TS, nullable=True),
        sa.Column("kind", sa.String(8), nullable=True),
        sa.Column("typed_name", sa.String(80), nullable=True),
        sa.Column("image", sa.LargeBinary, nullable=True),
        sa.Column("ip", sa.String(64), nullable=True),
        sa.Column("user_agent", sa.String(300), nullable=True),
        sa.UniqueConstraint("agreement_id", "user_id", name="uq_agreement_signers_agreement_id_user_id"),
        sa.CheckConstraint("kind IS NULL OR kind IN ('drawn', 'typed')", name="kind"),
    )


def downgrade() -> None:
    op.drop_table("agreement_signers")
    op.drop_table("agreement_blobs")
    op.drop_table("agreements")
