"""Workspace-scoped settings resolution.

Two layers, resolved in order:

    1. a row in `workspace_settings` for this tenant
    2. the default declared in `REGISTRY`

Only registered keys can be read or written. An unregistered key is a typo or
a stale deploy, and silently returning `None` for it would turn that into a
subtle behavioural bug rather than a loud one.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from shared.audit.service import AuditService
from shared.db.models.workspace_setting import WorkspaceSetting
from shared.db.repository import WorkspaceScopedRepository


class UnknownSettingError(KeyError):
    """Raised for a key that is not in the registry."""


@dataclass(frozen=True, slots=True)
class SettingSpec:
    key: str
    default: Any
    description: str


#: Tenant-varyable settings. Later phases append their own.
REGISTRY: dict[str, SettingSpec] = {
    spec.key: spec
    for spec in (
        SettingSpec("audit.retention_days", 365, "How long audit rows are kept"),
        SettingSpec("runs.max_retries", 3, "Automatic retry attempts before a run stays FAILED"),
        SettingSpec(
            "notifications.default_channel",
            "in_app",
            "Channel used when a notification does not specify one",
        ),
    )
}


class WorkspaceSettingRepository(WorkspaceScopedRepository[WorkspaceSetting]):
    model = WorkspaceSetting

    async def get_by_key(self, key: str) -> WorkspaceSetting | None:
        result = await self._session.execute(
            self.scoped_select().where(WorkspaceSetting.key == key)
        )
        return result.scalars().first()

    async def all_as_dict(self) -> dict[str, Any]:
        rows = await self.list(limit=1000)
        return {row.key: row.value for row in rows}


class WorkspaceConfigService:
    """Reads and writes tenant configuration."""

    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID) -> None:
        self._repo = WorkspaceSettingRepository(session, workspace_id)
        self._audit = AuditService(session, workspace_id)

    @staticmethod
    def _spec(key: str) -> SettingSpec:
        try:
            return REGISTRY[key]
        except KeyError as exc:
            raise UnknownSettingError(f"unknown workspace setting: {key}") from exc

    async def get(self, key: str) -> Any:
        """Resolve one key: workspace override, else the registered default."""
        spec = self._spec(key)
        row = await self._repo.get_by_key(key)
        return spec.default if row is None else row.value

    async def resolve_all(self) -> dict[str, Any]:
        """Every registered key with its effective value for this workspace."""
        overrides = await self._repo.all_as_dict()
        return {key: overrides.get(key, spec.default) for key, spec in REGISTRY.items()}

    async def set(
        self,
        key: str,
        value: Any,
        *,
        actor_id: uuid.UUID | None = None,
    ) -> WorkspaceSetting:
        """Upsert one override. Audited, like every state-changing call."""
        self._spec(key)  # reject unknown keys before writing
        existing = await self._repo.get_by_key(key)
        before = None if existing is None else {"key": key, "value": existing.value}

        if existing is None:
            row = await self._repo.create(key=key, value=value, created_by=actor_id)
        else:
            updated = await self._repo.update(existing.id, value=value)
            assert updated is not None  # just fetched within this workspace
            row = updated

        await self._audit.record(
            action="workspace_setting.updated",
            entity_type="workspace_setting",
            entity_id=row.id,
            actor_id=actor_id,
            before=before,
            after={"key": key, "value": value},
        )
        return row


__all__ = [
    "REGISTRY",
    "SettingSpec",
    "UnknownSettingError",
    "WorkspaceConfigService",
    "WorkspaceSettingRepository",
]
