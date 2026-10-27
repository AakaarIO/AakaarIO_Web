"""The semantic query API — `apps.crm_api.routers.analytics` is the other
consumer of the exact same DB-backed `SemanticMetricService`/`execute_metric`
path this router uses; see `apps.databelt_api.models.semantic_metric` for
why Postgres, not an in-process registry, is what makes "one definition
per metric" true across two separately-deployed processes.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.schemas.semantic import (
    MetricQueryRequest,
    MetricQueryResponse,
    MetricSummary,
)
from apps.databelt_api.semantic.compiler import CompileError
from apps.databelt_api.semantic.registry import MetricError
from apps.databelt_api.semantic.service import execute_metric
from apps.databelt_api.services.semantic_metric import SemanticMetricService
from apps.databelt_api.warehouse.factory import build_adapter
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/semantic", tags=["semantic"])


@router.get("/metrics", response_model=list[MetricSummary])
async def list_metrics(
    session: Annotated[AsyncSession, Depends(get_session)],
    principal: Annotated[Principal, Depends(require_permission("semantic", "read"))],
) -> list[MetricSummary]:
    rows = await SemanticMetricService(session, principal.workspace_id).list()
    return [
        MetricSummary(
            name=row.name,
            description=row.description,
            aggregation=row.aggregation,
            dimensions=list(row.dimensions),
        )
        for row in rows
    ]


@router.post("/metrics/{name}/query", response_model=MetricQueryResponse)
async def query_metric(
    name: str,
    payload: MetricQueryRequest,
    session: Annotated[AsyncSession, Depends(get_session)],
    principal: Annotated[Principal, Depends(require_permission("semantic", "read"))],
) -> MetricQueryResponse:
    try:
        definition = await SemanticMetricService(session, principal.workspace_id).get_definition(
            name
        )
        adapter = build_adapter(principal.workspace_id)
        result = execute_metric(
            adapter,
            definition,
            dimensions=payload.dimensions or None,
            filters=payload.filters or None,
        )
    except MetricError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except CompileError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return MetricQueryResponse(
        columns=result.columns, rows=[list(row) for row in result.rows], row_count=result.row_count
    )


__all__ = ["router"]
