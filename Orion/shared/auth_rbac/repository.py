"""Repositories for users, roles and the permission catalog.

No business logic here (global_rule 1) — just the queries the auth service
needs.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence

from sqlalchemy import select

from shared.db.models.rbac import Permission, Role, RolePermission, UserRole
from shared.db.models.user import User
from shared.db.repository import BaseRepository, WorkspaceScopedRepository


class UserRepository(WorkspaceScopedRepository[User]):
    model = User

    async def get_by_email(self, email: str) -> User | None:
        result = await self._session.execute(
            self.scoped_select().where(User.email == email.lower())
        )
        return result.scalars().first()


class RoleRepository(WorkspaceScopedRepository[Role]):
    model = Role

    async def get_by_name(self, name: str) -> Role | None:
        result = await self._session.execute(self.scoped_select().where(Role.name == name))
        return result.scalars().first()

    async def assign_to_user(self, *, user_id: uuid.UUID, role_id: uuid.UUID) -> None:
        self._session.add(UserRole(user_id=user_id, role_id=role_id))
        await self._session.flush()

    async def grant_permission(self, *, role_id: uuid.UUID, permission_id: uuid.UUID) -> None:
        self._session.add(RolePermission(role_id=role_id, permission_id=permission_id))
        await self._session.flush()

    async def permission_codes_for_user(self, user_id: uuid.UUID) -> frozenset[str]:
        """Every `resource:action` the user holds, via their roles.

        Joined through `roles` with this repository's workspace filter applied,
        so a role granted in another tenant cannot leak permissions here.
        """
        result = await self._session.execute(
            select(Permission.resource, Permission.action)
            .join(RolePermission, RolePermission.permission_id == Permission.id)
            .join(Role, Role.id == RolePermission.role_id)
            .join(UserRole, UserRole.role_id == Role.id)
            .where(
                UserRole.user_id == user_id,
                Role.workspace_id == self._workspace_id,
            )
        )
        return frozenset(f"{resource}:{action}" for resource, action in result.all())


class PermissionRepository(BaseRepository[Permission]):
    """The permission catalog is global — see the note in `models/rbac.py`."""

    model = Permission

    async def get_by_code(self, *, resource: str, action: str) -> Permission | None:
        result = await self._session.execute(
            select(Permission).where(
                Permission.resource == resource,
                Permission.action == action,
            )
        )
        return result.scalars().first()

    async def list_all(self) -> Sequence[Permission]:
        result = await self._session.execute(select(Permission).order_by(Permission.resource))
        return result.scalars().all()

    async def ensure(
        self, *, resource: str, action: str, description: str | None = None
    ) -> Permission:
        """Idempotently register a permission in the catalog."""
        existing = await self.get_by_code(resource=resource, action=action)
        if existing is not None:
            return existing
        permission = Permission(resource=resource, action=action, description=description)
        self._session.add(permission)
        await self._session.flush()
        await self._session.refresh(permission)
        return permission


__all__ = ["PermissionRepository", "RoleRepository", "UserRepository"]
