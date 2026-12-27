"""Agreements: a Word document an Admin or Owner uploads, the people who must
sign it, and their signatures. The document is never changed after upload."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Integer,
    LargeBinary,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity

KINDS = ("drawn", "typed")


class Agreement(WorkspaceEntity):
    __tablename__ = "agreements"

    title: Mapped[str] = mapped_column(String(200), nullable=False)
    file_name: Mapped[str] = mapped_column(String(200), nullable=False)
    size: Mapped[int] = mapped_column(Integer, nullable=False)
    #: Of the document exactly as uploaded: what every signature is a signature of.
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    wrapped_key: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    #: Signing is open until then, and never after.
    closes_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    #: Who was asked, in words ("Everyone", a team's name, "3 people").
    audience: Mapped[str] = mapped_column(String(120), nullable=False, server_default="")


class AgreementBlob(WorkspaceEntity):
    """The document itself, encrypted. Apart from the row above so lists stay light."""

    __tablename__ = "agreement_blobs"

    agreement_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("agreements.id", ondelete="CASCADE"), nullable=False, unique=True
    )
    ciphertext: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)


class AgreementSigner(WorkspaceEntity):
    """One person asked to sign. `signed_at` empty: not yet. A signature is made
    once and never changed."""

    __tablename__ = "agreement_signers"
    __table_args__ = (
        UniqueConstraint("agreement_id", "user_id", name="uq_agreement_signers_agreement_id_user_id"),
        CheckConstraint("kind IS NULL OR kind IN ('drawn', 'typed')", name="kind"),
    )

    agreement_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("agreements.id", ondelete="CASCADE"), nullable=False, index=True
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    #: Their name as it was when they were asked, kept with the record.
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    #: Their name as the document writes it. Empty: the document doesn't name
    #: them, so they can't sign. `mention_by`: how it was found (exact, nova),
    #: or "none" once Nova has looked too and found nothing.
    mention: Mapped[str | None] = mapped_column(String(200), nullable=True)
    mention_by: Mapped[str | None] = mapped_column(String(8), nullable=True)
    signed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    kind: Mapped[str | None] = mapped_column(String(8), nullable=True)
    typed_name: Mapped[str | None] = mapped_column(String(80), nullable=True)
    image: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)  # a PNG, when drawn
    ip: Mapped[str | None] = mapped_column(String(64), nullable=True)
    user_agent: Mapped[str | None] = mapped_column(String(300), nullable=True)


__all__ = ["KINDS", "Agreement", "AgreementBlob", "AgreementSigner"]
