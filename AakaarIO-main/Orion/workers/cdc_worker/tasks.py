"""The Celery task boundary around `CdcProducerService.poll` — same
engine/task split as every worker in this project: the diffing itself
(`apps.databelt_api.cdc.diff.capture_changes`) is pure and tested without
any of this.
"""

from __future__ import annotations

import uuid

from shared.db.session import get_sessionmaker
from shared.queue.celery_app import celery_app
from shared.queue.task_runner import run_task_coroutine
from shared.streaming.factory import build_broker


async def _poll(*, workspace_id: uuid.UUID, table_name: str, key_column: str) -> int:
    from apps.databelt_api.services.cdc import CdcProducerService

    session_factory = get_sessionmaker()
    async with session_factory() as session:
        service = CdcProducerService(session, workspace_id, broker=build_broker())
        count = await service.poll(table_name, key_column=key_column)
        await session.commit()
        return count


@celery_app.task(name="cdc.poll")
def cdc_poll_task(*, workspace_id: str, table_name: str, key_column: str) -> dict[str, int]:
    count = run_task_coroutine(
        _poll(workspace_id=uuid.UUID(workspace_id), table_name=table_name, key_column=key_column)
    )
    return {"events_published": count}


__all__ = ["cdc_poll_task"]
