"""Retries what GitHub hasn't been told yet, and catches missed webhooks."""

from __future__ import annotations

from shared.integrations import github
from shared.queue.celery_app import celery_app
from shared.queue.task_runner import run_task_coroutine


@celery_app.task(name="github.send")
def send_task() -> int:
    from apps.crm_api.services.github_sync import send_due

    return run_task_coroutine(send_due()) if github.configured() else 0


@celery_app.task(name="github.check")
def check_task() -> int:
    from apps.crm_api.services.github_sync import check_open

    return run_task_coroutine(check_open()) if github.configured() else 0


__all__ = ["check_task", "send_task"]
