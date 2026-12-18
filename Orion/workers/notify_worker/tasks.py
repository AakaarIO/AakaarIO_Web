"""Notification jobs.

    notify.deliver    every 20 s   send waiting emails, retry failed ones (services/notify.py)
    notify.reminders  every minute meetings starting within 15 minutes
    notify.overdue    hourly       overdue tasks, from 9 AM India time, once per due date

Each job is safe to run twice: notifications carry a dedupe key, and a claimed
email is leased, so overlapping runs never send the same email twice.
"""

from __future__ import annotations

from datetime import datetime

from shared.db.session import get_sessionmaker
from shared.queue.celery_app import celery_app
from shared.queue.task_runner import run_task_coroutine

MORNING_HOUR = 9  # overdue notices wait until the working day starts


async def _deliver() -> int:
    from apps.crm_api.services.notify import deliver_due

    return await deliver_due()


async def _reminders() -> int:
    from apps.crm_api.services.notices import meeting_reminders

    async with get_sessionmaker()() as db:
        queued = await meeting_reminders(db)
        await db.commit()
    return queued


async def _overdue() -> int:
    from apps.crm_api.services.notices import overdue_tasks
    from apps.crm_api.services.work import IST

    if datetime.now(IST).hour < MORNING_HOUR:
        return 0
    async with get_sessionmaker()() as db:
        queued = await overdue_tasks(db)
        await db.commit()
    return queued


@celery_app.task(name="notify.deliver")
def deliver_task() -> int:
    return run_task_coroutine(_deliver())


@celery_app.task(name="notify.reminders")
def reminders_task() -> int:
    return run_task_coroutine(_reminders())


@celery_app.task(name="notify.overdue")
def overdue_task() -> int:
    return run_task_coroutine(_overdue())


__all__ = ["deliver_task", "overdue_task", "reminders_task"]
