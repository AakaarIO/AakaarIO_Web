"""Removes vault files for good 30 days after they were deleted."""

from __future__ import annotations

from shared.db.session import get_sessionmaker
from shared.queue.celery_app import celery_app
from shared.queue.task_runner import run_task_coroutine


async def _purge() -> int:
    from apps.crm_api.services.vault import purge

    async with get_sessionmaker()() as session:
        gone = await purge(session)
        await session.commit()
        return gone


@celery_app.task(name="vault.purge")
def purge_task() -> int:
    return run_task_coroutine(_purge())


__all__ = ["purge_task"]
