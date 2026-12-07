"""Company routes."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.schemas.common import PageResponse
from apps.crm_api.schemas.company import CompanyCreate, CompanyRead, CompanyUpdate
from apps.crm_api.services.company import CompanyService
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/companies", tags=["companies"])


@router.post("", response_model=CompanyRead, status_code=status.HTTP_201_CREATED)
async def create_company(
    payload: CompanyCreate,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("companies", "write"))],
) -> CompanyRead:
    company = await CompanyService(session, principal.workspace_id).create(
        actor_id=principal.user_id, **payload.model_dump()
    )
    return CompanyRead.model_validate(company)


@router.get("", response_model=PageResponse[CompanyRead])
async def list_companies(
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("companies", "read"))],
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PageResponse[CompanyRead]:
    items, total = await CompanyService(session, principal.workspace_id).list(
        limit=limit, offset=offset
    )
    return PageResponse(
        items=[CompanyRead.model_validate(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{company_id}", response_model=CompanyRead)
async def get_company(
    company_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("companies", "read"))],
) -> CompanyRead:
    company = await CompanyService(session, principal.workspace_id).get(company_id)
    if company is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Company not found")
    return CompanyRead.model_validate(company)


@router.patch("/{company_id}", response_model=CompanyRead)
async def update_company(
    company_id: uuid.UUID,
    payload: CompanyUpdate,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("companies", "write"))],
) -> CompanyRead:
    company = await CompanyService(session, principal.workspace_id).update(
        company_id, actor_id=principal.user_id, **payload.model_dump(exclude_unset=True)
    )
    if company is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Company not found")
    return CompanyRead.model_validate(company)


@router.delete("/{company_id}", status_code=status.HTTP_204_NO_CONTENT, response_model=None)
async def delete_company(
    company_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("companies", "write"))],
) -> None:
    deleted = await CompanyService(session, principal.workspace_id).delete(
        company_id, actor_id=principal.user_id
    )
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Company not found")


__all__ = ["router"]
