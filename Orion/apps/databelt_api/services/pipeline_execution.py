"""Triggers a pipeline run. global_rule 1: the only service allowed to
enqueue the pipeline Celery task."""

from __future__ import annotations

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from shared.db.models.run import Run
from shared.runs.service import RunService


class PipelineNotFoundError(LookupError):
    """The referenced pipeline does not exist in this workspace."""


class PipelineExecutionService:
    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID) -> None:
        self._session = session
        self._workspace_id = workspace_id
        self._runs = RunService(session, workspace_id)

    async def trigger(self, pipeline_id: uuid.UUID, *, actor_id: uuid.UUID | None) -> Run:
        # Imported here, not at module level — see the router's identical
        # note: keeps the Celery/DuckDB/connector stack out of any process
        # that never triggers a pipeline.
        from apps.databelt_api.repositories.pipeline import PipelineRepository
        from workers.pipeline_worker.tasks import run_pipeline_task

        pipeline = await PipelineRepository(self._session, self._workspace_id).get(pipeline_id)
        if pipeline is None:
            raise PipelineNotFoundError(f"pipeline {pipeline_id} not found in this workspace")

        run = await self._runs.create(
            run_type="pipeline",
            target_type="pipeline",
            target_id=str(pipeline_id),
            actor_id=actor_id,
        )

        # Commit before enqueueing, not after. The worker looks this Run up by
        # id in its own session; if the row were still inside this request's
        # open transaction, a worker that picked the message up first would
        # find nothing and return silently, leaving the Run QUEUED forever.
        # That race is invisible in production (it just looks like a stuck
        # run) and certain under `task_always_eager`, where the task body runs
        # inline on the next line.
        await self._session.commit()

        run_pipeline_task.delay(
            workspace_id=str(self._workspace_id), run_id=str(run.id), pipeline_id=str(pipeline_id)
        )
        return run


__all__ = ["PipelineExecutionService", "PipelineNotFoundError"]
