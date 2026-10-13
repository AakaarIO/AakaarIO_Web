# app/sitehost/worker.py
#
# The deployment worker as its own process — the API only records jobs.
#
#     python -m app.sitehost.worker [--concurrency 2] [--poll 1.0]
#
# With SITEHOST_WORKER=external the API never runs a build: a deployment (or a
# rollback) is a row in the database with status QUEUED (ROLLING_BACK), and
# one or more workers — on this machine or others sharing the database —
# claim rows with a LEASE:
#
#   claim     one atomic UPDATE … WHERE lease is free, so two workers can
#             never take the same job; at most one release per environment
#             runs at a time (a target with a leased job in progress is
#             skipped)
#   heartbeat while working, the worker renews its leases (every lease/3 s)
#   reap      a lease that ran out means its worker died: a job that never
#             started is simply claimed again (up to MAX_ATTEMPTS); one that
#             was mid-build is FAILED with WORKER_LOST (its live site was never
#             touched); an interrupted rollback goes back to SUPERSEDED
#   shutdown  SIGINT/SIGTERM: stop claiming, finish the jobs in hand, exit
#
# The same process runs the health monitor (monitor.py) and flushes usage
# counters. With SITEHOST_WORKER=inline (default) the API process runs jobs on
# threads instead (engine.Worker) — fine for one machine and for development.

from __future__ import annotations

import argparse
import logging
import os
import signal
import socket
import threading
import time
from datetime import timedelta
from typing import Optional

from sqlalchemy import or_, update
from sqlmodel import Session, select

from app.sitehost.models import Deployment, DeployStatus, utcnow
from app.sitehost.runtime import ctx

log = logging.getLogger("aakaario.sitehost.worker")

LEASE_S = 60
MAX_ATTEMPTS = 3
RUNNING = (DeployStatus.BUILDING.value, DeployStatus.VERIFYING.value, DeployStatus.ROLLING_BACK.value)


def mode() -> str:
    return (os.getenv("SITEHOST_WORKER") or "inline").strip().lower()


def _session() -> Session:
    return Session(ctx.engine)


def claim(worker_id: str, lease_s: int = LEASE_S) -> Optional[tuple[str, str]]:
    """Take the oldest claimable job. Returns ("deploy" | "rollback", id) or None."""
    now = utcnow()
    with _session() as s:
        waiting = s.exec(
            select(Deployment)
            .where(Deployment.status.in_([DeployStatus.QUEUED.value, DeployStatus.ROLLING_BACK.value]))  # type: ignore[attr-defined]
            .where(or_(Deployment.lease_until.is_(None), Deployment.lease_until < now))  # type: ignore[union-attr]
            .order_by(Deployment.created_at)  # type: ignore[arg-type]
            .limit(20)
        ).all()
        # An environment is busy while another of its jobs holds a live lease
        # (claimed but not started counts) or is building / verifying. (A
        # waiting rollback is itself ROLLING_BACK, so it doesn't count.)
        active = s.exec(
            select(Deployment).where(or_(Deployment.lease_until > now, Deployment.status.in_([DeployStatus.BUILDING.value, DeployStatus.VERIFYING.value])))  # type: ignore[attr-defined,operator]
        ).all()
        for d in waiting:
            if any(a.target_id == d.target_id and a.id != d.id for a in active):
                continue  # one release at a time per environment
            res = s.execute(
                update(Deployment)
                .where(Deployment.id == d.id, Deployment.status == d.status)
                .where(or_(Deployment.lease_until.is_(None), Deployment.lease_until < now))  # type: ignore[union-attr]
                .values(lease_owner=worker_id, lease_until=now + timedelta(seconds=lease_s), attempts=Deployment.attempts + 1)
            )
            s.commit()
            if res.rowcount == 1:
                return ("rollback" if d.status == DeployStatus.ROLLING_BACK.value else "deploy", d.id)
    return None


def renew(worker_id: str, dep_ids: list[str], lease_s: int = LEASE_S) -> None:
    if not dep_ids:
        return
    with _session() as s:
        s.execute(
            update(Deployment)
            .where(Deployment.id.in_(dep_ids), Deployment.lease_owner == worker_id)  # type: ignore[attr-defined]
            .values(lease_until=utcnow() + timedelta(seconds=lease_s))
        )
        s.commit()


def release(worker_id: str, dep_id: str) -> None:
    with _session() as s:
        s.execute(update(Deployment).where(Deployment.id == dep_id, Deployment.lease_owner == worker_id).values(lease_owner=None, lease_until=None))
        s.commit()


