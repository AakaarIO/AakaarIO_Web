"""Lead routes."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.lead import LeadStatus
from apps.crm_api.schemas.common import PageResponse
from apps.crm_api.schemas.lead import LeadConversionResult, LeadCreate, LeadRead, LeadUpdate
from apps.crm_api.services.lead import LeadService
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/leads", tags=["leads"])


@router.post("", response_model=LeadRead, status_code=status.HTTP_201_CREATED)
async def create_lead(
    payload: LeadCreate,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("leads", "write"))],
) -> LeadRead:
    lead = await LeadService(session, principal.workspace_id).create(
        actor_id=principal.user_id, **payload.model_dump()
    )
    return LeadRead.model_validate(lead)


@router.get("", response_model=PageResponse[LeadRead])
async def list_leads(
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("leads", "read"))],
    status_: Annotated[LeadStatus | None, Query(alias="status")] = None,
    owner_id: Annotated[uuid.UUID | None, Query()] = None,
    source: Annotated[str | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PageResponse[LeadRead]:
    items, total = await LeadService(session, principal.workspace_id).list(
        status=status_, owner_id=owner_id, source=source, limit=limit, offset=offset
    )
    return PageResponse(
        items=[LeadRead.model_validate(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{lead_id}", response_model=LeadRead)
async def get_lead(
    lead_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("leads", "read"))],
) -> LeadRead:
    lead = await LeadService(session, principal.workspace_id).get(lead_id)
    if lead is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lead not found")
    return LeadRead.model_validate(lead)


@router.patch("/{lead_id}", response_model=LeadRead)
async def update_lead(
    lead_id: uuid.UUID,
    payload: LeadUpdate,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("leads", "write"))],
) -> LeadRead:
    lead = await LeadService(session, principal.workspace_id).update(
        lead_id, actor_id=principal.user_id, **payload.model_dump(exclude_unset=True)
    )
    if lead is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lead not found")
    return LeadRead.model_validate(lead)


@router.delete("/{lead_id}", status_code=status.HTTP_204_NO_CONTENT, response_model=None)
async def delete_lead(
    lead_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("leads", "write"))],
) -> None:
    deleted = await LeadService(session, principal.workspace_id).delete(
        lead_id, actor_id=principal.user_id
    )
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lead not found")


@router.post("/{lead_id}/convert", response_model=LeadConversionResult)
async def convert_lead(
    lead_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("leads", "write"))],
) -> LeadConversionResult:
    result = await LeadService(session, principal.workspace_id).convert(
        lead_id, actor_id=principal.user_id
    )
    if result is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lead not found")
    return LeadConversionResult(
        lead=LeadRead.model_validate(result.lead),
        contact_id=result.contact.id,
        company_id=result.company.id if result.company is not None else None,
        already_converted=result.already_converted,
    )


__all__ = ["router"]
