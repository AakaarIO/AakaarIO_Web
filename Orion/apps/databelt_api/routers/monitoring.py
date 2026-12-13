"""Monitoring — measured health, metrics, events and active issues.

    GET /api/v1/monitoring/health              each dependency checked now, with latency and timestamp
    GET /api/v1/monitoring/metrics?hours=24    runs, queries, commits (from the database) + this API's request stats
    GET /api/v1/monitoring/issues              problems derived from current state (failed runs, failing checks …)

Nothing here is estimated. A dependency that isn't configured is reported
as "unconfigured", never as healthy; one that can't be reached is "down".
Request statistics come from this process's Prometheus registry and say
since when. Alert rules / paging are not part of ORION yet — `issues` is a
derived view, labelled as such, not an alerting system.
"""

from __future__ import annotations

import os
import socket
import statistics
import time
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from apps.databelt_api.models.data_platform import LakehouseCommit, WarehouseQuery
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.config.settings import get_settings
from shared.db.models.integration_connection import IntegrationConnection
from shared.db.models.run import Run
from shared.db.models.webhook import WebhookSubscription
from shared.db.session import get_session
from shared.monitoring.metrics import HTTP_REQUEST_DURATION_SECONDS, HTTP_REQUESTS_TOTAL

router = APIRouter(prefix="/api/v1/monitoring", tags=["monitoring"])
Read = Annotated[Principal, Depends(require_permission("runs", "read"))]
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
PROCESS_STARTED = datetime.now(UTC)


def _now() -> str:
    return datetime.now(UTC).isoformat()


def _check(name: str, kind: str, status: str, started: float, detail: str, **extra: Any) -> dict[str, Any]:
    return {"name": name, "kind": kind, "status": status, "latency_ms": round((time.perf_counter() - started) * 1000, 1),
            "detail": detail, "checked_at": _now(), **extra}


def _tcp(url: str, default_port: int) -> tuple[bool, str]:
    parts = urlsplit(url)
    host, port = parts.hostname, parts.port or default_port
    if not host:
        return False, "no host in URL"
    try:
        with socket.create_connection((host, port), timeout=1.5):
            return True, f"{host}:{port} accepts connections"
    except OSError as exc:
        return False, f"{host}:{port} unreachable ({exc.__class__.__name__})"


def _storage_probe() -> tuple[str, str]:
    base = get_settings().lakehouse_base_uri.rstrip("/")
    if "://" in base:
        return "unknown", f"object store ({base.split('://')[0]}) — not probed from the API"
    try:
        os.makedirs(base, exist_ok=True)
        probe = os.path.join(base, f".probe-{uuid.uuid4().hex}")
        with open(probe, "w", encoding="utf-8") as f:
            f.write("ok")
        os.remove(probe)
        return "ok", f"{base} writable"
    except OSError as exc:
        return "down", f"{base} not writable ({exc.__class__.__name__})"


def _warehouse_probe(workspace_id: uuid.UUID) -> tuple[str, str]:
    from apps.databelt_api.warehouse.factory import open_warehouse

    with open_warehouse(workspace_id, read_only=True) as wh:
        wh.execute_user_query("SELECT 1", timeout_s=5, max_rows=1)
    return "ok", "read-only query answered"


