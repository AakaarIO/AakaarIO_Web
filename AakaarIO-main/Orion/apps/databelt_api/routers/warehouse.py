"""Ad-hoc Warehouse queries — a thin surface over
`apps.databelt_api.warehouse.factory.build_adapter`. Read-only: DDL/loading
happens through pipeline WAREHOUSE_LOAD nodes, not this endpoint.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status

from apps.databelt_api.schemas.warehouse import WarehouseQueryRequest, WarehouseQueryResponse
from apps.databelt_api.warehouse.base import WarehouseError
from apps.databelt_api.warehouse.factory import build_adapter
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal

router = APIRouter(prefix="/api/v1/warehouse", tags=["warehouse"])


@router.post("/query", response_model=WarehouseQueryResponse)
async def run_query(
    payload: WarehouseQueryRequest,
    principal: Annotated[Principal, Depends(require_permission("warehouse", "read"))],
) -> WarehouseQueryResponse:
    adapter = build_adapter(principal.workspace_id)
    try:
        result = adapter.execute_query(payload.sql)
    except WarehouseError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    return WarehouseQueryResponse(
        columns=result.columns, rows=[list(row) for row in result.rows], row_count=result.row_count
    )


__all__ = ["router"]
