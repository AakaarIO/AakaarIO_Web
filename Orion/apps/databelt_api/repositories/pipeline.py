"""Pipeline/DagNode/DagEdge repositories. No business logic — validation
lives in the Service, which is what calls `validate_dag` before any of
these `create` calls run."""

from __future__ import annotations

import uuid
from collections.abc import Sequence

from apps.databelt_api.models.pipeline import DagEdge, DagNode, Pipeline
from shared.db.repository import WorkspaceScopedRepository


class PipelineRepository(WorkspaceScopedRepository[Pipeline]):
    model = Pipeline


class DagNodeRepository(WorkspaceScopedRepository[DagNode]):
    model = DagNode

    async def list_for_pipeline(self, pipeline_id: uuid.UUID) -> Sequence[DagNode]:
        result = await self._session.execute(
            self.scoped_select().where(DagNode.pipeline_id == pipeline_id)
        )
        return result.scalars().all()


class DagEdgeRepository(WorkspaceScopedRepository[DagEdge]):
    model = DagEdge

    async def list_for_pipeline(self, pipeline_id: uuid.UUID) -> Sequence[DagEdge]:
        result = await self._session.execute(
            self.scoped_select().where(DagEdge.pipeline_id == pipeline_id)
        )
        return result.scalars().all()


__all__ = ["DagEdgeRepository", "DagNodeRepository", "PipelineRepository"]
