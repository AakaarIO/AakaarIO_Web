"""PipelineStage service."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.pipeline_stage import PipelineStage
from apps.crm_api.repositories.pipeline_stage import PipelineStageRepository
from shared.audit.service import AuditService


class PipelineStageService:
    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID) -> None:
        self._repo = PipelineStageRepository(session, workspace_id)
        self._audit = AuditService(session, workspace_id)

    async def get(self, stage_id: uuid.UUID) -> PipelineStage | None:
        return await self._repo.get(stage_id)

    async def list(self, *, limit: int, offset: int) -> tuple[list[PipelineStage], int]:
        items = list(await self._repo.list_ordered(limit=limit, offset=offset))
        return items, await self._repo.count()

    async def create(self, *, actor_id: uuid.UUID | None, **fields: Any) -> PipelineStage:
        stage = await self._repo.create(created_by=actor_id, **fields)
        await self._audit.record(
            action="pipeline_stage.created",
            entity_type="pipeline_stage",
            entity_id=stage.id,
            actor_id=actor_id,
            after={"name": stage.name, "order": stage.order},
        )
        return stage

    async def update(
        self, stage_id: uuid.UUID, *, actor_id: uuid.UUID | None, **fields: Any
    ) -> PipelineStage | None:
        before = await self._repo.get(stage_id)
        if before is None:
            return None
        updates = {key: value for key, value in fields.items() if value is not None}
        updated = await self._repo.update(stage_id, **updates)
        if updated is None:
            return None
        await self._audit.record(
            action="pipeline_stage.updated",
            entity_type="pipeline_stage",
            entity_id=stage_id,
            actor_id=actor_id,
        )
        return updated

    async def delete(self, stage_id: uuid.UUID, *, actor_id: uuid.UUID | None) -> bool:
        deleted = await self._repo.delete(stage_id)
        if deleted:
            await self._audit.record(
                action="pipeline_stage.deleted",
                entity_type="pipeline_stage",
                entity_id=stage_id,
                actor_id=actor_id,
            )
        return deleted


__all__ = ["PipelineStageService"]
