"""Starts scheduled automations, resumes waits and runs anything still waiting.
Also reads the company inbox, whose new emails start automations."""

from __future__ import annotations

# Imported here, not inside the task: it also makes changes written by other
# workers (imports, AakaarIO events) start automations.
from apps.crm_api.services import automation, mail
from shared.queue.celery_app import celery_app
from shared.queue.task_runner import run_task_coroutine


@celery_app.task(name="automations.work")
def work_task() -> int:
    return run_task_coroutine(automation.work())


@celery_app.task(name="mail.sync")
def mail_sync_task() -> int:
    """Every connected mailbox that is due (services/mail.py decides how often)."""
    return run_task_coroutine(mail.sync_due())


__all__ = ["mail_sync_task", "work_task"]
