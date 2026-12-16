"""Company documents (Company page): per-document access, Normal or Vault.

Every file is encrypted at rest with the Vault's envelope encryption. A
"vault" document also needs the 15-minute Vault unlock to be opened.

Who sees a document: the Owner always; then either every Admin
(visibility "admins") or only the people listed in `allowed` (visibility
"people"), plus whoever uploaded it.
"""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import ForeignKey, Integer, LargeBinary, String, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import Base, WorkspaceEntity


class CompanyDocument(WorkspaceEntity):
    __tablename__ = "company_documents"

    name: Mapped[str] = mapped_column(String(255), nullable=False)
    size: Mapped[int] = mapped_column(Integer, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    storage: Mapped[str] = mapped_column(String(10), nullable=False, server_default="normal")
    visibility: Mapped[str] = mapped_column(String(10), nullable=False, server_default="admins")
    allowed: Mapped[list[Any]] = mapped_column(JSONB, nullable=False, server_default="[]")
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    wrapped_key: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)


class CompanyDocumentBlob(Base):
    __tablename__ = "company_document_blobs"

    document_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("company_documents.id", ondelete="CASCADE"),
        primary_key=True,
    )
    ciphertext: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)


__all__ = ["CompanyDocument", "CompanyDocumentBlob"]
