"""Celery application shared by every worker.

Phase 1 ships the wiring only — no tasks are registered yet. Later phases add
ingestion/pipeline/quality workers under `workers/`.

global_rule 7: user-submitted SQL/Python/Polars/dbt runs in a worker started
from this app, never inside a FastAPI process. `task_always_eager` therefore
exists strictly for tests and is refused in production.
"""

from __future__ import annotations

from celery import Celery
from celery.signals import worker_init, worker_process_init

import shared.monitoring.celery_metrics  # noqa: F401
from shared.config.settings import get_settings
from shared.db.session import disable_pooling

# The import above registers the task-duration/count Prometheus signal
# handlers exactly once, for every process that imports this module —
# connecting a signal handler is cheap and no-ops until a task actually
# runs, so this is safe to do unconditionally rather than only inside an
# actual worker process.


def create_celery_app() -> Celery:
    settings = get_settings()

    if settings.celery_task_always_eager and settings.is_production:
        # Eager mode would execute user code inside the web process.
        raise RuntimeError("celery_task_always_eager must never be enabled in production")

    app = Celery(
        "orion",
        broker=settings.redis_url,
        backend=settings.redis_url,
        # `celery -A shared.queue.celery_app:celery_app worker` otherwise
        # starts with no tasks registered — Celery's loader only imports
        # `include` modules when a worker/beat process actually starts, not
        # at ordinary `import shared.queue.celery_app`, so this does not
        # pull duckdb/pyarrow/deltalake into the FastAPI processes that
        # already import this module for `.delay()` calls.
        include=[
            "workers.ingestion_worker.tasks",
            "workers.pipeline_worker.tasks",
            "workers.optimize_worker.tasks",
            "workers.cdc_worker.tasks",
            "workers.streaming_worker.tasks",
            "workers.webhook_worker.tasks",
            "workers.crm_mapping_worker.tasks",
            "workers.session_worker.tasks",
            "workers.vault_worker.tasks",
            "workers.automation_worker.tasks",
            "workers.github_worker.tasks",
            "workers.notify_worker.tasks",
        ],
    )
    app.conf.update(
        task_always_eager=settings.celery_task_always_eager,
        task_eager_propagates=settings.celery_task_always_eager,
        task_acks_late=True,
        # A worker that dies mid-task should not silently lose it.
        task_reject_on_worker_lost=True,
        worker_prefetch_multiplier=1,
        # Celery's default is to take over the root logger, removing whatever
        # handlers the host process installed. That is wrong wherever Celery
        # is embedded rather than owning the process — the API in eager/dev
        # mode, and pytest, whose log capture simply disappears. Workers still
        # get their own `--loglevel` handling; only the root hijack is off.
        worker_hijack_root_logger=False,
        task_serializer="json",
        result_serializer="json",
        accept_content=["json"],
        timezone="UTC",
        enable_utc=True,
        # Phase 6: Celery Beat-scheduled small-file compaction, run daily
        # against every dataset with at least one Bronze/Silver/Gold Delta
        # table. `beat_schedule` is inert unless a `celery beat` process is
        # also run (`make worker-beat`) — registering it here does not, by
        # itself, start a scheduler.
        # Integration queues are isolated so a slow lakehouse/embedding job can
        # never delay a CRM update (docs/AAKAARIO_INTEGRATION.md §7.2).
        task_routes={
            "ingest.map_events": {"queue": "ingest.crm"},
            "ingest.sweep": {"queue": "ingest.crm"},
            "webhook.deliver": {"queue": "webhooks"},
        },
        beat_schedule={
            "ingest-sweep": {"task": "ingest.sweep", "schedule": 60.0},
            "session-reports": {"task": "sessions.save_reports", "schedule": 60 * 60},
            "automations": {"task": "automations.work", "schedule": 30},
            "mail-sync": {"task": "mail.sync", "schedule": 60},
            "github-send": {"task": "github.send", "schedule": 60},
            "github-check": {"task": "github.check", "schedule": 60 * 60},
            "github-track": {"task": "github.track", "schedule": 15 * 60},
            "vault-purge": {"task": "vault.purge", "schedule": 24 * 60 * 60},
            "notify-deliver": {"task": "notify.deliver", "schedule": 20},
            "notify-reminders": {"task": "notify.reminders", "schedule": 60},
            "notify-overdue": {"task": "notify.overdue", "schedule": 60 * 60},
            "lakehouse-compaction-sweep": {
                "task": "optimize.compact_all",
                "schedule": 24 * 60 * 60,
            },
        },
    )
    return app


celery_app = create_celery_app()


@worker_process_init.connect
def _use_null_pool(**_: object) -> None:
    """Worker processes must not pool DB connections across event loops.

    Fires once per forked worker process (and, under the solo/threads pools,
    once per worker) before any task runs — see `shared.db.session
    .disable_pooling` for why this is required rather than an optimisation.
    """
    disable_pooling()


@worker_init.connect
def _use_null_pool_in_main(**_: object) -> None:
    """The same, for the worker's own main process: Beat-scheduled tasks and
    the solo pool execute there rather than in a forked child."""
    disable_pooling()


__all__ = ["celery_app", "create_celery_app"]
