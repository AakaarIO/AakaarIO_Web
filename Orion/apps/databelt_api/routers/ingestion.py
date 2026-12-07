"""Ingestion trigger route. Progress is read back via the existing
GET /runs and GET /runs/{run_id} polling endpoints (Phase 1) — there is
deliberately no separate ingestion-status endpoint, since Runs are the one
channel progress is reported through (global_rule 5)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.schemas.ingestion import IngestionTriggerRequest, IngestionTriggerResponse
from apps.databelt_api.services.ingestion import IngestionService, SourceNotFoundError
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session
from shared.runs.schemas import RunRead

router = APIRouter(prefix="/api/v1/ingestion", tags=["ingestion"])


@router.post("", response_model=IngestionTriggerResponse, status_code=status.HTTP_202_ACCEPTED)
async def trigger_ingestion(
    payload: IngestionTriggerRequest,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("ingestion", "write"))],
) -> IngestionTriggerResponse:
    service = IngestionService(session, principal.workspace_id)
    try:
        run = await service.trigger(
            source_id=payload.source_id,
            chunk_size=payload.chunk_size,
            actor_id=principal.user_id,
        )
    except SourceNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    return IngestionTriggerResponse(run=RunRead.model_validate(run))


__all__ = ["router"]
