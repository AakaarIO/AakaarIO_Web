"""CRM Analytics — deliberately imports `apps.databelt_api` directly
rather than re-implementing metric resolution: this is the Phase 7
acceptance criterion made structural. CRM Analytics and the Data Belt
semantic API (`apps.databelt_api.routers.semantic`) both resolve a metric
name through the exact same `SemanticMetricService` reading the exact same
`semantic_metrics` Postgres table, so redefining a metric changes what
both return — across two separately-deployed processes, not just within
one shared Python interpreter (see `apps.databelt_api.models.
semantic_metric`'s module docstring for why that distinction matters).

This is the one place in the codebase where `apps/crm_api` imports from
`apps/databelt_api` — both are part of the same deployable backend, and
the alternative (duplicating the metric compiler/resolution into crm_api)
is exactly what this acceptance criterion exists to rule out.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from starlette.concurrency import run_in_threadpool
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.schemas.semantic import MetricQueryRequest, MetricQueryResponse
from apps.databelt_api.semantic.compiler import CompileError
from apps.databelt_api.semantic.registry import MetricError
from apps.databelt_api.semantic.service import run_metric
from apps.databelt_api.services.semantic_metric import SemanticMetricService
from apps.databelt_api.warehouse.base import WarehouseError
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/analytics", tags=["analytics"])


@router.post("/metrics/{name}/query", response_model=MetricQueryResponse)
async def query_metric(
    name: str,
    payload: MetricQueryRequest,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("analytics", "read"))],
) -> MetricQueryResponse:
    try:
        definition = await SemanticMetricService(session, principal.workspace_id).get_definition(
            name
        )
        result = await run_in_threadpool(
            run_metric,
            principal.workspace_id,
            definition,
            dimensions=payload.dimensions or None,
            filters=[f.to_filter() for f in payload.filters] or None,
        )
    except MetricError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except (CompileError, WarehouseError) as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return MetricQueryResponse(
        columns=result.columns, rows=[list(row) for row in result.rows], row_count=result.row_count
    )


__all__ = ["router"]
