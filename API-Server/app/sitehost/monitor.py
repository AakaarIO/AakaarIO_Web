# app/sitehost/monitor.py
#
# Operations for live sites: availability monitoring, usage metering, quotas.
#
#   Health checks  every SITEHOST_MONITOR_INTERVAL seconds (default 60) each
#                  target with a live release is requested through the app's
#                  real routing (the same path visitors' requests take inside
#                  this server). Results are kept 7 days: status, response
#                  time, uptime %. A change between up and down is written to
#                  the audit trail (SITEHOST_HEALTH_DOWN / _UP) — the alert
#                  feed the UI shows.
#   Usage          SitesMiddleware counts requests and bytes per target in
#                  memory (record()); flush() adds them to per-day rows.
#   Quotas         deployments per day and stored release bytes per account
#                  (SITEHOST_MAX_DEPLOYS_PER_DAY, SITEHOST_MAX_STORAGE_MB),
#                  enforced when a deployment is created.
#
# What this doesn't see: problems outside this server (DNS, a proxy or CDN in
# front of it). Point an external uptime service at the public URL for that.

from __future__ import annotations

import asyncio
import logging
import os
import threading
import time
from collections import defaultdict
from datetime import timedelta
from typing import Optional

import httpx
from sqlmodel import Session, select

from app.sitehost.models import ENVIRONMENTS, Deployment, DeployStatus, DeployTarget, HealthCheck, UsageDay, iso, utcnow
from app.sitehost.runtime import ctx

log = logging.getLogger("aakaario.sitehost.monitor")

KEEP_DAYS = 7


def interval() -> float:
    return max(10.0, float(os.getenv("SITEHOST_MONITOR_INTERVAL") or 60))


def _session() -> Session:
    return Session(ctx.engine)


# ── health ───────────────────────────────────────────────────────────────────
async def _probe(host: str) -> tuple[bool, Optional[int], int, Optional[str]]:
    started = time.perf_counter()
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=ctx.asgi_app), base_url=f"http://{host}", timeout=15.0) as client:
            r = await client.get("/")
        ms = int((time.perf_counter() - started) * 1000)
        ok = r.status_code == 200 and "text/html" in r.headers.get("content-type", "")
        return ok, r.status_code, ms, None if ok else f"GET / returned {r.status_code}"
    except Exception as e:  # noqa: BLE001
        return False, None, int((time.perf_counter() - started) * 1000), f"{type(e).__name__}: {e}"[:200]


def check_target(target_id: str) -> Optional[dict]:
    """Probe one target's live release and record the result (None if nothing is live)."""
    if ctx.asgi_app is None:
        return None
    with _session() as s:
        t = s.get(DeployTarget, target_id)
        if not t or not t.active_deployment_id:
            return None
        slug, owner, project, env, name = t.slug, t.owner_uid, t.project_id, t.env, t.name
        prev = s.exec(select(HealthCheck).where(HealthCheck.target_id == target_id).order_by(HealthCheck.checked_at.desc())).first()  # type: ignore[attr-defined]
        was_ok = prev.ok if prev else None
    ok, code, ms, err = asyncio.run(_probe(f"{slug}.{ctx.sites_domain}"))
    changed = was_ok is not None and was_ok != ok
    with _session() as s:
        row = HealthCheck(target_id=target_id, ok=ok, status_code=code, ms=ms, error=err)
        s.add(row)
        if changed:
            from app.services import events

            events.app_health_changed(s, owner, target_id=target_id, app=name or slug, up=ok, url=ctx.site_url(slug) or "")
        s.commit()
        s.refresh(row)
        out = _check_public(row)
    if changed:
        _alert(owner, project, env, ok, err)
    return out


def _alert(owner: str, project_id: str, env: str, ok: bool, err: Optional[str]) -> None:
    try:
        from app.services.audit_service import AuditService

        AuditService(ctx.engine).log(
            "SITEHOST_HEALTH_UP" if ok else "SITEHOST_HEALTH_DOWN", project_id=project_id, actor_type="SYSTEM",
            payload={"owner": owner, "env": env, "error": err},
        )
    except Exception:  # noqa: BLE001
        log.exception("could not record a health alert")


def _check_public(c: HealthCheck) -> dict:
    return {"ok": c.ok, "status_code": c.status_code, "ms": c.ms, "error": c.error, "checked_at": iso(c.checked_at)}


def check_all() -> int:
    with _session() as s:
        ids = [t.id for t in s.exec(select(DeployTarget).where(DeployTarget.active_deployment_id.is_not(None))).all()]  # type: ignore[union-attr]
    for tid in ids:
        try:
            check_target(tid)
        except Exception:  # noqa: BLE001
            log.exception("health check of %s failed", tid)
    with _session() as s:  # keep a week
        old = s.exec(select(HealthCheck).where(HealthCheck.checked_at < utcnow() - timedelta(days=KEEP_DAYS))).all()
        for o in old:
            s.delete(o)
        s.commit()
    return len(ids)


