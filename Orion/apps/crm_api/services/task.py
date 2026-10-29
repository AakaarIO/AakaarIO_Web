"""Task service. `complete()` is the transition Phase 3's automation engine
hooks as the `task.completed` event."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.task import Task, TaskStatus
from apps.crm_api.repositories.task import TaskRepository
from apps.crm_api.models.deal import Deal
from apps.crm_api.models.lead import Lead
from shared.audit.service import AuditService
from shared.db.models.user import User
from shared.db.references import check_references

_REFS = {"assigned_to": User, "lead_id": Lead, "deal_id": Deal}


class TaskService:
    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID) -> None:
        self._session = session
        self._workspace_id = workspace_id
        self._repo = TaskRepository(session, workspace_id)
        self._audit = AuditService(session, workspace_id)

    async def get(self, task_id: uuid.UUID) -> Task | None:
        return await self._repo.get(task_id)

    async def list(
        self,
        *,
        status: TaskStatus | None,
        assigned_to: uuid.UUID | None,
        limit: int,
        offset: int,
    ) -> tuple[list[Task], int]:
        items = list(
            await self._repo.list_filtered(
                status=status, assigned_to=assigned_to, limit=limit, offset=offset
            )
        )
        total = await self._repo.count_filtered(status=status, assigned_to=assigned_to)
        return items, total

    async def create(self, *, actor_id: uuid.UUID | None, **fields: Any) -> Task:
        await check_references(self._session, self._workspace_id, fields, _REFS)
        task = await self._repo.create(created_by=actor_id, **fields)
        await self._audit.record(
            action="task.created",
            entity_type="task",
            entity_id=task.id,
            actor_id=actor_id,
            after={"title": task.title},
        )
        return task

    async def update(
        self, task_id: uuid.UUID, *, actor_id: uuid.UUID | None, **fields: Any
    ) -> Task | None:
        before = await self._repo.get(task_id)
        if before is None:
            return None
        updates = {key: value for key, value in fields.items() if value is not None}
        await check_references(self._session, self._workspace_id, updates, _REFS)
        updated = await self._repo.update(task_id, **updates)
        if updated is None:
            return None
        await self._audit.record(
            action="task.updated", entity_type="task", entity_id=task_id, actor_id=actor_id
        )
        return updated

    async def delete(self, task_id: uuid.UUID, *, actor_id: uuid.UUID | None) -> bool:
        deleted = await self._repo.delete(task_id)
        if deleted:
            await self._audit.record(
                action="task.deleted", entity_type="task", entity_id=task_id, actor_id=actor_id
            )
        return deleted

    async def complete(self, task_id: uuid.UUID, *, actor_id: uuid.UUID | None) -> Task | None:
        before = await self._repo.get(task_id)
        if before is None:
            return None
        updated = await self._repo.update(
            task_id, status=TaskStatus.COMPLETED, completed_at=datetime.now(UTC)
        )
        assert updated is not None  # just fetched within this workspace
        await self._audit.record(
            action="task.completed",
            entity_type="task",
            entity_id=task_id,
            actor_id=actor_id,
            before={"status": before.status.value},
            after={"status": TaskStatus.COMPLETED.value},
        )
        return updated


__all__ = ["TaskService"]
