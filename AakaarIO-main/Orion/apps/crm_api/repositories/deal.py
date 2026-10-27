"""Deal repository."""

from __future__ import annotations

import uuid
from collections.abc import Sequence

from sqlalchemy import Select, func, select

from apps.crm_api.models.deal import Deal, DealStatus
from shared.db.repository import WorkspaceScopedRepository


class DealRepository(WorkspaceScopedRepository[Deal]):
    model = Deal

    def _filtered(
        self, *, stage_id: uuid.UUID | None, status: DealStatus | None
    ) -> Select[tuple[Deal]]:
        query = self.scoped_select()
        if stage_id is not None:
            query = query.where(Deal.stage_id == stage_id)
        if status is not None:
            query = query.where(Deal.status == status)
        return query

    async def list_filtered(
        self,
        *,
        stage_id: uuid.UUID | None,
        status: DealStatus | None,
        limit: int,
        offset: int,
    ) -> Sequence[Deal]:
        query = self._filtered(stage_id=stage_id, status=status)
        result = await self._session.execute(
            query.order_by(Deal.created_at.desc()).limit(limit).offset(offset)
        )
        return result.scalars().all()

    async def count_filtered(self, *, stage_id: uuid.UUID | None, status: DealStatus | None) -> int:
        base = select(func.count()).select_from(Deal).where(Deal.workspace_id == self.workspace_id)
        if stage_id is not None:
            base = base.where(Deal.stage_id == stage_id)
        if status is not None:
            base = base.where(Deal.status == status)
        result = await self._session.execute(base)
        return int(result.scalar_one())


__all__ = ["DealRepository"]
