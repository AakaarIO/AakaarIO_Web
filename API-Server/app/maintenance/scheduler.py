# app/maintenance/scheduler.py
#
# Scheduling and running checks.
#
#   claim     due components (enabled, next_run_at ≤ now, lease free, project
#             not in a maintenance window) are claimed with an atomic
#             UPDATE … WHERE lease is free — two workers never run the same one
#   run       the component's check, with one quick retry on failure (a blip
#             shouldn't count); the result is stored, the component's status
#             and next run are updated, then the incident engine sees it
#   backoff   OUR errors (a bug, a crash) aren't the site's fault: the
#             component retries after 1, 2, 4 … min; after 5 in a row it's
#             parked ("error" — dead-lettered) and the activity log says so
#   seo       every 15 s: due SEO schedules, deploy triggers and queued
#             audits (seo.tick) — audits never run unless one of those is due
#   housekeep reminders for unresolved critical incidents; retention
#             (MAINT_RETENTION_DAYS checks, 14 days of telemetry)
#
# Runs on a thread inside the API (MAINT_WORKER=inline, default) or as its own
# process: `python -m app.maintenance.worker` (MAINT_WORKER=external).

from __future__ import annotations

import json
import logging
import os
import socket
import threading
import time
from datetime import timedelta
from typing import Optional

from sqlalchemy import or_, update
from sqlmodel import select

from app.maintenance import components as reg
from app.maintenance.components import Outcome, finding
from app.maintenance.models import MaintCheck, MaintComponent, MaintProject, MaintSignal, iso, utcnow
from app.maintenance.service import _secrets, log_activity, session

log = logging.getLogger("aakaario.maintenance.scheduler")
LEASE_S = 120
MAX_JOB_ERRORS = 5


def mode() -> str:
    return (os.getenv("MAINT_WORKER") or "inline").strip().lower()


def _aware(dt):
    return dt.replace(tzinfo=utcnow().tzinfo) if dt is not None and dt.tzinfo is None else dt


# ── evaluations that need the database ──────────────────────────────────────
def evaluate_frontend(project: MaintProject, comp: MaintComponent, cfg: dict) -> Outcome:
    kinds = ("js_error", "resource_error", "request_failed", "vital")
    with session() as s:
        rows = s.exec(select(MaintSignal).where(MaintSignal.project_id == project.id, MaintSignal.kind.in_(kinds))).all()  # type: ignore[attr-defined]
        if not rows:
            return Outcome(False, "Waiting for the first event — add the browser snippet to your site.", pending=True)
        win = [r for r in rows if r.window_count > 0]
        js = [r for r in win if r.kind == "js_error"]
        res = [r for r in win if r.kind == "resource_error"]
        req = [r for r in win if r.kind == "request_failed"]
        vitals = {r.message: r for r in rows if r.kind == "vital"}
        n_js, n_req, n_res = sum(r.window_count for r in js), sum(r.window_count for r in req), sum(r.window_count for r in res)
        top = sorted(js, key=lambda r: -r.window_count)[:5]
        findings = []
        if n_js >= cfg.get("error_threshold", 5):
            findings.append(finding("frontend:js_errors", "frontend", "critical" if n_js >= 5 * cfg.get("error_threshold", 5) else "warning",
                                    f"{n_js} JavaScript errors in the last check window", "\n".join(f"• {r.message[:140]} ×{r.window_count} on {r.route or '?'}" for r in top), top[0].route if top else ""))
        if n_req >= cfg.get("failed_request_threshold", 5):
            findings.append(finding("frontend:requests", "frontend", "warning", f"{n_req} failed requests from visitors' browsers",
                                    "\n".join(f"• {r.message[:140]} ×{r.window_count}" for r in sorted(req, key=lambda r: -r.window_count)[:5])))
        if n_res:
            findings.append(finding("frontend:assets", "frontend", "warning", f"{n_res} missing assets or failed scripts",
                                    "\n".join(f"• {r.message[:140]} ×{r.window_count}" for r in sorted(res, key=lambda r: -r.window_count)[:5])))
        lcp, cls = vitals.get("LCP"), vitals.get("CLS")
        if lcp and lcp.value and lcp.value > cfg.get("lcp_poor_ms", 4000) and lcp.window_count:
            findings.append(finding("frontend:lcp", "performance", "warning", f"Largest Contentful Paint is poor ({int(lcp.value)} ms)", "Measured in real visitors' browsers.", lcp.route))
        if cls and cls.value is not None and cls.value > cfg.get("cls_poor", 0.25) and cls.window_count:
            findings.append(finding("frontend:cls", "performance", "warning", f"Layout shift is poor (CLS {cls.value:.2f})", "Elements move while the page loads.", cls.route))
        evidence = {
            "window": {"js_errors": n_js, "failed_requests": n_req, "asset_errors": n_res},
            "top_errors": [{"message": r.message[:200], "count": r.window_count, "route": r.route, "release": r.release} for r in top],
            "vitals": {k: {"value": v.value, "route": v.route} for k, v in vitals.items()},
            "last_event": iso(max(r.last_seen for r in rows)),
        }
        for r in win:
            r.window_count = 0
            s.add(r)
        s.commit()
    bad = [f for f in findings if f["severity"] != "info"]
    return Outcome(not bad, f"{n_js} JS errors · {n_req} failed requests · {n_res} asset errors this window", None, None, evidence, findings)


