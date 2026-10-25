"""Lead repository."""

from __future__ import annotations

import uuid
from collections.abc import Sequence

from sqlalchemy import Select, func, select

from apps.crm_api.models.lead import Lead, LeadStatus
from shared.db.repository import WorkspaceScopedRepository


class LeadRepository(WorkspaceScopedRepository[Lead]):
    model = Lead

    def _filtered(
        self, *, status: LeadStatus | None, owner_id: uuid.UUID | None, source: str | None
    ) -> Select[tuple[Lead]]:
        query = self.scoped_select()
        if status is not None:
            query = query.where(Lead.status == status)
        if owner_id is not None:
            query = query.where(Lead.owner_id == owner_id)
        if source is not None:
            query = query.where(Lead.source == source)
        return query

    async def list_filtered(
        self,
        *,
        status: LeadStatus | None,
        owner_id: uuid.UUID | None,
        source: str | None,
        limit: int,
        offset: int,
    ) -> Sequence[Lead]:
        query = self._filtered(status=status, owner_id=owner_id, source=source)
        result = await self._session.execute(
            query.order_by(Lead.created_at.desc()).limit(limit).offset(offset)
        )
        return result.scalars().all()

    async def count_filtered(
        self, *, status: LeadStatus | None, owner_id: uuid.UUID | None, source: str | None
    ) -> int:
        base = select(func.count()).select_from(Lead).where(Lead.workspace_id == self.workspace_id)
        if status is not None:
            base = base.where(Lead.status == status)
        if owner_id is not None:
            base = base.where(Lead.owner_id == owner_id)
        if source is not None:
            base = base.where(Lead.source == source)
        result = await self._session.execute(base)
        return int(result.scalar_one())


__all__ = ["LeadRepository"]
