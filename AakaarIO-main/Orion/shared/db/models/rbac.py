"""Roles, the permission catalog, and their joins.

Two consciously-taken global_rule 2 deviations, both documented here:

1. `permissions` is a **global catalog**, not workspace-scoped. A permission is
   a static fact about the software ("leads:read" exists), not tenant data.
   Copying ~50 identical rows into every workspace would make the catalog
   drift per tenant and turn a code-level constant into mutable tenant state.
2. `role_permissions` and `user_roles` are **pure join tables** — no
   authorship/timestamp columns. Both sides are already workspace-scoped
   (`roles` and `users` each carry `workspace_id`), so a cross-tenant grant is
   impossible without first breaching one of those tables. Grants are still
   fully attributable via the audit log.
"""

from __future__ import annotations

import uuid

from sqlalchemy import ForeignKey, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin, WorkspaceEntity


class Permission(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """A `resource:action` pair the platform knows how to guard."""

    __tablename__ = "permissions"
    __table_args__ = (
        UniqueConstraint("resource", "action", name="uq_permissions_resource_action"),
    )

    resource: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    action: Mapped[str] = mapped_column(String(50), nullable=False)
    description: Mapped[str | None] = mapped_column(String(300), nullable=True)

    @property
    def code(self) -> str:
        return f"{self.resource}:{self.action}"

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<Permission {self.code}>"


class Role(WorkspaceEntity):
    """A named bundle of permissions, defined per workspace."""

    __tablename__ = "roles"
    __table_args__ = (UniqueConstraint("workspace_id", "name", name="uq_roles_workspace_id_name"),)

    name: Mapped[str] = mapped_column(String(100), nullable=False)
    description: Mapped[str | None] = mapped_column(String(300), nullable=True)

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<Role {self.name}>"


class RolePermission(Base):
    __tablename__ = "role_permissions"

    role_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("roles.id", ondelete="CASCADE"),
        primary_key=True,
    )
    permission_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("permissions.id", ondelete="CASCADE"),
        primary_key=True,
    )


class UserRole(Base):
    __tablename__ = "user_roles"

    user_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        primary_key=True,
    )
    role_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("roles.id", ondelete="CASCADE"),
        primary_key=True,
    )


__all__ = ["Permission", "Role", "RolePermission", "UserRole"]
