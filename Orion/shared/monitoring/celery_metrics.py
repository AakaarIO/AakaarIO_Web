"""Celery signal handlers that record task duration/count into the same
shared registry `shared.api.create_app` exposes via `/metrics` — so a
worker process that also calls `expose_worker_metrics()` (below) serves
the identical metric names an API process does, just for `orion_worker_*`
instead of `orion_http_*`.

Imported once, at worker startup (`shared/queue/celery_app.py`), not
per-task — `celery.signals` connections are process-global.
"""

from __future__ import annotations

import os
import time
from typing import Any

from celery import signals

from shared.config.settings import get_settings
from shared.monitoring.metrics import (
    REGISTRY,
    WORKER_HEALTH,
    WORKER_TASK_DURATION_SECONDS,
    WORKER_TASKS_TOTAL,
)

_task_started_at: dict[str, float] = {}


@signals.worker_process_init.connect
def _mark_worker_up(**_: Any) -> None:
    hostname = (
        os.uname().nodename if hasattr(os, "uname") else os.environ.get("COMPUTERNAME", "worker")
    )
    WORKER_HEALTH.labels(hostname=hostname).set(1)

    port = get_settings().worker_metrics_port
    if port is not None:
        expose_worker_metrics(port)


@signals.task_prerun.connect
def _record_task_start(task_id: str | None = None, **_: Any) -> None:
    if task_id is not None:
        _task_started_at[task_id] = time.monotonic()


@signals.task_postrun.connect
def _record_task_success(
    task_id: str | None = None, task: Any = None, state: str | None = None, **_: Any
) -> None:
    if task_id is None or task is None:
        return
    started = _task_started_at.pop(task_id, None)
    duration = time.monotonic() - started if started is not None else 0.0
    status = "success" if state == "SUCCESS" else "failure"
    WORKER_TASKS_TOTAL.labels(task=task.name, status=status).inc()
    WORKER_TASK_DURATION_SECONDS.labels(task=task.name).observe(duration)


@signals.task_failure.connect
def _record_task_failure(task_id: str | None = None, sender: Any = None, **_: Any) -> None:
    if sender is None:
        return
    if task_id is not None:
        _task_started_at.pop(task_id, None)
    WORKER_TASKS_TOTAL.labels(task=sender.name, status="failure").inc()


def expose_worker_metrics(port: int) -> None:
    """Starts a standalone HTTP server serving this process's registry at
    `/` (prometheus_client's own minimal server, not a FastAPI route,
    since a Celery worker is not an ASGI app) — the worker-side half of
    "a `/metrics` endpoint on each service"."""
    from prometheus_client import start_http_server

    start_http_server(port, registry=REGISTRY)


__all__ = ["expose_worker_metrics"]
