"""PipelineStage routes."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.schemas.common import PageResponse
from apps.crm_api.schemas.pipeline_stage import (
    PipelineStageCreate,
    PipelineStageRead,
    PipelineStageUpdate,
)
from apps.crm_api.services.pipeline_stage import PipelineStageService
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/pipeline-stages", tags=["pipeline-stages"])


@router.post("", response_model=PipelineStageRead, status_code=status.HTTP_201_CREATED)
async def create_pipeline_stage(
    payload: PipelineStageCreate,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("pipeline_stages", "write"))],
) -> PipelineStageRead:
    stage = await PipelineStageService(session, principal.workspace_id).create(
        actor_id=principal.user_id, **payload.model_dump()
    )
    return PipelineStageRead.model_validate(stage)


@router.get("", response_model=PageResponse[PipelineStageRead])
async def list_pipeline_stages(
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("pipeline_stages", "read"))],
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PageResponse[PipelineStageRead]:
    items, total = await PipelineStageService(session, principal.workspace_id).list(
        limit=limit, offset=offset
    )
    return PageResponse(
        items=[PipelineStageRead.model_validate(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{stage_id}", response_model=PipelineStageRead)
async def get_pipeline_stage(
    stage_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("pipeline_stages", "read"))],
) -> PipelineStageRead:
    stage = await PipelineStageService(session, principal.workspace_id).get(stage_id)
    if stage is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Pipeline stage not found"
        )
    return PipelineStageRead.model_validate(stage)


@router.patch("/{stage_id}", response_model=PipelineStageRead)
async def update_pipeline_stage(
    stage_id: uuid.UUID,
    payload: PipelineStageUpdate,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("pipeline_stages", "write"))],
) -> PipelineStageRead:
    stage = await PipelineStageService(session, principal.workspace_id).update(
        stage_id, actor_id=principal.user_id, **payload.model_dump(exclude_unset=True)
    )
    if stage is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Pipeline stage not found"
        )
    return PipelineStageRead.model_validate(stage)


@router.delete("/{stage_id}", status_code=status.HTTP_204_NO_CONTENT, response_model=None)
async def delete_pipeline_stage(
    stage_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("pipeline_stages", "write"))],
) -> None:
    deleted = await PipelineStageService(session, principal.workspace_id).delete(
        stage_id, actor_id=principal.user_id
    )
    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Pipeline stage not found"
        )


__all__ = ["router"]