@router.get("/health")
async def health(db: Db, principal: Read) -> dict[str, Any]:
    settings = get_settings()
    checks: list[dict[str, Any]] = []

    t = time.perf_counter()
    checks.append(_check("Data Belt API", "service", "ok", t, f"this process, up since {PROCESS_STARTED.isoformat()}", version="0.1.0"))

    t = time.perf_counter()
    try:
        await db.execute(text("SELECT 1"))
        checks.append(_check("PostgreSQL", "database", "ok", t, "SELECT 1 answered"))
    except Exception as exc:  # noqa: BLE001
        checks.append(_check("PostgreSQL", "database", "down", t, exc.__class__.__name__))

    crm = os.environ.get("ORION_CRM_API_URL") or getattr(settings, "crm_api_url", None)
    t = time.perf_counter()
    if not crm:
        checks.append(_check("CRM API", "service", "unconfigured", t, "ORION_CRM_API_URL isn't set — not checked"))
    else:
        import httpx

        try:
            async with httpx.AsyncClient(timeout=3.0) as client:
                r = await client.get(crm.rstrip("/") + "/health")
            checks.append(_check("CRM API", "service", "ok" if r.status_code == 200 else "degraded", t, f"/health answered {r.status_code}"))
        except httpx.HTTPError as exc:
            checks.append(_check("CRM API", "service", "down", t, f"/health unreachable ({exc.__class__.__name__})"))

    t = time.perf_counter()
    status, detail = await run_in_threadpool(_storage_probe)
    checks.append(_check("Lakehouse storage", "storage", status, t, detail))

    t = time.perf_counter()
    try:
        status, detail = await run_in_threadpool(_warehouse_probe, principal.workspace_id)
    except Exception as exc:  # noqa: BLE001
        status, detail = "down", str(exc)[:200]
    checks.append(_check("Warehouse (DuckDB)" if not settings.clickhouse_host else "Warehouse (ClickHouse)", "warehouse", status, t, detail))

    t = time.perf_counter()
    if settings.celery_task_always_eager:
        checks.append(_check("Job queue", "queue", "ok", t, "eager mode: jobs run inline (no broker)"))
    elif not settings.redis_url:
        checks.append(_check("Job queue", "queue", "unconfigured", t, "ORION_REDIS_URL isn't set — pipelines, CDC and webhook delivery can't run in the background"))
    else:
        ok, detail = await run_in_threadpool(_tcp, settings.redis_url, 6379)
        checks.append(_check("Job queue", "queue", "ok" if ok else "down", t, detail))

    t = time.perf_counter()
    if settings.kafka_bootstrap_servers:
        ok, detail = await run_in_threadpool(_tcp, "kafka://" + settings.kafka_bootstrap_servers.split(",")[0], 9092)
        checks.append(_check("Stream broker (Kafka)", "queue", "ok" if ok else "down", t, detail))
    else:
        checks.append(_check("Stream broker", "queue", "ok", t, f"file broker at {settings.streaming_base_uri}"))

    worst = "down" if any(c["status"] == "down" for c in checks) else "degraded" if any(c["status"] in ("degraded", "unconfigured") for c in checks) else "ok"
    return {"overall": worst, "checked_at": _now(), "checks": checks}


def _pct(values: list[float], p: float) -> float | None:
    if not values:
        return None
    v = sorted(values)
    return round(v[min(len(v) - 1, int(round(p / 100 * (len(v) - 1))))], 1)


def _request_stats() -> list[dict[str, Any]]:
    """Per-route counts / errors / mean latency for this process, from the
    Prometheus registry the middleware already fills."""
    totals: dict[tuple[str, str], dict[str, float]] = {}
    for metric in HTTP_REQUESTS_TOTAL.collect():
        for s in metric.samples:
            if s.name.endswith("_total"):
                key = (s.labels["method"], s.labels["path"])
                row = totals.setdefault(key, {"count": 0, "errors": 0, "sum": 0.0})
                row["count"] += s.value
                if s.labels["status"].startswith("5"):
                    row["errors"] += s.value
    for metric in HTTP_REQUEST_DURATION_SECONDS.collect():
        for s in metric.samples:
            if s.name.endswith("_sum"):
                key = (s.labels["method"], s.labels["path"])
                if key in totals:
                    totals[key]["sum"] += s.value
    out = [{"method": m, "path": p, "requests": int(v["count"]), "errors_5xx": int(v["errors"]),
            "mean_ms": round(v["sum"] / v["count"] * 1000, 1) if v["count"] else None}
           for (m, p), v in totals.items() if not p.startswith(("/metrics", "/health"))]
    return sorted(out, key=lambda r: r["requests"], reverse=True)[:25]


@router.get("/metrics")
async def metrics(db: Db, principal: Read, hours: Annotated[int, Query(ge=1, le=24 * 30)] = 24) -> dict[str, Any]:
    ws = principal.workspace_id
    since = datetime.now(UTC) - timedelta(hours=hours)
    bucket = "hour" if hours <= 72 else "day"

    runs = (await db.execute(select(Run.run_type, Run.state, Run.started_at, Run.finished_at, Run.created_at)
                             .where(Run.workspace_id == ws, Run.created_at >= since))).all()
    by_type: dict[str, dict[str, Any]] = {}
    for rt, state, st, fin, _ in runs:
        row = by_type.setdefault(rt, {"type": rt, "total": 0, "success": 0, "failed": 0, "running": 0, "durations": []})
        s = state.value if hasattr(state, "value") else str(state)
        row["total"] += 1
        row["success"] += s == "SUCCESS"
        row["failed"] += s == "FAILED"
        row["running"] += s in ("RUNNING", "QUEUED", "RETRYING")
        if st and fin:
            row["durations"].append((fin - st).total_seconds() * 1000)
    run_types = [{**{k: v for k, v in r.items() if k != "durations"}, "p50_ms": _pct(r["durations"], 50), "p95_ms": _pct(r["durations"], 95),
                  "failure_rate": round(r["failed"] / max(1, r["success"] + r["failed"]), 3)} for r in by_type.values()]

    trunc = func.date_trunc(bucket, Run.created_at)
    series = (await db.execute(select(trunc, Run.state, func.count()).where(Run.workspace_id == ws, Run.created_at >= since)
                               .group_by(trunc, Run.state).order_by(trunc))).all()
    points: dict[str, dict[str, Any]] = {}
    for at, state, n in series:
        p = points.setdefault(at.isoformat(), {"at": at.isoformat(), "success": 0, "failed": 0, "other": 0})
        s = state.value if hasattr(state, "value") else str(state)
        p["success" if s == "SUCCESS" else "failed" if s == "FAILED" else "other"] += int(n)

    q = (await db.execute(select(WarehouseQuery.status, WarehouseQuery.duration_ms).where(WarehouseQuery.workspace_id == ws,
                                                                                          WarehouseQuery.created_at >= since))).all()
    ok_lat = [float(d) for s, d in q if s == "succeeded"]
    commits = (await db.execute(select(func.count(), func.coalesce(func.sum(LakehouseCommit.rows_written), 0), func.coalesce(func.sum(LakehouseCommit.rows_rejected), 0))
                                .where(LakehouseCommit.workspace_id == ws, LakehouseCommit.created_at >= since))).one()
    return {
        "range_hours": hours, "since": since.isoformat(), "measured_at": _now(), "bucket": bucket,
        "runs": {"total": len(runs), "by_type": sorted(run_types, key=lambda r: r["total"], reverse=True), "series": list(points.values())},
        "warehouse_queries": {"total": len(q), "failed": sum(1 for s, _ in q if s != "succeeded"),
                              "p50_ms": _pct(ok_lat, 50), "p95_ms": _pct(ok_lat, 95), "mean_ms": round(statistics.fmean(ok_lat), 1) if ok_lat else None},
        "lakehouse": {"commits": int(commits[0]), "rows_written": int(commits[1]), "rows_rejected": int(commits[2])},
        "api_requests": {"scope": "this Data Belt API process", "since": PROCESS_STARTED.isoformat(), "routes": _request_stats()},
    }


