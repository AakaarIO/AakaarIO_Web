"""Contact repository."""

from __future__ import annotations

import uuid
from collections.abc import Sequence

from sqlalchemy import func, select

from apps.crm_api.models.contact import Contact
from shared.db.repository import WorkspaceScopedRepository


class ContactRepository(WorkspaceScopedRepository[Contact]):
    model = Contact

    async def list_filtered(
        self, *, company_id: uuid.UUID | None, limit: int, offset: int
    ) -> Sequence[Contact]:
        query = self.scoped_select()
        if company_id is not None:
            query = query.where(Contact.company_id == company_id)
        result = await self._session.execute(
            query.order_by(Contact.created_at.desc()).limit(limit).offset(offset)
        )
        return result.scalars().all()

    async def count_filtered(self, *, company_id: uuid.UUID | None) -> int:
        query = (
            select(func.count())
            .select_from(Contact)
            .where(Contact.workspace_id == self.workspace_id)
        )
        if company_id is not None:
            query = query.where(Contact.company_id == company_id)
        result = await self._session.execute(query)
        return int(result.scalar_one())


__all__ = ["ContactRepository"]
