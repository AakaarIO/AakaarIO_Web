"""Workspace members.

The password hash is write-only at the schema layer (never serialised into a
Read schema) and is never logged — see global_rule 6.
"""

from __future__ import annotations

import uuid

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    ForeignKey,
    Integer,
    SmallInteger,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class User(WorkspaceEntity):
    __tablename__ = "users"

    # Email is unique per workspace rather than globally: the same person may
    # legitimately belong to two tenants with one address.
    __table_args__ = (
        UniqueConstraint("workspace_id", "email", name="uq_users_workspace_id_email"),
        CheckConstraint("level BETWEEN 1 AND 5", name="level"),
    )

    email: Mapped[str] = mapped_column(String(320), nullable=False, index=True)
    full_name: Mapped[str] = mapped_column(String(200), nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    # Bumped to revoke every outstanding token for this user (password change,
    # sign-out-everywhere, detected refresh-token reuse).
    token_version: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    # Set for accounts that only ever sign in through AakaarIO SSO.
    external_ref: Mapped[str | None] = mapped_column(String(120), nullable=True, index=True)

    # 5 Owner, 4 Admin, 3 Manager, 2 Team Lead, 1 Employee (shared/auth_rbac/levels.py).
    level: Mapped[int] = mapped_column(SmallInteger, nullable=False, default=1, server_default="1")
    # Set when an admin gave them a starting password; ORION asks them to pick
    # their own before anything else.
    must_change_password: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    # Who they report to; always someone at a higher level, so there are no cycles.
    manager_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True
    )

    # IANA zone ("America/New_York") for days, times and emails; NULL = the workspace's.
    timezone: Mapped[str | None] = mapped_column(String(64), nullable=True)

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<User {self.email}>"


__all__ = ["User"]
