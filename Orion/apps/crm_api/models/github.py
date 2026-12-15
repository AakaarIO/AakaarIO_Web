"""GitHub connection and issue links. See services/github_sync.py."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    SmallInteger,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class GithubConnection(WorkspaceEntity):
    """Which installation of ORION's GitHub App this workspace uses. No token is
    kept: the app signs for a one-hour one when it needs it."""

    __tablename__ = "github_connections"
    __table_args__ = (
        UniqueConstraint("workspace_id", name="uq_github_connections_workspace_id"),
        CheckConstraint("status IN ('connected', 'removed')", name="status"),
    )

    installation_id: Mapped[int] = mapped_column(BigInteger, nullable=False, index=True)
    account: Mapped[str] = mapped_column(String(100), nullable=False)
    account_type: Mapped[str] = mapped_column(String(20), nullable=False)
    # Repositories the person who connected can write to: [{id, name, private}]
    available: Mapped[list[dict[str, Any]]] = mapped_column(
        JSONB, nullable=False, server_default="[]"
    )
    # The ones people may report to, the usual one first: [{id, board, board_title}]
    chosen: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, nullable=False, server_default="[]")
    # Repository ids Nova may read. Empty until an Admin says so.
    readable: Mapped[list[int]] = mapped_column(JSONB, nullable=False, server_default="[]")
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="connected")


class GithubLink(WorkspaceEntity):
    """The GitHub issue behind a task, and whether ORION still has to tell
    GitHub something about it (`status` pending)."""

    __tablename__ = "github_links"
    __table_args__ = (
        UniqueConstraint("task_id", name="uq_github_links_task_id"),
        CheckConstraint("status IN ('pending', 'synced', 'failed')", name="status"),
        CheckConstraint(
            "board_state IN ('none', 'wanted', 'added', 'refused')", name="board_state"
        ),
        Index("ix_github_links_issue", "repo_id", "issue_number"),
        Index("ix_github_links_pending", "next_try", postgresql_where=text("status = 'pending'")),
    )

    task_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("tasks.id", ondelete="CASCADE"), nullable=False
    )
    repo_id: Mapped[int] = mapped_column(BigInteger, nullable=False)
    repo: Mapped[str] = mapped_column(String(200), nullable=False)
    board: Mapped[int | None] = mapped_column(Integer, nullable=True)
    board_state: Mapped[str] = mapped_column(String(16), nullable=False, server_default="none")
    issue_number: Mapped[int | None] = mapped_column(Integer, nullable=True)
    issue_id: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    issue_url: Mapped[str | None] = mapped_column(String(400), nullable=True)
    # What GitHub last said, or what ORION last told it: open or closed.
    issue_state: Mapped[str | None] = mapped_column(String(8), nullable=True)
    remote_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    status: Mapped[str] = mapped_column(String(16), nullable=False, server_default="pending")
    attempts: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="0")
    next_try: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=func.now()
    )
    error: Mapped[str | None] = mapped_column(String(300), nullable=True)
    # The title or details changed here. Otherwise they're left alone, so edits
    # people make on GitHub survive a task moving along.
    send_text: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    # Goes up with every change; tells a sender whether it sent the latest.
    revision: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    # Someone is talking to GitHub about this one until then.
    lease_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


__all__ = ["GithubConnection", "GithubLink"]
