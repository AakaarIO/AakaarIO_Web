"""Ingestion trigger service.

global_rule 1: services are the only layer permitted to enqueue Celery jobs
— this is that layer for ingestion. The router never imports Celery or the
task module directly.

global_rule 5: creating the Run here, in QUEUED, before the task is even
enqueued, is what lets the polling endpoint observe QUEUED as a real state a
caller can see, not just an implementation detail the worker skips past.
"""

from __future__ import annotations

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from shared.db.models.run import Run
from shared.runs.service import RunService


class SourceNotFoundError(LookupError):
    """The referenced data source does not exist in this workspace."""


class IngestionService:
    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID) -> None:
        self._session = session
        self._workspace_id = workspace_id
        self._runs = RunService(session, workspace_id)

    async def trigger(
        self,
        *,
        source_id: uuid.UUID,
        chunk_size: int,
        actor_id: uuid.UUID | None,
    ) -> Run:
        # Imported here rather than at module level: importing the task
        # module pulls in the Celery app and (transitively) the connector
        # factory's boto3/psycopg/pyarrow dependencies, which the CRM API
        # process — which never calls this service — has no reason to load.
        from apps.databelt_api.repositories.data_source import DataSourceRepository
        from workers.ingestion_worker.tasks import run_ingestion_task

        source = await DataSourceRepository(self._session, self._workspace_id).get(source_id)
        if source is None:
            raise SourceNotFoundError(f"data source {source_id} not found in this workspace")

        run = await self._runs.create(
            run_type="ingestion",
            target_type="data_source",
            target_id=str(source_id),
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

        run_ingestion_task.delay(
            workspace_id=str(self._workspace_id),
            run_id=str(run.id),
            source_id=str(source_id),
            chunk_size=chunk_size,
        )
        return run


__all__ = ["IngestionService", "SourceNotFoundError"]
