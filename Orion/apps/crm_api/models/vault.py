"""Secure Vault models. See services/vault.py for who may reach what."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    LargeBinary,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import Base, WorkspaceEntity


class VaultFolder(WorkspaceEntity):
    __tablename__ = "vault_folders"
    __table_args__ = (
        UniqueConstraint("workspace_id", "name", name="uq_vault_folders_workspace_id_name"),
    )

    name: Mapped[str] = mapped_column(String(80), nullable=False)
    # Admins can't see these, nor that they exist.
    owner_only: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")


class VaultGrant(WorkspaceEntity):
    """A Manager's access to one folder."""

    __tablename__ = "vault_grants"
    __table_args__ = (
        UniqueConstraint("folder_id", "user_id", name="uq_vault_grants_folder_id_user_id"),
    )

    folder_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("vault_folders.id", ondelete="CASCADE"), nullable=False
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    can_upload: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")


class VaultFile(WorkspaceEntity):
    __tablename__ = "vault_files"

    folder_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("vault_folders.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    size: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    # This file's own key, encrypted with the master key (shared/security/vault.py).
    wrapped_key: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deleted_by: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )


class VaultBlob(Base):
    """The encrypted bytes, apart from the row every listing reads. Reached only
    through its file, which carries the workspace."""

    __tablename__ = "vault_blobs"

    file_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("vault_files.id", ondelete="CASCADE"), primary_key=True
    )
    ciphertext: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)


__all__ = ["VaultBlob", "VaultFile", "VaultFolder", "VaultGrant"]
