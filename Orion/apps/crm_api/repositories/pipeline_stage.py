"""PipelineStage repository."""

from __future__ import annotations

from collections.abc import Sequence

from apps.crm_api.models.pipeline_stage import PipelineStage
from shared.db.repository import WorkspaceScopedRepository


class PipelineStageRepository(WorkspaceScopedRepository[PipelineStage]):
    model = PipelineStage

    async def list_ordered(self, *, limit: int, offset: int) -> Sequence[PipelineStage]:
        result = await self._session.execute(
            self.scoped_select().order_by(PipelineStage.order).limit(limit).offset(offset)
        )
        return result.scalars().all()


__all__ = ["PipelineStageRepository"]
