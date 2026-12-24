"""Automation workflows, what triggers them, and what each run did.

The workflow builder (apps/web) edits one JSON document per workspace
(`AutomationStore`); `version` gives optimistic concurrency: a write must name
the version it read. Running them happens here, in services/automation.py.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    Index,
    Integer,
    SmallInteger,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class AutomationStore(WorkspaceEntity):
    __tablename__ = "automation_stores"
    __table_args__ = (UniqueConstraint("workspace_id", name="uq_automation_stores_workspace_id"),)

    document: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default="{}")
    version: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    #: Trigger types of the active automations (kept by the store's writer).
    listening: Mapped[list[str]] = mapped_column(JSONB, nullable=False, server_default="[]")


class AutomationEvent(WorkspaceEntity):
    """A record changed in a way some active automation is waiting for. Written in
    the same transaction as the change; deleted once it has become runs."""

    __tablename__ = "automation_events"

    kind: Mapped[str] = mapped_column(String(40), nullable=False)
    record_type: Mapped[str] = mapped_column(String(16), nullable=False)
    record_id: Mapped[uuid.UUID] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    # How many automations led here, and the last of them: stops loops.
    depth: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="0")
    caused_by: Mapped[str | None] = mapped_column(String(64), nullable=True)


class AutomationRun(WorkspaceEntity):
    __tablename__ = "automation_runs"
    __table_args__ = (
        CheckConstraint("mode IN ('test', 'live')", name="mode"),
        CheckConstraint(
            "status IN ('queued', 'running', 'waiting', 'success', 'failed', 'cancelled')",
            name="status",
        ),
        UniqueConstraint("workspace_id", "automation_id", "slot", name="uq_automation_runs_slot"),
        Index("ix_automation_runs_automation", "workspace_id", "automation_id", "created_at"),
        Index(
            "ix_automation_runs_open",
            "status",
            "resume_at",
            postgresql_where=text("status IN ('queued', 'running', 'waiting')"),
        ),
    )

    automation_id: Mapped[str] = mapped_column(String(64), nullable=False)
    mode: Mapped[str] = mapped_column(String(8), nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    record_type: Mapped[str | None] = mapped_column(String(16), nullable=True)
    record_id: Mapped[uuid.UUID | None] = mapped_column(PGUUID(as_uuid=True), nullable=True)
    record_name: Mapped[str] = mapped_column(String(300), nullable=False, server_default="")
    # Values steps can use: {"lead.email": …, "nova.text": …}
    data: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default="{}")
    # The workflow as it was when the run started: later edits don't change it.
    graph: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    steps: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, nullable=False, server_default="[]")
    next_node: Mapped[str | None] = mapped_column(String(64), nullable=True)
    resume_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    lease_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    attempts: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="0")
    depth: Mapped[int] = mapped_column(SmallInteger, nullable=False, server_default="0")
    slot: Mapped[str | None] = mapped_column(String(40), nullable=True)
    error: Mapped[str | None] = mapped_column(String(500), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class AutomationCard(WorkspaceEntity):
    """What a "Post to dashboard" step put on the dashboard.

    `audience` is the lowest access level that sees it (5 Owner … 1 Employee).
    The dashboard shows the newest card of each automation; older ones are
    pruned as new ones arrive.
    """

    __tablename__ = "automation_cards"
    __table_args__ = (
        CheckConstraint("audience BETWEEN 1 AND 5", name="audience"),
        Index("ix_automation_cards_latest", "workspace_id", "automation_id", "created_at"),
    )

    automation_id: Mapped[str] = mapped_column(String(64), nullable=False)
    automation_name: Mapped[str] = mapped_column(String(120), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    audience: Mapped[int] = mapped_column(SmallInteger, nullable=False)
    run_id: Mapped[uuid.UUID | None] = mapped_column(PGUUID(as_uuid=True), nullable=True)


__all__ = ["AutomationCard", "AutomationEvent", "AutomationRun", "AutomationStore"]
