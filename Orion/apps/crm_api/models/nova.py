"""Nova's conversations and monthly use. See services/nova.py."""

from __future__ import annotations

import uuid
from datetime import date
from typing import Any

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Date,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class NovaChat(WorkspaceEntity):
    """One person's conversation. Nobody else can open it, whatever their level."""

    __tablename__ = "nova_chats"

    user_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(120), nullable=False)


class NovaMessage(WorkspaceEntity):
    __tablename__ = "nova_messages"
    __table_args__ = (CheckConstraint("role IN ('user', 'nova')", name="role"),)

    chat_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("nova_chats.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    role: Mapped[str] = mapped_column(String(8), nullable=False)
    text: Mapped[str] = mapped_column(Text, nullable=False)
    # Nova's answers: {sources: [{label, href}], drafts: [task drafts]}
    meta: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default="{}")


class NovaUsage(WorkspaceEntity):
    """Questions asked by a workspace in a calendar month. Kept apart from the
    messages, so deleting a conversation doesn't give questions back."""

    __tablename__ = "nova_usage"
    __table_args__ = (
        UniqueConstraint("workspace_id", "month", name="uq_nova_usage_workspace_id_month"),
    )

    month: Mapped[date] = mapped_column(Date, nullable=False)
    questions: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    tokens_in: Mapped[int] = mapped_column(BigInteger, nullable=False, server_default="0")
    tokens_out: Mapped[int] = mapped_column(BigInteger, nullable=False, server_default="0")


class NovaModelUsage(WorkspaceEntity):
    """Calls and tokens per kind of work and model. Counts only: no questions, no names."""

    __tablename__ = "nova_model_usage"
    __table_args__ = (
        UniqueConstraint("workspace_id", "month", "job", "model", name="uq_nova_model_usage_job"),
    )

    month: Mapped[date] = mapped_column(Date, nullable=False)
    job: Mapped[str] = mapped_column(String(16), nullable=False)
    model: Mapped[str] = mapped_column(String(60), nullable=False)
    calls: Mapped[int] = mapped_column(BigInteger, nullable=False, server_default="0")
    failed: Mapped[int] = mapped_column(BigInteger, nullable=False, server_default="0")
    tokens_in: Mapped[int] = mapped_column(BigInteger, nullable=False, server_default="0")
    tokens_out: Mapped[int] = mapped_column(BigInteger, nullable=False, server_default="0")
    tokens_cached: Mapped[int] = mapped_column(BigInteger, nullable=False, server_default="0")
    ms: Mapped[int] = mapped_column(BigInteger, nullable=False, server_default="0")


__all__ = ["NovaChat", "NovaMessage", "NovaModelUsage", "NovaUsage"]