def evaluate_commerce(project: MaintProject, comp: MaintComponent, cfg: dict, secrets: dict) -> Outcome:
    out = reg.check_inventory(project, comp, cfg, secrets)
    kinds = ("order_ok", "order_failed", "payment_failed", "checkout_error")
    with session() as s:
        rows = s.exec(select(MaintSignal).where(MaintSignal.project_id == project.id, MaintSignal.kind.in_(kinds))).all()  # type: ignore[attr-defined]
        counts = {k: sum(r.window_count for r in rows if r.kind == k) for k in kinds}
        for r in rows:
            r.window_count = 0
            s.add(r)
        s.commit()
    total = sum(counts.values())
    failed = counts["order_failed"] + counts["payment_failed"] + counts["checkout_error"]
    out.evidence["orders_window"] = {**counts, "total": total, "events_connected": bool(rows)}
    if total >= cfg.get("min_orders_for_rate", 10) and total:
        rate = 100.0 * failed / total
        out.evidence["orders_window"]["failure_rate_pct"] = round(rate, 1)
        if rate >= cfg.get("order_failure_rate_pct", 5.0):
            worst = max(("payment_failed", "checkout_error", "order_failed"), key=lambda k: counts[k])
            out.findings.append(finding("commerce:orders", "commerce", "critical", f"Checkout failures increased: {rate:.0f}% of orders failing",
                                        f"{failed} of {total} checkout / payment attempts failed this window (threshold {cfg.get('order_failure_rate_pct')}%). Most: {worst.replace('_', ' ')}.", "checkout"))
            out.ok = False
    return out


def evaluate_deployment(project: MaintProject, comp: MaintComponent, cfg: dict) -> Outcome:
    from app.sitehost import engine as site

    deps = site.list_deployments(project.owner_uid, project.site_project_id, "production", 10)
    if not deps:
        return Outcome(False, "No production releases yet", pending=True)
    latest = deps[0]
    live = next((d for d in deps if d["status"] == "LIVE"), None)
    findings = []
    if latest["status"] == "FAILED":
        err = latest.get("error") or {}
        findings.append(finding("deploy:latest_failed", "deployment", "warning", f"The latest release failed ({err.get('code', 'FAILED')})",
                                f"{err.get('message', '')}\nThe previous release is still live." if live else err.get("message", ""), (latest.get("commit") or latest["id"])[:12]))
    ev = {"releases": [{"id": d["id"], "status": d["status"], "commit": d.get("commit"), "created_at": d.get("created_at"), "live_at": d.get("live_at"), "error": (d.get("error") or {}).get("code")} for d in deps[:10]],
          "live": {"id": live["id"], "commit": live.get("commit"), "live_at": live.get("live_at"), "url": live.get("url")} if live else None}
    summary = (f"Live: {(live.get('commit') or live['id'])[:12]}" if live else "Nothing live") + (f" · latest {latest['status'].lower()}" if latest is not live else "")
    return Outcome(not findings, summary, None, None, ev, findings)


