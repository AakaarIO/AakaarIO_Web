"""ORION AEGIS: departments, explicit access policies and AI agent identities.

See docs/brain/orion-aegis.md. Levels and reporting lines live on `users`
(shared/auth_rbac/levels.py); this adds what the hierarchy alone can't say:

* ``departments`` and ``department_managers`` — a Manager's scope. Teams may
  belong to a department (``teams.department_id``).
* ``access_policies`` — an explicit deny, or a time-limited grant (Just-in-Time
  access), for one person or one agent and one permission. Deny always wins.
* ``agent_identities`` — every Nova agent or automation acting on its own
  identity, with its own permission list. It never inherits its owner's full
  access: what it may do is its own list *and* what its owner can do right now.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class Department(WorkspaceEntity):
    __tablename__ = "departments"
    __table_args__ = (
        UniqueConstraint("workspace_id", "name", name="uq_departments_workspace_id_name"),
    )

    name: Mapped[str] = mapped_column(String(80), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)


class DepartmentManager(WorkspaceEntity):
    __tablename__ = "department_managers"
    __table_args__ = (
        UniqueConstraint(
            "department_id", "user_id", name="uq_department_managers_department_id_user_id"
        ),
    )

    department_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("departments.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )


class AgentIdentity(WorkspaceEntity):
    __tablename__ = "agent_identities"
    __table_args__ = (
        UniqueConstraint("workspace_id", "name", name="uq_agent_identities_workspace_id_name"),
    )

    name: Mapped[str] = mapped_column(String(80), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    #: the person the agent acts for; its access never exceeds theirs
    owner_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    #: read / analyze / generate / recommend / execute / modify / delete / administer
    capabilities: Mapped[list[str]] = mapped_column(JSONB, nullable=False, server_default="[]")
    #: `resource:action` codes
    permissions: Mapped[list[str]] = mapped_column(JSONB, nullable=False, server_default="[]")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class AccessPolicy(WorkspaceEntity):
    __tablename__ = "access_policies"
    __table_args__ = (
        CheckConstraint("effect IN ('allow', 'deny')", name="effect"),
        CheckConstraint("(user_id IS NULL) <> (agent_id IS NULL)", name="one_subject"),
        # a grant must end; a deny may stand until revoked
        CheckConstraint("effect = 'deny' OR expires_at IS NOT NULL", name="grant_expires"),
    )

    effect: Mapped[str] = mapped_column(String(8), nullable=False)
    permission: Mapped[str] = mapped_column(String(160), nullable=False)
    user_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True
    )
    agent_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("agent_identities.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_by: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    extra: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default="{}")


__all__ = ["AccessPolicy", "AgentIdentity", "Department", "DepartmentManager"]