def summary(owner: str, project_id: str) -> dict:
    """Per environment: up/down, uptime and response time over 24 h, recent checks."""
    since = utcnow() - timedelta(hours=24)
    out = {}
    with _session() as s:
        targets = s.exec(select(DeployTarget).where(DeployTarget.owner_uid == owner, DeployTarget.project_id == project_id)).all()
        for t in targets:
            checks = s.exec(select(HealthCheck).where(HealthCheck.target_id == t.id).order_by(HealthCheck.checked_at.desc()).limit(300)).all()  # type: ignore[attr-defined]
            day = [c for c in checks if (c.checked_at.replace(tzinfo=since.tzinfo) if c.checked_at.tzinfo is None else c.checked_at) >= since]
            ok_ms = [c.ms for c in day if c.ok]
            out[t.env] = {
                "live": bool(t.active_deployment_id),
                "status": "unknown" if not checks or not t.active_deployment_id else ("up" if checks[0].ok else "down"),
                "last": _check_public(checks[0]) if checks else None,
                "uptime_24h": round(100 * sum(c.ok for c in day) / len(day), 2) if day else None,
                "avg_ms_24h": round(sum(ok_ms) / len(ok_ms)) if ok_ms else None,
                "checks_24h": len(day),
                "recent": [_check_public(c) for c in checks[:40]][::-1],
            }
    return {"environments": {e: out[e] for e in ENVIRONMENTS if e in out}, "interval_s": interval()}


# ── usage ────────────────────────────────────────────────────────────────────
_counts: dict[str, list[int]] = defaultdict(lambda: [0, 0])
_lock = threading.Lock()


def record(target_id: str, nbytes: int) -> None:
    with _lock:
        c = _counts[target_id]
        c[0] += 1
        c[1] += max(0, nbytes)


def flush() -> int:
    with _lock:
        pending = dict(_counts)
        _counts.clear()
    if not pending:
        return 0
    day = utcnow().strftime("%Y-%m-%d")
    with _session() as s:
        for tid, (reqs, nbytes) in pending.items():
            row = s.exec(select(UsageDay).where(UsageDay.target_id == tid, UsageDay.day == day)).first()
            row = row or UsageDay(target_id=tid, day=day)
            row.requests += reqs
            row.bytes += nbytes
            s.add(row)
        s.commit()
    return len(pending)


def usage(owner: str) -> dict:
    flush()
    now = utcnow()
    since_30 = (now - timedelta(days=30)).strftime("%Y-%m-%d")
    with _session() as s:
        targets = {t.id: t for t in s.exec(select(DeployTarget).where(DeployTarget.owner_uid == owner)).all()}
        deps = s.exec(select(Deployment).where(Deployment.owner_uid == owner)).all()
        rows = s.exec(select(UsageDay).where(UsageDay.target_id.in_(list(targets) or [""]), UsageDay.day >= since_30)).all()  # type: ignore[attr-defined]

    def aware(dt):
        return dt.replace(tzinfo=now.tzinfo) if dt is not None and dt.tzinfo is None else dt

    day_ago = now - timedelta(hours=24)
    build_s = sum(
        (aware(d.finished_at) - aware(d.started_at)).total_seconds()
        for d in deps if d.mode == "build" and d.started_at and d.finished_at and aware(d.created_at) >= now - timedelta(days=30)
    )
    stored = sum(d.total_bytes for d in deps if d.status in (DeployStatus.LIVE.value, DeployStatus.SUPERSEDED.value))
    per_project: dict[str, dict] = {}
    for r in rows:
        t = targets.get(r.target_id)
        if not t:
            continue
        p = per_project.setdefault(t.project_id, {"project_id": t.project_id, "name": t.name or t.project_id, "requests": 0, "bytes": 0})
        p["requests"] += r.requests
        p["bytes"] += r.bytes
    return {
        "deployments_24h": sum(1 for d in deps if aware(d.created_at) >= day_ago),
        "build_minutes_30d": round(build_s / 60, 1),
        "storage_bytes": stored,
        "requests_30d": sum(r.requests for r in rows),
        "bytes_30d": sum(r.bytes for r in rows),
        "projects": sorted(per_project.values(), key=lambda p: -p["requests"]),
        "limits": limits(),
    }


def limits() -> dict:
    return {
        "deployments_per_day": int(os.getenv("SITEHOST_MAX_DEPLOYS_PER_DAY") or 300),
        "storage_mb": int(os.getenv("SITEHOST_MAX_STORAGE_MB") or 2048),
    }


def check_quota(owner: str, incoming_bytes: int) -> Optional[tuple[str, str]]:
    """(code, message) when a new deployment would exceed the account's limits, else None."""
    lim = limits()
    now = utcnow()
    with _session() as s:
        deps = s.exec(select(Deployment).where(Deployment.owner_uid == owner)).all()
    recent = sum(1 for d in deps if (d.created_at.replace(tzinfo=now.tzinfo) if d.created_at.tzinfo is None else d.created_at) >= now - timedelta(hours=24))
    if recent >= lim["deployments_per_day"]:
        return "QUOTA_DEPLOYMENTS", f"You've reached {lim['deployments_per_day']} deployments in the last 24 hours. Try again later."
    stored = sum(d.total_bytes for d in deps if d.status in (DeployStatus.LIVE.value, DeployStatus.SUPERSEDED.value))
    if stored + incoming_bytes > lim["storage_mb"] * 1024 * 1024:
        return "QUOTA_STORAGE", f"Your stored releases would exceed {lim['storage_mb']} MB. Remove old projects or releases first."
    return None


# ── the loop (API process when inline, the worker process when external) ───
def loop(stop: threading.Event, every: Optional[float] = None) -> None:
    every = every or interval()
    while not stop.wait(min(every, 30) if not _counts else 5):
        try:
            flush()
        except Exception:  # noqa: BLE001
            log.exception("usage flush failed")
        if time.monotonic() - getattr(loop, "_last", 0) >= every:
            loop._last = time.monotonic()  # type: ignore[attr-defined]
            try:
                check_all()
            except Exception:  # noqa: BLE001
                log.exception("health round failed")
