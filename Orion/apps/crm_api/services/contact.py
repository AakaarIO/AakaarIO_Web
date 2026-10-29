"""Contact service."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.contact import Contact
from apps.crm_api.repositories.contact import ContactRepository
from apps.crm_api.models.company import Company
from shared.audit.service import AuditService
from shared.db.references import check_references

_REFS = {"company_id": Company}


class ContactService:
    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID) -> None:
        self._session = session
        self._workspace_id = workspace_id
        self._repo = ContactRepository(session, workspace_id)
        self._audit = AuditService(session, workspace_id)

    async def get(self, contact_id: uuid.UUID) -> Contact | None:
        return await self._repo.get(contact_id)

    async def list(
        self, *, company_id: uuid.UUID | None, limit: int, offset: int
    ) -> tuple[list[Contact], int]:
        items = list(
            await self._repo.list_filtered(company_id=company_id, limit=limit, offset=offset)
        )
        total = await self._repo.count_filtered(company_id=company_id)
        return items, total

    async def create(self, *, actor_id: uuid.UUID | None, **fields: Any) -> Contact:
        await check_references(self._session, self._workspace_id, fields, _REFS)
        contact = await self._repo.create(created_by=actor_id, **fields)
        await self._audit.record(
            action="contact.created",
            entity_type="contact",
            entity_id=contact.id,
            actor_id=actor_id,
            after={"email": contact.email},
        )
        return contact

    async def update(
        self, contact_id: uuid.UUID, *, actor_id: uuid.UUID | None, **fields: Any
    ) -> Contact | None:
        before = await self._repo.get(contact_id)
        if before is None:
            return None
        updates = {key: value for key, value in fields.items() if value is not None}
        await check_references(self._session, self._workspace_id, updates, _REFS)
        updated = await self._repo.update(contact_id, **updates)
        if updated is None:
            return None
        await self._audit.record(
            action="contact.updated",
            entity_type="contact",
            entity_id=contact_id,
            actor_id=actor_id,
        )
        return updated

    async def delete(self, contact_id: uuid.UUID, *, actor_id: uuid.UUID | None) -> bool:
        deleted = await self._repo.delete(contact_id)
        if deleted:
            await self._audit.record(
                action="contact.deleted",
                entity_type="contact",
                entity_id=contact_id,
                actor_id=actor_id,
            )
        return deleted


__all__ = ["ContactService"]