@router.get("/issues")
async def issues(db: Db, principal: Read, hours: Annotated[int, Query(ge=1, le=24 * 30)] = 24) -> dict[str, Any]:
    ws = principal.workspace_id
    since = datetime.now(UTC) - timedelta(hours=hours)
    out: list[dict[str, Any]] = []
    failed = (await db.execute(select(Run).where(Run.workspace_id == ws, Run.created_at >= since, Run.state == "FAILED")
                               .order_by(Run.created_at.desc()).limit(200))).scalars().all()
    grouped: dict[tuple[str, str | None], list[Run]] = {}
    for r in failed:
        grouped.setdefault((r.run_type, r.target_id), []).append(r)
    for (rt, target), rs in grouped.items():
        out.append({"severity": "error" if len(rs) > 1 else "warning", "source": "runs", "title": f"{rt} failed {len(rs)}× in {hours} h",
                    "detail": (rs[0].error or "")[:300], "target_id": target, "last_seen": rs[0].created_at.isoformat(), "run_id": str(rs[0].id)})
    stuck = (await db.execute(select(Run).where(Run.workspace_id == ws, Run.state.in_(["RUNNING", "QUEUED"]),
                                                Run.created_at < datetime.now(UTC) - timedelta(minutes=30)).limit(50))).scalars().all()
    for r in stuck:
        out.append({"severity": "warning", "source": "runs", "title": f"{r.run_type} {r.state.value.lower() if hasattr(r.state, 'value') else r.state} for over 30 min",
                    "detail": "No worker has finished it — is the job queue running?", "target_id": r.target_id,
                    "last_seen": r.created_at.isoformat(), "run_id": str(r.id)})
    for c in (await db.execute(select(IntegrationConnection).where(IntegrationConnection.workspace_id == ws,
                                                                  IntegrationConnection.last_check_ok.is_(False)))).scalars():
        out.append({"severity": "error", "source": "integrations", "title": f"{c.provider} connection check failing", "detail": (c.last_error or "")[:300],
                    "target_id": str(c.id), "last_seen": c.last_check_at.isoformat() if c.last_check_at else None})
    for w in (await db.execute(select(WebhookSubscription).where(WebhookSubscription.workspace_id == ws))).scalars():
        last = (w.metadata_ or {}).get("last_test") or {}
        if last and not last.get("ok"):
            out.append({"severity": "warning", "source": "webhooks", "title": f"Webhook test failed: {w.url[:80]}", "detail": last.get("error"),
                        "target_id": str(w.id), "last_seen": last.get("at")})
    last_run = (await db.execute(select(func.max(Run.created_at)).where(Run.workspace_id == ws))).scalar()
    order = {"error": 0, "warning": 1, "info": 2}
    return {"derived": True, "note": "Derived from current state. Alert rules and notifications aren't configured in ORION yet.",
            "checked_at": _now(), "range_hours": hours, "last_activity_at": last_run.isoformat() if last_run else None,
            "issues": sorted(out, key=lambda i: (order[i["severity"]], i.get("last_seen") or ""), reverse=False)}


__all__ = ["router"]