# ── running one component ────────────────────────────────────────────────────
def _execute(project: MaintProject, comp: MaintComponent) -> tuple[Outcome, int]:
    cfg, secrets = comp.config or {}, _secrets(comp)
    defn = reg.REGISTRY[comp.kind]
    if comp.kind == "frontend":
        return evaluate_frontend(project, comp, cfg), 1
    if comp.kind == "deployment":
        return evaluate_deployment(project, comp, cfg), 1
    if comp.kind == "commerce":
        return evaluate_commerce(project, comp, cfg, secrets), 1
    if comp.kind == "api_usage":
        from app.maintenance import usage

        return usage.evaluate(project, comp, cfg, secrets), 1
    if comp.kind in ("database", "infrastructure"):
        from app.maintenance import ops_components as ops

        with session() as s:
            fn = ops.evaluate_database if comp.kind == "database" else ops.evaluate_host
            return fn(project, comp, cfg, secrets, s), 1
    if comp.kind in ("heartbeat", "content"):
        from app.maintenance import extra_components as extra

        with session() as s:
            fn = extra.evaluate_heartbeat if comp.kind == "heartbeat" else extra.evaluate_content
            return fn(project, comp, cfg, s), 1
    if comp.kind == "performance":
        with session() as s:
            hist = reg.recent_latencies(s, comp.id)
        return reg.check_performance(project, comp, cfg, secrets, hist), 1
    fn = defn["check"]
    out = fn(project, comp, cfg, secrets)
    attempts = 1
    if not out.ok and comp.kind in ("uptime", "api"):
        time.sleep(float(os.getenv("MAINT_RETRY_DELAY_S") or 3))
        retry = fn(project, comp, cfg, secrets)
        attempts = 2
        if retry.ok:  # a blip: the retry passed — record the pass, mention the blip
            retry.summary += " (recovered on retry)"
            retry.evidence["first_attempt"] = {"summary": out.summary, "findings": [f["title"] for f in out.findings]}
            return retry, attempts
        out = retry
    return out, attempts


def run_component(component_id: str, reason: str = "scheduled") -> Optional[dict]:
    """Run one component's check now and feed the incident engine. Returns the stored check (None if not runnable)."""
    from app.maintenance import incidents

    with session() as s:
        comp = s.get(MaintComponent, component_id)
        if not comp or not comp.enabled:
            return None
        project = s.get(MaintProject, comp.project_id)
        comp, project = MaintComponent.model_validate(comp.model_dump()), MaintProject.model_validate(project.model_dump())
    if not reg.REGISTRY.get(comp.kind, {}).get("available"):
        return None
    try:
        out, attempts = _execute(project, comp)
    except Exception as e:  # noqa: BLE001 — our failure, not the site's
        log.exception("check %s (%s) crashed", comp.id, comp.kind)
        errors = comp.job_errors + 1
        with session() as s:
            row = s.get(MaintComponent, comp.id)
            row.job_errors = errors
            row.lease_owner, row.lease_until = None, None
            if errors >= MAX_JOB_ERRORS:
                row.status, row.status_detail = "error", f"Stopped after {errors} internal errors: {type(e).__name__}. Edit or re-enable it to retry."
                row.next_run_at = utcnow() + timedelta(hours=6)
            else:
                row.status_detail = f"Internal error ({type(e).__name__}); retrying in {2 ** (errors - 1)} min"
                row.next_run_at = utcnow() + timedelta(minutes=2 ** (errors - 1))
            s.add(row)
            s.commit()
        if errors >= MAX_JOB_ERRORS:
            log_activity(project.id, "component", f"{comp.name} stopped after {errors} internal errors (dead-lettered)", "system", component_id=comp.id)
        return None
    now = utcnow()
    with session() as s:
        row = s.get(MaintComponent, comp.id)
        row.job_errors = 0
        row.lease_owner, row.lease_until = None, None
        if reason == "scheduled" or row.next_run_at is None or _aware(row.next_run_at) <= now:
            row.next_run_at = now + timedelta(seconds=row.interval_s)
        if out.pending:
            row.status, row.status_detail = "pending", out.summary
            s.add(row)
            s.commit()
            return {"ok": False, "pending": True, "summary": out.summary, "checked_at": iso(now), "findings": []}
        check = MaintCheck(project_id=project.id, component_id=comp.id, ok=out.ok, status_code=out.status_code, latency_ms=out.latency_ms,
                           summary=out.summary[:300], evidence=json.loads(json.dumps(out.evidence, default=str)), findings=out.findings, attempts=attempts, checked_at=now)
        s.add(check)
        row.status = "passing" if out.ok else "failing"
        row.status_detail, row.last_checked_at = out.summary[:300], now
        row.consecutive_failures = 0 if out.ok else row.consecutive_failures + 1
        row.consecutive_successes = row.consecutive_successes + 1 if out.ok else 0
        s.add(row)
        s.commit()
        s.refresh(check)
        check = MaintCheck.model_validate(check.model_dump())
        comp = MaintComponent.model_validate(row.model_dump())
    incidents.process(project, comp, check, out.findings)
    return {"id": check.id, "ok": check.ok, "summary": check.summary, "status_code": check.status_code, "latency_ms": check.latency_ms,
            "checked_at": iso(check.checked_at), "findings": check.findings, "reason": reason}


