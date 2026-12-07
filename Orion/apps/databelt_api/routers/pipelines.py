"""Pipeline CRUD + execution trigger.

Acceptance criterion, at the HTTP boundary: POST with a cyclic DAG returns
422 from `PipelineService.create` raising `DagValidationError` — never a
201, never a row, never a Run.
"""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.pipelines.dag import DagValidationError
from apps.databelt_api.schemas.common import PageResponse
from apps.databelt_api.schemas.pipeline import (
    DagEdgeRead,
    DagNodeRead,
    PipelineCreate,
    PipelineDetailRead,
    PipelineRead,
    PipelineTriggerRequest,
    PipelineUpdate,
)
from apps.databelt_api.services.pipeline import DuplicatePipelineNameError, PipelineService
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session
from shared.runs.schemas import RunRead

router = APIRouter(prefix="/api/v1/pipelines", tags=["pipelines"])


def _node_dicts(payload: PipelineCreate | PipelineUpdate) -> list[dict[str, object]]:
    return [spec.model_dump() for spec in (payload.nodes or [])]


def _edge_dicts(payload: PipelineCreate | PipelineUpdate) -> list[dict[str, str]]:
    return [spec.model_dump() for spec in (payload.edges or [])]


async def _detail(service: PipelineService, pipeline_id: uuid.UUID) -> PipelineDetailRead:
    pipeline = await service.get(pipeline_id)
    assert pipeline is not None
    dag = await service.get_dag(pipeline_id)
    assert dag is not None
    nodes, edges = dag
    node_by_id = {node.id: node for node in nodes}
    return PipelineDetailRead(
        **PipelineRead.model_validate(pipeline).model_dump(),
        nodes=[DagNodeRead.model_validate(node) for node in nodes],
        edges=[
            DagEdgeRead(
                from_key=node_by_id[e.from_node_id].key, to_key=node_by_id[e.to_node_id].key
            )
            for e in edges
        ],
    )


@router.post("", response_model=PipelineDetailRead, status_code=status.HTTP_201_CREATED)
async def create_pipeline(
    payload: PipelineCreate,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("pipelines", "write"))],
) -> PipelineDetailRead:
    service = PipelineService(session, principal.workspace_id)
    try:
        pipeline = await service.create(
            name=payload.name,
            description=payload.description,
            nodes=_node_dicts(payload),
            edges=_edge_dicts(payload),
            actor_id=principal.user_id,
        )
    except DagValidationError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        ) from exc
    except DuplicatePipelineNameError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    return await _detail(service, pipeline.id)


@router.get("", response_model=PageResponse[PipelineRead])
async def list_pipelines(
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("pipelines", "read"))],
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PageResponse[PipelineRead]:
    items, total = await PipelineService(session, principal.workspace_id).list(
        limit=limit, offset=offset
    )
    return PageResponse(
        items=[PipelineRead.model_validate(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{pipeline_id}", response_model=PipelineDetailRead)
async def get_pipeline(
    pipeline_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("pipelines", "read"))],
) -> PipelineDetailRead:
    service = PipelineService(session, principal.workspace_id)
    pipeline = await service.get(pipeline_id)
    if pipeline is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pipeline not found")
    return await _detail(service, pipeline_id)


@router.patch("/{pipeline_id}", response_model=PipelineDetailRead)
async def update_pipeline(
    pipeline_id: uuid.UUID,
    payload: PipelineUpdate,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("pipelines", "write"))],
) -> PipelineDetailRead:
    service = PipelineService(session, principal.workspace_id)

    pipeline = await service.update_metadata(
        pipeline_id,
        actor_id=principal.user_id,
        name=payload.name,
        description=payload.description,
        is_active=payload.is_active,
    )
    if pipeline is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pipeline not found")

    if payload.nodes is not None:
        try:
            replaced = await service.replace_dag(
                pipeline_id,
                nodes=_node_dicts(payload),
                edges=_edge_dicts(payload),
                actor_id=principal.user_id,
            )
        except DagValidationError as exc:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
            ) from exc
        assert replaced is not None

    return await _detail(service, pipeline_id)


@router.delete("/{pipeline_id}", status_code=status.HTTP_204_NO_CONTENT, response_model=None)
async def delete_pipeline(
    pipeline_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("pipelines", "write"))],
) -> None:
    deleted = await PipelineService(session, principal.workspace_id).delete(
        pipeline_id, actor_id=principal.user_id
    )
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Pipeline not found")


@router.post("/{pipeline_id}/trigger", response_model=RunRead, status_code=status.HTTP_202_ACCEPTED)
async def trigger_pipeline(
    pipeline_id: uuid.UUID,
    payload: PipelineTriggerRequest,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("pipelines", "write"))],
) -> RunRead:
    # Imported here, not at module level: pulls in the Celery app and (via
    # the pipeline worker) the quality/DuckDB stack, which a process that
    # never triggers a pipeline has no reason to load at import time.
    from apps.databelt_api.services.pipeline_execution import (
        PipelineExecutionService,
        PipelineNotFoundError,
    )

    try:
        run = await PipelineExecutionService(session, principal.workspace_id).trigger(
            pipeline_id, actor_id=principal.user_id
        )
    except PipelineNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return RunRead.model_validate(run)


__all__ = ["router"]