def reap() -> dict:
    """Deal with jobs whose worker's lease ran out."""
    from app.sitehost import engine

    now = utcnow()
    counts = {"failed": 0, "retry": 0, "restored": 0}
    with _session() as s:
        stale = s.exec(
            select(Deployment).where(Deployment.lease_until.is_not(None), Deployment.lease_until < now)  # type: ignore[union-attr]
        ).all()
        stale = [Deployment.model_validate(d.model_dump()) for d in stale]
    for d in stale:
        st = DeployStatus(d.status)
        logger = engine.Logger(d.id)
        if st is DeployStatus.QUEUED:
            if d.attempts >= MAX_ATTEMPTS:
                logger("system", f"✗ Gave up after {d.attempts} attempts — the worker kept stopping before it started.")
                engine._set_status(d.id, DeployStatus.FAILED, error_code="WORKER_LOST", error_message="Workers kept stopping before this deployment started. Please deploy again.", finished_at=utcnow(), lease_owner=None, lease_until=None)
                engine._cleanup(d.id, keep_artifact=False)
                counts["failed"] += 1
            else:
                logger("system", "The worker stopped before starting — queued again.")
                release(d.lease_owner or "", d.id)
                counts["retry"] += 1
        elif st is DeployStatus.ROLLING_BACK:
            logger("system", "The worker stopped during the rollback — the live site was not changed.")
            engine._set_status(d.id, DeployStatus.SUPERSEDED, error_code="WORKER_LOST", error_message="The worker stopped during the rollback; the live site wasn't changed.", lease_owner=None, lease_until=None)
            counts["restored"] += 1
        elif st in (DeployStatus.BUILDING, DeployStatus.VERIFYING):
            logger("system", "✗ The worker running this deployment stopped. Nothing was published — please deploy again.")
            engine._set_status(d.id, DeployStatus.FAILED, error_code="WORKER_LOST", error_message="The worker running this deployment stopped. Nothing was published — please deploy again.", finished_at=utcnow(), lease_owner=None, lease_until=None)
            engine._cleanup(d.id, keep_artifact=False)
            counts["failed"] += 1
        else:  # finished, but the lease wasn't cleared
            release(d.lease_owner or "", d.id)
    return counts


def run_job(worker_id: str, job: tuple[str, str]) -> None:
    from app.sitehost import engine

    kind, dep_id = job
    try:
        (engine.run_deploy if kind == "deploy" else engine.run_rollback)(dep_id)
    except Exception:  # noqa: BLE001 — run_* never raise, but a worker must outlive anything
        log.exception("job %s crashed", job)
    finally:
        release(worker_id, dep_id)


class LeaseWorker:
    """Claims jobs from the database and runs up to `concurrency` at once."""

    def __init__(self, concurrency: int = 2, poll: float = 1.0, lease_s: int = LEASE_S, worker_id: Optional[str] = None):
        self.id = worker_id or f"{socket.gethostname()}:{os.getpid()}"
        self.concurrency, self.poll, self.lease_s = max(1, concurrency), poll, lease_s
        self.stop = threading.Event()
        self._held: dict[str, threading.Thread] = {}
        self._guard = threading.Lock()

    def _heartbeat(self) -> None:
        while not self.stop.wait(self.lease_s / 3):
            with self._guard:
                ids = list(self._held)
            try:
                renew(self.id, ids, self.lease_s)
            except Exception:  # noqa: BLE001
                log.exception("lease renewal failed")
        # final renewal so jobs finishing during shutdown keep their lease
        with self._guard:
            ids = list(self._held)
        renew(self.id, ids, self.lease_s)

    def _start(self, job: tuple[str, str]) -> None:
        def body():
            try:
                run_job(self.id, job)
            finally:
                with self._guard:
                    self._held.pop(job[1], None)

        t = threading.Thread(target=body, name=f"job-{job[1][:8]}", daemon=True)
        with self._guard:
            self._held[job[1]] = t
        t.start()

    def tick(self) -> int:
        """One scheduling round: reap, then claim while there's capacity. Returns jobs started."""
        reap()
        started = 0
        while not self.stop.is_set():
            with self._guard:
                if len(self._held) >= self.concurrency:
                    break
            job = claim(self.id, self.lease_s)
            if not job:
                break
            self._start(job)
            started += 1
        return started

    def run_forever(self) -> None:
        hb = threading.Thread(target=self._heartbeat, name="lease-heartbeat", daemon=True)
        hb.start()
        log.info("worker %s: up to %d jobs at once", self.id, self.concurrency)
        while not self.stop.is_set():
            try:
                self.tick()
            except Exception:  # noqa: BLE001
                log.exception("scheduling round failed")
            self.stop.wait(self.poll)
        log.info("worker %s: finishing %d job(s) before exiting", self.id, len(self._held))
        for t in list(self._held.values()):
            t.join()

    def wait_idle(self, timeout: float = 30) -> None:
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            with self._guard:
                if not self._held:
                    return
            time.sleep(0.02)


def main() -> None:
    parser = argparse.ArgumentParser(description="Site Host deployment worker")
    parser.add_argument("--concurrency", type=int, default=int(os.getenv("SITEHOST_WORKER_CONCURRENCY") or 2))
    parser.add_argument("--poll", type=float, default=1.0)
    parser.add_argument("--no-monitor", action="store_true", help="don't run health checks in this worker")
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

    # Verification and health checks go through the real app's routing.
    from app.cai import app as asgi_app  # noqa: PLC0415
    from app.sitehost import models  # noqa: PLC0415

    ctx.asgi_app = asgi_app
    added = models.migrate(ctx.engine)
    if added:
        log.info("database: added columns %s", ", ".join(added))

    worker = LeaseWorker(concurrency=args.concurrency, poll=args.poll)

    def _stop(*_):
        log.info("stopping: no new jobs will be claimed")
        worker.stop.set()

    signal.signal(signal.SIGINT, _stop)
    signal.signal(signal.SIGTERM, _stop)

    if not args.no_monitor:
        from app.sitehost import monitor  # noqa: PLC0415

        threading.Thread(target=monitor.loop, args=(worker.stop,), name="health-monitor", daemon=True).start()
    worker.run_forever()


if __name__ == "__main__":
    main()
