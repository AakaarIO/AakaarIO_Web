"""PipelineStage service."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.pipeline_stage import PipelineStage
from apps.crm_api.repositories.pipeline_stage import PipelineStageRepository
from shared.audit.service import AuditService

#: A new workspace's sales pipeline: (name, order, is_won, is_lost).
DEFAULT_PIPELINE = (
    ("Lead", 10, False, False),
    ("Qualified", 20, False, False),
    ("Proposal", 30, False, False),
    ("Negotiation", 40, False, False),
    ("Won", 90, True, False),
    ("Lost", 99, False, True),
)


class PipelineStageService:
    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID) -> None:
        self._repo = PipelineStageRepository(session, workspace_id)
        self._audit = AuditService(session, workspace_id)

    async def ensure_default_pipeline(self) -> bool:
        """Give a workspace with no stages at all the default pipeline, so a deal
        always has a stage to start in and somewhere to close. True if it did."""
        if await self._repo.count():
            return False
        for name, order, is_won, is_lost in DEFAULT_PIPELINE:
            await self._repo.create(name=name, order=order, is_won=is_won, is_lost=is_lost)
        return True

    async def get(self, stage_id: uuid.UUID) -> PipelineStage | None:
        return await self._repo.get(stage_id)

    async def list(self, *, limit: int, offset: int) -> tuple[list[PipelineStage], int]:
        # A workspace made without a pipeline gets one the first time it is read.
        if offset == 0:
            await self.ensure_default_pipeline()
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
