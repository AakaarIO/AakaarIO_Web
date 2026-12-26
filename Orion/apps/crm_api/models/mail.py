"""The company inbox: a connected mailbox, the mail ORION has read from it, and
replies that wait for a person before they are sent."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity

TAGS = ("inbox", "spam", "dummy")
TAGGED_BY = ("rule", "nova", "automation", "person")
REPLY_STATES = ("draft", "sent", "discarded")


class Mailbox(WorkspaceEntity):
    """One mailbox ORION reads and replies from. `owner_id` empty: the company's
    shared inbox (one per workspace). Its password is kept only as vault ciphertext."""

    __tablename__ = "mailboxes"
    __table_args__ = (
        Index(
            "uq_mailboxes_company", "workspace_id", unique=True,
            postgresql_where="owner_id IS NULL",
        ),
    )  # fmt: skip

    owner_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True
    )
    address: Mapped[str] = mapped_column(String(320), nullable=False)
    display_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    imap_host: Mapped[str] = mapped_column(String(255), nullable=False)
    imap_port: Mapped[int] = mapped_column(Integer, nullable=False, server_default="993")
    smtp_host: Mapped[str] = mapped_column(String(255), nullable=False)
    smtp_port: Mapped[int] = mapped_column(Integer, nullable=False, server_default="465")
    username: Mapped[str] = mapped_column(String(320), nullable=False)
    encrypted_password: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="connected")
    # Where reading has got to, in the server's own numbering.
    last_uid: Mapped[int] = mapped_column(BigInteger, nullable=False, server_default="0")
    uid_validity: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    last_check_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)


class MailMessage(WorkspaceEntity):
    """One email read from a mailbox. The mailbox itself is never changed: `tag`
    is ORION's own note about it (inbox, spam, or a dummy/test message)."""

    __tablename__ = "mail_messages"
    __table_args__ = (
        UniqueConstraint("mailbox_id", "uid", name="uq_mail_messages_mailbox_uid"),
        CheckConstraint(f"tag IN {TAGS}", name="tag"),
        CheckConstraint(f"tagged_by IN {TAGGED_BY}", name="tagged_by"),
        Index("ix_mail_messages_list", "workspace_id", "tag", "received_at"),
    )

    mailbox_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("mailboxes.id", ondelete="CASCADE"), nullable=False, index=True
    )
    uid: Mapped[int] = mapped_column(BigInteger, nullable=False)
    message_id: Mapped[str | None] = mapped_column(String(400), nullable=True)
    references: Mapped[str | None] = mapped_column("refs", Text, nullable=True)
    from_email: Mapped[str] = mapped_column(String(320), nullable=False, index=True)
    from_name: Mapped[str | None] = mapped_column(String(200), nullable=True)
    to: Mapped[str | None] = mapped_column("to_addresses", Text, nullable=True)
    subject: Mapped[str] = mapped_column(String(300), nullable=False, server_default="")
    body: Mapped[str] = mapped_column(Text, nullable=False, server_default="")
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    tag: Mapped[str] = mapped_column(String(16), nullable=False, server_default="inbox")
    tag_reason: Mapped[str | None] = mapped_column(String(300), nullable=True)
    tagged_by: Mapped[str] = mapped_column(String(16), nullable=False, server_default="rule")


class MailReply(WorkspaceEntity):
    """A reply to one email. It is a draft until a person sends it."""

    __tablename__ = "mail_replies"
    __table_args__ = (
        CheckConstraint(f"status IN {REPLY_STATES}", name="status"),
        Index("ix_mail_replies_waiting", "workspace_id", "status", "created_at"),
    )

    message_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("mail_messages.id", ondelete="CASCADE"), nullable=False, index=True
    )
    subject: Mapped[str] = mapped_column(String(300), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="draft")
    # "nova": written by Nova; "automation": a fixed text from an automation; "person".
    written_by: Mapped[str] = mapped_column(String(16), nullable=False, server_default="person")
    automation_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    sent_by: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    sent_message_id: Mapped[str | None] = mapped_column(String(400), nullable=True)
    error: Mapped[str | None] = mapped_column(Text, nullable=True)


__all__ = ["REPLY_STATES", "TAGGED_BY", "TAGS", "MailMessage", "MailReply", "Mailbox"]
