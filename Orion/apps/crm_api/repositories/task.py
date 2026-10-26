"""Task repository."""

from __future__ import annotations

import uuid
from collections.abc import Sequence

from sqlalchemy import Select, func, select

from apps.crm_api.models.task import Task, TaskStatus
from shared.db.repository import WorkspaceScopedRepository


class TaskRepository(WorkspaceScopedRepository[Task]):
    model = Task

    def _filtered(
        self, *, status: TaskStatus | None, assigned_to: uuid.UUID | None
    ) -> Select[tuple[Task]]:
        query = self.scoped_select()
        if status is not None:
            query = query.where(Task.status == status)
        if assigned_to is not None:
            query = query.where(Task.assigned_to == assigned_to)
        return query

    async def list_filtered(
        self,
        *,
        status: TaskStatus | None,
        assigned_to: uuid.UUID | None,
        limit: int,
        offset: int,
    ) -> Sequence[Task]:
        query = self._filtered(status=status, assigned_to=assigned_to)
        result = await self._session.execute(
            query.order_by(Task.created_at.desc()).limit(limit).offset(offset)
        )
        return result.scalars().all()

    async def count_filtered(
        self, *, status: TaskStatus | None, assigned_to: uuid.UUID | None
    ) -> int:
        base = select(func.count()).select_from(Task).where(Task.workspace_id == self.workspace_id)
        if status is not None:
            base = base.where(Task.status == status)
        if assigned_to is not None:
            base = base.where(Task.assigned_to == assigned_to)
        result = await self._session.execute(base)
        return int(result.scalar_one())


__all__ = ["TaskRepository"]
