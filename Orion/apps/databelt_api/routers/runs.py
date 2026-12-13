"""Read-only Runs API.

global_rule 5: Runs are how progress reaches the API layer, and this router is
read-only on purpose — nothing here drives the state machine. Transitions
belong to workers via `RunService`.

The full Router -> RBAC dependency -> Service -> Repository -> DB path is
exercised here; it is the vertical slice Phase 1 proves the layering with.
"""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session
from shared.runs.schemas import RunListResponse, RunRead
from shared.runs.service import RunService
from shared.runs.state_machine import RunState

router = APIRouter(prefix="/api/v1/runs", tags=["runs"])


@router.get("", response_model=RunListResponse, summary="List runs in this workspace")
async def list_runs(
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("runs", "read"))],
    state: Annotated[RunState | None, Query(description="Filter by run state")] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> RunListResponse:
    # Tenancy comes from the token, never from a caller-supplied parameter.
    service = RunService(session, principal.workspace_id)
    runs = (
        await service.list_by_state(state, limit=limit, offset=offset)
        if state is not None
        else await service.list_recent(limit=limit, offset=offset)
    )
    return RunListResponse(
        items=[RunRead.model_validate(run) for run in runs],
        total=len(runs),
    )


@router.get("/{run_id}", response_model=RunRead, summary="Fetch one run")
async def get_run(
    run_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("runs", "read"))],
) -> RunRead:
    service = RunService(session, principal.workspace_id)
    run = await service.get(run_id)
    if run is None:
        # 404 rather than 403 for another tenant's run: confirming existence
        # would leak that the id is real.
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Run not found")
    return RunRead.model_validate(run)


__all__ = ["router"]
