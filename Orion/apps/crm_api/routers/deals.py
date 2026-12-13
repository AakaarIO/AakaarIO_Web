"""Deal routes."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.deal import DealStatus
from apps.crm_api.schemas.common import PageResponse
from apps.crm_api.schemas.deal import DealCreate, DealRead, DealTransitionRequest, DealUpdate
from apps.crm_api.services.deal import (
    DealService,
    LostReasonRequiredError,
    UnknownPipelineStageError,
)
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/deals", tags=["deals"])


@router.post("", response_model=DealRead, status_code=status.HTTP_201_CREATED)
async def create_deal(
    payload: DealCreate,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("deals", "write"))],
) -> DealRead:
    deal = await DealService(session, principal.workspace_id).create(
        actor_id=principal.user_id, **payload.model_dump()
    )
    return DealRead.model_validate(deal)


@router.get("", response_model=PageResponse[DealRead])
async def list_deals(
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("deals", "read"))],
    stage_id: Annotated[uuid.UUID | None, Query()] = None,
    status_: Annotated[DealStatus | None, Query(alias="status")] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PageResponse[DealRead]:
    items, total = await DealService(session, principal.workspace_id).list(
        stage_id=stage_id, status=status_, limit=limit, offset=offset
    )
    return PageResponse(
        items=[DealRead.model_validate(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{deal_id}", response_model=DealRead)
async def get_deal(
    deal_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("deals", "read"))],
) -> DealRead:
    deal = await DealService(session, principal.workspace_id).get(deal_id)
    if deal is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Deal not found")
    return DealRead.model_validate(deal)


@router.patch("/{deal_id}", response_model=DealRead)
async def update_deal(
    deal_id: uuid.UUID,
    payload: DealUpdate,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("deals", "write"))],
) -> DealRead:
    deal = await DealService(session, principal.workspace_id).update(
        deal_id, actor_id=principal.user_id, **payload.model_dump(exclude_unset=True)
    )
    if deal is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Deal not found")
    return DealRead.model_validate(deal)


@router.delete("/{deal_id}", status_code=status.HTTP_204_NO_CONTENT, response_model=None)
async def delete_deal(
    deal_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("deals", "write"))],
) -> None:
    deleted = await DealService(session, principal.workspace_id).delete(
        deal_id, actor_id=principal.user_id
    )
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Deal not found")


@router.post("/{deal_id}/transition", response_model=DealRead)
async def transition_deal(
    deal_id: uuid.UUID,
    payload: DealTransitionRequest,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("deals", "write"))],
) -> DealRead:
    service = DealService(session, principal.workspace_id)
    try:
        deal = await service.transition_stage(
            deal_id,
            stage_id=payload.stage_id,
            lost_reason=payload.lost_reason,
            actor_id=principal.user_id,
        )
    except UnknownPipelineStageError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except LostReasonRequiredError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail=str(exc)
        ) from exc

    if deal is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Deal not found")
    return DealRead.model_validate(deal)


__all__ = ["router"]
