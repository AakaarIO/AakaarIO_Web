"""Automation workflows, stored per workspace.

The workflow builder (apps/web) keeps its engine in the Next.js server; this
table is its storage, so the web tier is stateless and horizontally
scalable, and every read/write is authenticated and tenant-scoped. `version`
gives optimistic concurrency: a write must name the version it read.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import Integer, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class AutomationStore(WorkspaceEntity):
    __tablename__ = "automation_stores"
    __table_args__ = (UniqueConstraint("workspace_id", name="uq_automation_stores_workspace_id"),)

    document: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default="{}")
    version: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")


__all__ = ["AutomationStore"]
