"""Saves session reports (mid-week, weekly, final) once their day is over.

Runs hourly. Saving is idempotent, and opening a session saves due reports too
(apps/crm_api/services/tracker.py), so a missed run costs nothing.
"""

from __future__ import annotations

from shared.db.session import get_sessionmaker
from shared.queue.celery_app import celery_app
from shared.queue.task_runner import run_task_coroutine


async def _save() -> int:
    from apps.crm_api.services.tracker import save_all_due

    async with get_sessionmaker()() as session:
        saved = await save_all_due(session)
        await session.commit()
        return saved


@celery_app.task(name="sessions.save_reports")
def save_reports_task() -> int:
    return run_task_coroutine(_save())


__all__ = ["save_reports_task"]
