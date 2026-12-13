"""Task repository."""

from __future__ import annotations

from apps.crm_api.models.task import Task
from shared.db.repository import WorkspaceScopedRepository


class TaskRepository(WorkspaceScopedRepository[Task]):
    model = Task


__all__ = ["TaskRepository"]
