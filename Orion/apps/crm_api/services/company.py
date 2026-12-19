"""Company service."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.company import Company
from apps.crm_api.repositories.company import CompanyRepository
from shared.audit.service import AuditService
from shared.db.models.user import User
from shared.db.references import check_references

_REFS: dict[str, type] = {"owner_id": User}
_CLEARABLE = {"owner_id"}


async def _with_owner_name(session: AsyncSession, fields: dict[str, Any]) -> dict[str, Any]:
    """An owner picked by id also gets their name in `owner` (shown everywhere)."""
    if "owner_id" in fields:
        if fields["owner_id"] is None:
            fields["owner"] = None
        else:
            person = await session.get(User, fields["owner_id"])
            if person is not None:
                fields["owner"] = person.full_name
    return fields


class CompanyService:
    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID) -> None:
        self._session = session
        self._workspace_id = workspace_id
        self._repo = CompanyRepository(session, workspace_id)
        self._audit = AuditService(session, workspace_id)

    async def get(self, company_id: uuid.UUID) -> Company | None:
        return await self._repo.get(company_id)

    async def list(self, *, limit: int, offset: int) -> tuple[list[Company], int]:
        items = list(await self._repo.list(limit=limit, offset=offset))
        return items, await self._repo.count()

    async def create(self, *, actor_id: uuid.UUID | None, **fields: Any) -> Company:
        # the owner must be a teammate in this workspace (F15)
        await check_references(self._session, self._workspace_id, fields, _REFS)
        fields = await _with_owner_name(self._session, fields)
        company = await self._repo.create(created_by=actor_id, **fields)
        await self._audit.record(
            action="company.created",
            entity_type="company",
            entity_id=company.id,
            actor_id=actor_id,
            after={"name": company.name},
        )
        return company

    async def update(
        self, company_id: uuid.UUID, *, actor_id: uuid.UUID | None, **fields: Any
    ) -> Company | None:
        before = await self._repo.get(company_id)
        if before is None:
            return None
        updates = {
            key: value for key, value in fields.items() if value is not None or key in _CLEARABLE
        }
        await check_references(self._session, self._workspace_id, updates, _REFS)
        updates = await _with_owner_name(self._session, updates)
        updated = await self._repo.update(company_id, **updates)
        if updated is None:
            return None
        await self._audit.record(
            action="company.updated",
            entity_type="company",
            entity_id=company_id,
            actor_id=actor_id,
            before={"name": before.name},
            after={"name": updated.name},
        )
        return updated

    async def delete(self, company_id: uuid.UUID, *, actor_id: uuid.UUID | None) -> bool:
        deleted = await self._repo.delete(company_id)
        if deleted:
            await self._audit.record(
                action="company.deleted",
                entity_type="company",
                entity_id=company_id,
                actor_id=actor_id,
            )
        return deleted


__all__ = ["CompanyService"]