# ── claiming & the loop ──────────────────────────────────────────────────────
def claim(worker_id: str, limit: int = 4) -> list[str]:
    now = utcnow()
    claimed = []
    with session() as s:
        paused = {p.id for p in s.exec(select(MaintProject).where(MaintProject.paused_until > now)).all()}  # type: ignore[operator]
        due = s.exec(
            select(MaintComponent).where(MaintComponent.enabled == True, MaintComponent.next_run_at <= now)  # noqa: E712
            .where(or_(MaintComponent.lease_until.is_(None), MaintComponent.lease_until < now))  # type: ignore[union-attr]
            .order_by(MaintComponent.next_run_at).limit(limit * 3)  # type: ignore[arg-type]
        ).all()
        for c in due:
            if len(claimed) >= limit:
                break
            if c.project_id in paused:
                continue
            res = s.execute(update(MaintComponent).where(MaintComponent.id == c.id).where(or_(MaintComponent.lease_until.is_(None), MaintComponent.lease_until < now))  # type: ignore[union-attr]
                           .values(lease_owner=worker_id, lease_until=now + timedelta(seconds=LEASE_S))
.execution_options(synchronize_session=False))
            s.commit()
            if res.rowcount == 1:
                claimed.append(c.id)
    return claimed


def tick(worker_id: str, limit: int = 4) -> int:
    ids = claim(worker_id, limit)
    for cid in ids:
        try:
            run_component(cid)
        except Exception:  # noqa: BLE001
            log.exception("component %s failed", cid)
    return len(ids)


def housekeeping() -> None:
    from app.maintenance import notify

    try:
        notify.escalate()
    except Exception:  # noqa: BLE001
        log.exception("escalation failed")
    try:
        from app.maintenance import insights

        insights.send_weekly_digests()
    except Exception:  # noqa: BLE001
        log.exception("weekly digest failed")
    try:
        from app.maintenance import tasks

        tasks.recover()  # Bolt steps whose worker died; Remy's pending health gates
    except Exception:  # noqa: BLE001
        log.exception("task recovery failed")
    keep = int(os.getenv("MAINT_RETENTION_DAYS") or 30)
    try:  # crawled-page evidence of old SEO audits (audits and findings are kept)
        from app.maintenance.models import MaintSeoAudit, MaintSeoPage

        with session() as s:
            old = [a.id for a in s.exec(select(MaintSeoAudit).where(MaintSeoAudit.created_at < utcnow() - timedelta(days=max(keep, 90)))).all()]
            for r in s.exec(select(MaintSeoPage).where(MaintSeoPage.audit_id.in_(old)).limit(20000)).all() if old else []:  # type: ignore[attr-defined]
                s.delete(r)
            s.commit()
    except Exception:  # noqa: BLE001
        log.exception("SEO retention failed")
    with session() as s:
        for r in s.exec(select(MaintCheck).where(MaintCheck.checked_at < utcnow() - timedelta(days=keep)).limit(5000)).all():
            s.delete(r)
        for r in s.exec(select(MaintSignal).where(MaintSignal.last_seen < utcnow() - timedelta(days=14)).limit(5000)).all():
            s.delete(r)
        s.commit()


def loop(stop: threading.Event, worker_id: Optional[str] = None, concurrency: int = 4) -> None:
    wid = worker_id or f"{socket.gethostname()}:{os.getpid()}:maint"
    last_house = last_seo = 0.0
    while not stop.is_set():
        try:
            busy = tick(wid, concurrency)
        except Exception:  # noqa: BLE001
            log.exception("scheduling round failed")
            busy = 0
        if time.monotonic() - last_seo > 15:  # SEO schedules, deploy triggers, queued audits
            last_seo = time.monotonic()
            try:
                from app.maintenance import seo

                busy += seo.tick(wid)
            except Exception:  # noqa: BLE001
                log.exception("SEO round failed")
        if time.monotonic() - last_house > 60:
            last_house = time.monotonic()
            housekeeping()
        stop.wait(0.5 if busy else 3)


def main() -> None:
    import argparse
    import signal

    parser = argparse.ArgumentParser(description="Maintenance IO monitoring worker")
    parser.add_argument("--concurrency", type=int, default=int(os.getenv("MAINT_WORKER_CONCURRENCY") or 4))
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    from app.cai import app as asgi_app  # noqa: PLC0415
    from app.sitehost.runtime import ctx  # noqa: PLC0415

    ctx.asgi_app = asgi_app
    stop = threading.Event()
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    signal.signal(signal.SIGTERM, lambda *_: stop.set())
    log.info("maintenance worker: up to %d checks per round", args.concurrency)
    loop(stop, concurrency=args.concurrency)
