"""Starts scheduled automations, resumes waits and runs anything still waiting."""

from __future__ import annotations

# Imported here, not inside the task: it also makes changes written by other
# workers (imports, AakaarIO events) start automations.
from apps.crm_api.services import automation
from shared.queue.celery_app import celery_app
from shared.queue.task_runner import run_task_coroutine


@celery_app.task(name="automations.work")
def work_task() -> int:
    return run_task_coroutine(automation.work())


__all__ = ["work_task"]
