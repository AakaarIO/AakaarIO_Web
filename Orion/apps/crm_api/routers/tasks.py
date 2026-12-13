"""Task routes."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.task import TaskStatus
from apps.crm_api.schemas.common import PageResponse
from apps.crm_api.schemas.task import TaskCreate, TaskRead, TaskUpdate
from apps.crm_api.services.task import TaskService
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/tasks", tags=["tasks"])


@router.post("", response_model=TaskRead, status_code=status.HTTP_201_CREATED)
async def create_task(
    payload: TaskCreate,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("tasks", "write"))],
) -> TaskRead:
    task = await TaskService(session, principal.workspace_id).create(
        actor_id=principal.user_id, **payload.model_dump()
    )
    return TaskRead.model_validate(task)


@router.get("", response_model=PageResponse[TaskRead])
async def list_tasks(
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("tasks", "read"))],
    status_: Annotated[TaskStatus | None, Query(alias="status")] = None,
    assigned_to: Annotated[uuid.UUID | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PageResponse[TaskRead]:
    items, total = await TaskService(session, principal.workspace_id).list(
        status=status_, assigned_to=assigned_to, limit=limit, offset=offset
    )
    return PageResponse(
        items=[TaskRead.model_validate(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{task_id}", response_model=TaskRead)
async def get_task(
    task_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("tasks", "read"))],
) -> TaskRead:
    task = await TaskService(session, principal.workspace_id).get(task_id)
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    return TaskRead.model_validate(task)


@router.patch("/{task_id}", response_model=TaskRead)
async def update_task(
    task_id: uuid.UUID,
    payload: TaskUpdate,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("tasks", "write"))],
) -> TaskRead:
    task = await TaskService(session, principal.workspace_id).update(
        task_id, actor_id=principal.user_id, **payload.model_dump(exclude_unset=True)
    )
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    return TaskRead.model_validate(task)


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT, response_model=None)
async def delete_task(
    task_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("tasks", "write"))],
) -> None:
    deleted = await TaskService(session, principal.workspace_id).delete(
        task_id, actor_id=principal.user_id
    )
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")


@router.post("/{task_id}/complete", response_model=TaskRead)
async def complete_task(
    task_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("tasks", "write"))],
) -> TaskRead:
    task = await TaskService(session, principal.workspace_id).complete(
        task_id, actor_id=principal.user_id
    )
    if task is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Task not found")
    return TaskRead.model_validate(task)


__all__ = ["router"]
