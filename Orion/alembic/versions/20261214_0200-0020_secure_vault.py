"""Secure Vault: encrypted documents in folders, with per-folder access.

File contents are ciphertext and sit in their own table, so listing a folder
never touches them. They live in the database on purpose: they are covered by
its backups and its transactions.

Revision ID: 0020_secure_vault
Revises: 0019_work_tracking
Create Date: 2026-12-14
"""

from __future__ import annotations

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0020_secure_vault"
down_revision: str | None = "0019_work_tracking"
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


def _fk(table: str, column: str, target: str, ondelete: str = "CASCADE") -> sa.ForeignKeyConstraint:
    return sa.ForeignKeyConstraint(
        [column], [f"{target}.id"], name=f"fk_{table}_{column}_{target}", ondelete=ondelete
    )


def upgrade() -> None:
    _entity(
        "vault_folders",
        sa.Column("name", sa.String(80), nullable=False),
        sa.Column("owner_only", sa.Boolean(), server_default="false", nullable=False),
        constraints=(
            sa.UniqueConstraint("workspace_id", "name", name="uq_vault_folders_workspace_id_name"),
        ),
    )
    _entity(
        "vault_grants",
        sa.Column("folder_id", UUID, nullable=False),
        sa.Column("user_id", UUID, nullable=False),
        sa.Column("can_upload", sa.Boolean(), server_default="false", nullable=False),
        constraints=(
            _fk("vault_grants", "folder_id", "vault_folders"),
            _fk("vault_grants", "user_id", "users"),
            sa.UniqueConstraint("folder_id", "user_id", name="uq_vault_grants_folder_id_user_id"),
        ),
    )
    op.create_index("ix_vault_grants_user_id", "vault_grants", ["user_id"])
    _entity(
        "vault_files",
        sa.Column("folder_id", UUID, nullable=False),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("size", sa.Integer(), nullable=False),
        sa.Column("sha256", sa.String(64), nullable=False),
        sa.Column("wrapped_key", sa.LargeBinary(), nullable=False),
        sa.Column("deleted_at", TS, nullable=True),
        sa.Column("deleted_by", UUID, nullable=True),
        constraints=(
            # A folder can't go while it still holds files, deleted ones included.
            _fk("vault_files", "folder_id", "vault_folders", "RESTRICT"),
            _fk("vault_files", "deleted_by", "users", "SET NULL"),
        ),
    )
    op.create_index("ix_vault_files_folder_id", "vault_files", ["folder_id"])
    op.create_table(
        "vault_blobs",
        sa.Column("file_id", UUID, nullable=False),
        sa.Column("ciphertext", sa.LargeBinary(), nullable=False),
        sa.PrimaryKeyConstraint("file_id", name="pk_vault_blobs"),
        _fk("vault_blobs", "file_id", "vault_files"),
    )


def downgrade() -> None:
    for table in ("vault_blobs", "vault_files", "vault_grants", "vault_folders"):
        op.drop_table(table)
