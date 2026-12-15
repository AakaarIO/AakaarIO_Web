# app/ace/jobs.py
# Recovery and reconciliation, on the codebase's in-process pattern (a daemon
# thread doing idempotent DB sweeps; safe with several workers, because every
# money step is keyed and settlement starts with an atomic status flip).
#
# A stale reservation is never released just because it's old: the sweep first
# looks at what the task is actually doing.
#   SETTLING too long          → re-run the (idempotent) settlement
#   Boss run task              → follow the run: settle if it finished, keep
#                                holding while it waits for the user
#   request task, no heartbeat → the process died mid-request: settle the
#                                usage recorded so far under the platform-failure rule
#   PAUSED (budget approval)   → held up to PAUSE_HOLD, then settled as cancelled

from __future__ import annotations

import logging
import os
import threading
from datetime import timedelta

from sqlmodel import select

from . import engine, reports
from .db import session
from .models import Task, TaskStatus, now

log = logging.getLogger("aakaario.ace.jobs")

INTERVAL_S = int(os.getenv("ACE_JOB_INTERVAL_S") or 60)
SETTLING_STALE = timedelta(minutes=2)
PAUSE_HOLD = timedelta(days=7)


def _stale_after(t: Task) -> timedelta:
    from . import config

    with session() as s:
        try:
            return timedelta(minutes=config.policy_by_version(s, t.policy_version).reservation_ttl_minutes)
        except Exception:  # noqa: BLE001
            return timedelta(minutes=30)


def recover_once() -> dict:
    done = {"resettled": 0, "boss_settled": 0, "request_settled": 0, "paused_expired": 0, "kept": 0}
    n = now()
    with session() as s:
        settling = s.exec(select(Task).where(Task.status == TaskStatus.SETTLING, Task.updated_at < n - SETTLING_STALE)).all()
        open_ = s.exec(select(Task).where(Task.status.in_(TaskStatus.OPEN))).all()  # type: ignore[attr-defined]
    for t in settling:
        try:
            engine.retry_settlement(t.id)
            done["resettled"] += 1
        except Exception:  # noqa: BLE001
            log.exception("ACE: re-settlement of %s failed", t.id)
    for t in open_:
        last = t.heartbeat_at or t.started_at or t.created_at
        try:
            if t.action == "boss.run":
                done[_follow_boss(t)] += 1
            elif t.action == "maintenance.bolt":
                done[_follow_maintenance(t)] += 1
            elif t.status == TaskStatus.PAUSED:
                if last < n - PAUSE_HOLD:
                    engine.finish(t.id, "user_cancel", "Budget approval never came")
                    done["paused_expired"] += 1
                else:
                    done["kept"] += 1
            elif last < n - _stale_after(t):
                engine.finish(t.id, "platform_failure", "No activity: the request's worker stopped")
                done["request_settled"] += 1
            else:
                done["kept"] += 1
        except Exception:  # noqa: BLE001
            log.exception("ACE: recovery of %s failed", t.id)
    return done


def _follow_boss(t: Task) -> str:
    from app.agents.boss import workflow

    run_id = (t.idempotency_key or "").split(":", 1)[-1]
    try:
        run = workflow.get(run_id)
    except Exception:  # noqa: BLE001 — the run was never created (or is gone)
        if t.created_at < now() - timedelta(minutes=5):
            engine.finish(t.id, "platform_failure", "The build was never created")
            return "boss_settled"
        return "kept"
    if run.status in workflow.TERMINAL:
        workflow._settle_credits(run, (run.transitions or [{}])[-1].get("why", "") if run.transitions else "")
        return "boss_settled"
    return "kept"   # running, blocked on the user, or awaiting release: the reservation stays


def _follow_maintenance(t: Task) -> str:
    """A maintenance job waits on people (approve the approach, publish), so its
    hold isn't stale just because it's quiet: settle only once the job ended."""
    from app.maintenance import credits, tasks as mtasks

    task_id = (t.idempotency_key or "").split(":", 1)[-1]
    try:
        job = mtasks.get(task_id)
    except Exception:  # noqa: BLE001
        job = None
    if job is None:
        if t.created_at < now() - timedelta(minutes=5):
            engine.finish(t.id, "platform_failure", "The maintenance job was never created")
            return "request_settled"
        return "kept"
    if job.status in mtasks.TERMINAL:
        credits.settle(job.id, job.status, "settled by recovery")
        return "request_settled"
    return "kept"


def reconcile_once() -> dict:
    out = reports.reconciliation()
    if out["wallet_mismatches"]:
        log.error("ACE: %d wallet(s) disagree with the ledger: %s", len(out["wallet_mismatches"]), out["wallet_mismatches"][:5])
    return out


def loop(stop: threading.Event) -> None:
    ticks = 0
    while not stop.wait(INTERVAL_S):
        try:
            recover_once()
            ticks += 1
            if ticks % 60 == 0:
                reconcile_once()
        except Exception:  # noqa: BLE001 — never let the loop die
            log.exception("ACE job loop iteration failed")


def install(app) -> None:
    if (os.getenv("ACE_JOBS") or "on").lower() in ("0", "off", "false") or os.getenv("ENVIRONMENT") == "test":
        return
    stop = threading.Event()

    @app.on_event("startup")
    def _start() -> None:  # pragma: no cover - process lifecycle
        threading.Thread(target=loop, args=(stop,), name="ace-jobs", daemon=True).start()

    @app.on_event("shutdown")
    def _stop() -> None:  # pragma: no cover
        stop.set()
