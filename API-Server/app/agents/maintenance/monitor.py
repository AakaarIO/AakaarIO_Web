# app/agents/maintenance/monitor.py
# Agent 6 — uptime monitor for every LIVE app.
#
# Each run claims a batch of apps whose last check is older than INTERVAL
# (SKIP LOCKED on Postgres, so N workers split the fleet without overlap),
# probes them concurrently, and emits app.health_changed (IP-40) only when a
# state actually changes. Orion turns "down for > 5 minutes" into an urgent
# CRM task and signals back (see signals.py).

import asyncio
import logging
import time
import uuid
from datetime import datetime, timedelta, timezone

import httpx
from sqlmodel import Session, select

from app.models import engine
from app.models.deployment import AppHealth, Deployment, DeploymentStatus
from app.services.outbox import emit

log = logging.getLogger("aakaario.maintenance")

INTERVAL = timedelta(seconds=60)
BATCH = 500
CONCURRENCY = 50
TIMEOUT_SECONDS = 5.0
SLOW_SECONDS = 2.0
DOWN_AFTER_FAILURES = 3


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _claim_batch() -> list[tuple[str, str]]:
    cutoff = _now() - INTERVAL
    with Session(engine) as session:
        stmt = (select(Deployment)
                .where(Deployment.status == DeploymentStatus.LIVE.value)
                .where((Deployment.last_health_at.is_(None)) | (Deployment.last_health_at < cutoff))  # type: ignore[union-attr,operator]
                .order_by(Deployment.last_health_at)  # type: ignore[arg-type]
                .limit(BATCH))
        if engine.dialect.name == "postgresql":
            stmt = stmt.with_for_update(skip_locked=True)
        rows = list(session.exec(stmt))
        now = _now()
        for row in rows:
            row.last_health_at = now
            session.add(row)
        session.commit()
        return [(str(r.id), r.url or "") for r in rows if r.url]


async def _probe(client: httpx.AsyncClient, url: str) -> tuple[bool, float, int | None]:
    started = time.monotonic()
    try:
        r = await client.get(url)
        return r.status_code < 500, time.monotonic() - started, r.status_code
    except httpx.HTTPError:
        return False, time.monotonic() - started, None


def _record(dep_id: str, ok: bool, latency: float, status_code: int | None) -> None:
    with Session(engine) as session:
        dep = session.get(Deployment, uuid.UUID(dep_id))
        if dep is None:
            return
        before = dep.health
        if ok:
            dep.health_failures = 0
            dep.health = AppHealth.DEGRADED.value if latency > SLOW_SECONDS else AppHealth.UP.value
        else:
            dep.health_failures = (dep.health_failures or 0) + 1
            dep.health = (AppHealth.DOWN.value if dep.health_failures >= DOWN_AFTER_FAILURES
                          else AppHealth.DEGRADED.value)
        if dep.health != before:
            dep.health_changed_at = _now()
            # IP-40: Orion's health score; down > 5 min -> urgent task + webhook.
            emit(session, "app.health_changed", tenant_key=dep.user_id, subject=("project", dep.project_id),
                 agent=6, payload={"app": dep.app_slug, "url": dep.url, "from": before, "to": dep.health,
                                   "latency_ms": int(latency * 1000), "status_code": status_code})
        session.add(dep)
        session.commit()


async def check_all() -> int:
    batch = await asyncio.to_thread(_claim_batch)
    if not batch:
        return 0
    sem = asyncio.Semaphore(CONCURRENCY)
    async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS, follow_redirects=True,
                                 headers={"User-Agent": "AakaarIO-Maintenance/1.0"}) as client:
        async def one(dep_id: str, url: str):
            async with sem:
                ok, latency, code = await _probe(client, url)
            await asyncio.to_thread(_record, dep_id, ok, latency, code)

        await asyncio.gather(*(one(d, u) for d, u in batch))
    log.info("health-checked %d app(s)", len(batch))
    return len(batch)


async def check_user_apps(user_id: str) -> int:
    """Immediate check for one customer (used when Orion flags them)."""
    with Session(engine) as session:
        rows = list(session.exec(select(Deployment).where(Deployment.user_id == user_id)
                                 .where(Deployment.status == DeploymentStatus.LIVE.value)))
    async with httpx.AsyncClient(timeout=TIMEOUT_SECONDS, follow_redirects=True) as client:
        for dep in rows:
            if dep.url:
                ok, latency, code = await _probe(client, dep.url)
                await asyncio.to_thread(_record, str(dep.id), ok, latency, code)
    return len(rows)
