"""What a work session keeps beside its tasks: documents, links and queries.

Documents are encrypted at rest with the same envelope encryption as Company
documents; a link is just a name and a URL. A query is a question raised in
the session, answered in replies and marked resolved when settled.

Everyone who can see the session can read and add to all of it.
"""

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
    Text,
)
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import Base, WorkspaceEntity


class SessionFile(WorkspaceEntity):
    """An uploaded document (kind "file") or a saved link (kind "link")."""

    __tablename__ = "session_files"
    __table_args__ = (
        CheckConstraint("kind IN ('file', 'link')", name="kind"),
        CheckConstraint(
            "(kind = 'file' AND wrapped_key IS NOT NULL AND size IS NOT NULL)"
            " OR (kind = 'link' AND url IS NOT NULL)",
            name="shape",
        ),
    )

    session_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("work_sessions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    kind: Mapped[str] = mapped_column(String(8), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    size: Mapped[int | None] = mapped_column(Integer, nullable=True)
    sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    url: Mapped[str | None] = mapped_column(Text, nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    wrapped_key: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)


class SessionFileBlob(Base):
    """A document's ciphertext, kept apart so listing never loads it."""

    __tablename__ = "session_file_blobs"

    file_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("session_files.id", ondelete="CASCADE"),
        primary_key=True,
    )
    ciphertext: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)


class SessionQuery(WorkspaceEntity):
    """A question raised in a session: open until someone marks it resolved."""

    __tablename__ = "session_queries"
    __table_args__ = (CheckConstraint("status IN ('open', 'resolved')", name="status"),)

    session_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("work_sessions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    body: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(10), nullable=False, server_default="open")
    resolved_by: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class SessionQueryReply(WorkspaceEntity):
    __tablename__ = "session_query_replies"

    query_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("session_queries.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    body: Mapped[str] = mapped_column(Text, nullable=False)


__all__ = ["SessionFile", "SessionFileBlob", "SessionQuery", "SessionQueryReply"]
