"""Contact routes."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.contact import Contact
from apps.crm_api.schemas.common import PageResponse
from apps.crm_api.schemas.contact import ContactCreate, ContactRead, ContactUpdate
from apps.crm_api.services.contact import ContactService
from apps.crm_api.services.duplicates import check_duplicate
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/contacts", tags=["contacts"])


@router.post("", response_model=ContactRead, status_code=status.HTTP_201_CREATED)
async def create_contact(
    payload: ContactCreate,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("contacts", "write"))],
    allow_duplicate: Annotated[bool, Query()] = False,
) -> ContactRead:
    # Same email or phone as another contact: 409 with that contact, unless "add anyway".
    if not allow_duplicate:
        await check_duplicate(
            session,
            principal.workspace_id,
            Contact,
            kind="contact",
            email=payload.email,
            phone=payload.phone,
        )
    contact = await ContactService(session, principal.workspace_id).create(
        actor_id=principal.user_id, **payload.model_dump(exclude_none=True)
    )
    return ContactRead.model_validate(contact)


@router.get("", response_model=PageResponse[ContactRead])
async def list_contacts(
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("contacts", "read"))],
    company_id: Annotated[uuid.UUID | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> PageResponse[ContactRead]:
    items, total = await ContactService(session, principal.workspace_id).list(
        company_id=company_id, limit=limit, offset=offset
    )
    return PageResponse(
        items=[ContactRead.model_validate(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{contact_id}", response_model=ContactRead)
async def get_contact(
    contact_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("contacts", "read"))],
) -> ContactRead:
    contact = await ContactService(session, principal.workspace_id).get(contact_id)
    if contact is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Contact not found")
    return ContactRead.model_validate(contact)


@router.patch("/{contact_id}", response_model=ContactRead)
async def update_contact(
    contact_id: uuid.UUID,
    payload: ContactUpdate,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("contacts", "write"))],
) -> ContactRead:
    contact = await ContactService(session, principal.workspace_id).update(
        contact_id, actor_id=principal.user_id, **payload.model_dump(exclude_unset=True)
    )
    if contact is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Contact not found")
    return ContactRead.model_validate(contact)


@router.delete("/{contact_id}", status_code=status.HTTP_204_NO_CONTENT, response_model=None)
async def delete_contact(
    contact_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("contacts", "write"))],
) -> None:
    deleted = await ContactService(session, principal.workspace_id).delete(
        contact_id, actor_id=principal.user_id
    )
    if not deleted:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Contact not found")


__all__ = ["router"]
