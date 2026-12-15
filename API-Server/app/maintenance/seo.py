# app/maintenance/seo.py
#
# The SEO module of Maintenance IO: settings, schedules, triggers, audit
# execution, baselines and findings. The crawl and the checks live in
# seo_audit.py; this file decides WHEN an audit runs and keeps the results.
#
#   manual     anyone with manage_components starts an audit now
#   schedules  daily / weekly / monthly / custom, in the project's timezone
#              (zoneinfo, DST-safe). next_run_at is stored in UTC, so
#              schedules survive restarts; changing the timezone or time
#              recomputes it. A run that couldn't start inside its window
#              (server down) is caught up once or skipped — never replayed
#              slot by slot — and the reason is recorded.
#   triggers   rules.on_deploy: a new production release (Deployer.io
#              projects) queues one audit for that release
#   limits     pages per audit, audit timeout, audits per day, pages per
#              month and AI credits per month — all checked here, server-side,
#              before an audit starts. Audits themselves use no AI credits.
#   no doubles one audit per (project, idempotency key): a schedule slot, a
#              release, or a manual request; and never two running audits for
#              one project (the running one holds a lease).
#   baseline   each finished audit is compared with the previous one: new,
#              resolved and persisting issues, the health delta, regressions
#              (a resolved issue that came back). rules.notify_* decide what
#              gets announced through the project's channels.
#   findings   one row per issue (rule + URL) across audits, with Miso's
#              diagnosis and a status the user controls: open → deferred /
#              dismissed → open; resolved when an audit no longer sees it.
#
# Nothing here changes the website. Fixing is a later, approval-gated step
# (Miso → user approval → Bolt → verification).

from __future__ import annotations

import logging
import threading
from datetime import datetime, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError, available_timezones

from sqlalchemy import or_, update
from sqlalchemy.exc import IntegrityError
from sqlmodel import func, select

from app.maintenance import netguard, seo_audit
from app.maintenance.models import (
    MaintProject, MaintSeoAudit, MaintSeoConfig, MaintSeoFinding, MaintSeoPage, MaintSeoSchedule, iso, new_id, utcnow,
)
from app.maintenance.service import MaintError, audit, log_activity, session

log = logging.getLogger("aakaario.maintenance.seo")

HARD_MAX_PAGES = 200
HARD_MAX_TIMEOUT_S = 600
LEASE = timedelta(minutes=12)
MAX_SCHEDULES = 5
FREQUENCIES = ("daily", "weekly", "monthly", "custom")
DEFAULT_BUDGET = {"audits_per_day": 6, "pages_per_month": 3000, "ai_credits_per_month": 0}
DEFAULT_RULES = {"on_deploy": False, "notify_new_critical": True, "notify_health_drop": 10, "notify_regressions": True}
SEVERITY_RANK = {"info": 0, "warning": 1, "critical": 2}


def _aware(dt: Optional[datetime]) -> Optional[datetime]:
    return dt.replace(tzinfo=timezone.utc) if dt is not None and dt.tzinfo is None else dt


# ── config ──────────────────────────────────────────────────────────────────
def config(project_id: str) -> MaintSeoConfig:
    with session() as s:
        row = s.get(MaintSeoConfig, project_id)
        if not row:
            row = MaintSeoConfig(project_id=project_id, budget=dict(DEFAULT_BUDGET), rules=dict(DEFAULT_RULES))
            s.add(row)
            try:
                s.commit()
            except IntegrityError:
                s.rollback()
                row = s.get(MaintSeoConfig, project_id)
        return MaintSeoConfig.model_validate(row.model_dump())


def public_config(c: MaintSeoConfig) -> dict:
    return {"enabled": c.enabled, "start_path": c.start_path, "include_paths": c.include_paths, "exclude_paths": c.exclude_paths,
            "max_pages": c.max_pages, "max_depth": c.max_depth, "timeout_s": c.timeout_s, "respect_robots": c.respect_robots,
            "budget": {**DEFAULT_BUDGET, **(c.budget or {})}, "rules": {**DEFAULT_RULES, **(c.rules or {})},
            "limits": {"max_pages": HARD_MAX_PAGES, "timeout_s": HARD_MAX_TIMEOUT_S}, "updated_by": c.updated_by, "updated_at": iso(c.updated_at)}


def _paths(v, label: str) -> list:
    out = []
    for p in (v or [])[:20]:
        p = str(p).strip()
        if not p.startswith("/") or len(p) > 200 or any(ch in p for ch in " \t\n?#"):
            raise MaintError("BAD_PATH", f"{label}: “{p[:40]}” must be a path starting with / (no spaces, ? or #).")
        out.append(p)
    return out


def update_config(a, data: dict) -> dict:
    """Scope and limits need manage_components; budgets and rules change policy (admin)."""
    a.need("manage_components")
    if "budget" in data or "rules" in data:
        a.need("change_policies")
    c = config(a.project.id)
    with session() as s:
        row = s.get(MaintSeoConfig, a.project.id)
        if "enabled" in data:
            row.enabled = bool(data["enabled"])
        if "start_path" in data:
            row.start_path = (_paths([data["start_path"] or "/"], "Start page") or ["/"])[0]
        if "include_paths" in data:
            row.include_paths = _paths(data["include_paths"], "Include")
        if "exclude_paths" in data:
            row.exclude_paths = _paths(data["exclude_paths"], "Exclude")
        for key, lo, hi in (("max_pages", 1, HARD_MAX_PAGES), ("max_depth", 0, 10), ("timeout_s", 20, HARD_MAX_TIMEOUT_S)):
            if key in data:
                v = int(data[key])
                if not lo <= v <= hi:
                    raise MaintError("BAD_LIMIT", f"{key.replace('_', ' ')} must be between {lo} and {hi}.")
                setattr(row, key, v)
        if "respect_robots" in data:
            row.respect_robots = bool(data["respect_robots"])
        if "budget" in data:
            b = {**DEFAULT_BUDGET, **(row.budget or {})}
            for key, lo, hi in (("audits_per_day", 1, 48), ("pages_per_month", 10, 100000), ("ai_credits_per_month", 0, 100000)):
                if key in data["budget"]:
                    v = int(data["budget"][key])
                    if not lo <= v <= hi:
                        raise MaintError("BAD_LIMIT", f"{key.replace('_', ' ')} must be between {lo} and {hi}.")
                    b[key] = v
            row.budget = b
        if "rules" in data:
            r = {**DEFAULT_RULES, **(row.rules or {})}
            for key in ("on_deploy", "notify_new_critical", "notify_regressions"):
                if key in data["rules"]:
                    r[key] = bool(data["rules"][key])
            if "notify_health_drop" in data["rules"]:
                v = int(data["rules"]["notify_health_drop"])
                if not 0 <= v <= 100:
                    raise MaintError("BAD_LIMIT", "Health drop must be between 0 and 100 points (0 = off).")
                r["notify_health_drop"] = v
            row.rules = r
        row.updated_by, row.updated_at = a.actor, utcnow()
        s.add(row)
        s.commit()
        s.refresh(row)
        c = MaintSeoConfig.model_validate(row.model_dump())
    log_activity(a.project.id, "seo", "SEO settings updated", a.actor, fields=sorted(data))
    audit("MAINT_SEO_CONFIG", a.project.id, a.actor, fields=sorted(data))
    return public_config(c)


# ── schedules ───────────────────────────────────────────────────────────────
def _tz(name: str) -> ZoneInfo:
    try:
        return ZoneInfo(name)
    except (ZoneInfoNotFoundError, ValueError):
        raise MaintError("BAD_TIMEZONE", f"Unknown timezone “{name}”. Use an IANA name such as Asia/Kolkata or Europe/London.") from None


def _hm(v: str) -> tuple[int, int]:
    try:
        h, m = (int(x) for x in str(v).split(":"))
    except ValueError:
        raise MaintError("BAD_TIME", "Time must be HH:MM (24-hour).") from None
    if not (0 <= h < 24 and 0 <= m < 60):
        raise MaintError("BAD_TIME", "Time must be HH:MM (24-hour).")
    return h, m


def _local(day: datetime, h: int, m: int, tz: ZoneInfo) -> datetime:
    """The UTC instant of h:m on `day` in tz. A time skipped by DST moves forward an hour."""
    naive = datetime(day.year, day.month, day.day, h, m)
    dt = naive.replace(tzinfo=tz)
    back = dt.astimezone(timezone.utc).astimezone(tz).replace(tzinfo=None)
    if back != naive:  # inside a spring-forward gap
        dt = (naive + timedelta(hours=1)).replace(tzinfo=tz)
    return dt.astimezone(timezone.utc)


def next_slot(sch: MaintSeoSchedule, after: datetime) -> datetime:
    """The first scheduled instant strictly after `after` (UTC)."""
    after = _aware(after)
    tz = _tz(sch.timezone)
    if sch.frequency == "custom":
        anchor = _aware(sch.last_run_at) or after
        step = timedelta(hours=sch.interval_hours)
        n = max(1, int((after - anchor) / step) + 1)
        return anchor + n * step
    h, m = _hm(sch.time_of_day)
    day = after.astimezone(tz).replace(hour=0, minute=0, second=0, microsecond=0, tzinfo=None)
    for i in range(0, 400):
        d = day + timedelta(days=i)
        if sch.frequency == "weekly" and d.weekday() != sch.weekday:
            continue
        if sch.frequency == "monthly" and d.day != sch.day_of_month:
            continue
        at = _local(d, h, m, tz)
        if at > after:
            return at
    raise MaintError("BAD_SCHEDULE", "This schedule never runs.")


def _validate_schedule(row: MaintSeoSchedule, data: dict) -> None:
    if "frequency" in data:
        if data["frequency"] not in FREQUENCIES:
            raise MaintError("BAD_SCHEDULE", f"Frequency must be one of {', '.join(FREQUENCIES)}.")
        row.frequency = data["frequency"]
    if "time_of_day" in data:
        h, m = _hm(data["time_of_day"])
        row.time_of_day = f"{h:02d}:{m:02d}"
    if "timezone" in data:
        _tz(data["timezone"])
        row.timezone = data["timezone"]
    for key, lo, hi, msg in (("weekday", 0, 6, "Weekday must be 0 (Monday) to 6 (Sunday)."), ("day_of_month", 1, 28, "Day of month must be 1–28 (so it exists every month)."),
                             ("interval_hours", 6, 336, "A custom schedule runs every 6 to 336 hours."), ("window_minutes", 10, 1440, "The window must be 10 minutes to 24 hours."),
                             ("max_retries", 0, 3, "Retries must be 0–3.")):
        if key in data:
            v = int(data[key])
            if not lo <= v <= hi:
                raise MaintError("BAD_SCHEDULE", msg)
            setattr(row, key, v)
    if "max_pages" in data:
        v = data["max_pages"]
        if v is not None and not 1 <= int(v) <= HARD_MAX_PAGES:
            raise MaintError("BAD_LIMIT", f"Pages per run must be 1–{HARD_MAX_PAGES}.")
        row.max_pages = int(v) if v is not None else None
    for key in ("enabled", "catch_up"):
        if key in data:
            setattr(row, key, bool(data[key]))


def public_schedule(sch: MaintSeoSchedule) -> dict:
    upcoming, at = [], _aware(sch.next_run_at)
    if sch.enabled and at:
        upcoming.append(at)
        probe = MaintSeoSchedule.model_validate({**sch.model_dump(), "last_run_at": at if sch.frequency == "custom" else sch.last_run_at})
        for _ in range(2):
            at = next_slot(probe, at)
            upcoming.append(at)
    return {"id": sch.id, "enabled": sch.enabled, "frequency": sch.frequency, "time_of_day": sch.time_of_day, "weekday": sch.weekday,
            "day_of_month": sch.day_of_month, "interval_hours": sch.interval_hours, "timezone": sch.timezone, "window_minutes": sch.window_minutes,
            "catch_up": sch.catch_up, "max_pages": sch.max_pages, "max_retries": sch.max_retries, "next_run_at": iso(sch.next_run_at),
            "upcoming": [iso(x) for x in upcoming], "last_run_at": iso(sch.last_run_at), "last_status": sch.last_status, "last_detail": sch.last_detail,
            "created_by": sch.created_by}


def list_schedules(project_id: str) -> list[dict]:
    with session() as s:
        rows = s.exec(select(MaintSeoSchedule).where(MaintSeoSchedule.project_id == project_id).order_by(MaintSeoSchedule.created_at)).all()  # type: ignore[arg-type]
    return [public_schedule(r) for r in rows]


def create_schedule(a, data: dict) -> dict:
    a.need("manage_components")
    return create_schedule_system(a.project.id, data, a.actor)


def create_schedule_system(project_id: str, data: dict, actor: str) -> dict:
    """Create a schedule for a project — callers check permission first (the API checks the
    member's role; the Boss pipeline acts on the run owner's explicit request)."""
    with session() as s:
        n = s.exec(select(func.count()).select_from(MaintSeoSchedule).where(MaintSeoSchedule.project_id == project_id)).one()
    if n >= MAX_SCHEDULES:
        raise MaintError("LIMIT", f"A project can have up to {MAX_SCHEDULES} SEO schedules.")
    row = MaintSeoSchedule(project_id=project_id, created_by=actor[:200])
    _validate_schedule(row, {"timezone": "UTC", **data})
    row.next_run_at = next_slot(row, utcnow()) if row.enabled else None
    with session() as s:
        s.add(row)
        s.commit()
        s.refresh(row)
        row = MaintSeoSchedule.model_validate(row.model_dump())
    log_activity(project_id, "seo", f"SEO schedule added: {_describe(row)}", actor, schedule_id=row.id)
    audit("MAINT_SEO_SCHEDULE", project_id, actor, schedule_id=row.id, action="create")
    return public_schedule(row)


def update_schedule(a, schedule_id: str, data: dict) -> dict:
    a.need("manage_components")
    with session() as s:
        row = s.get(MaintSeoSchedule, schedule_id)
        if not row or row.project_id != a.project.id:
            raise MaintError("NOT_FOUND", "Schedule not found.", 404)
        _validate_schedule(row, data)
        # timing changed (or re-enabled) → recompute from now; missed-run bookkeeping starts fresh
        row.next_run_at = next_slot(row, utcnow()) if row.enabled else None
        row.updated_at = utcnow()
        s.add(row)
        s.commit()
        s.refresh(row)
        row = MaintSeoSchedule.model_validate(row.model_dump())
    log_activity(a.project.id, "seo", f"SEO schedule changed: {_describe(row)}", a.actor, schedule_id=row.id)
    audit("MAINT_SEO_SCHEDULE", a.project.id, a.actor, schedule_id=row.id, action="update", fields=sorted(data))
    return public_schedule(row)


def delete_schedule(a, schedule_id: str) -> None:
    a.need("manage_components")
    with session() as s:
        row = s.get(MaintSeoSchedule, schedule_id)
        if not row or row.project_id != a.project.id:
            raise MaintError("NOT_FOUND", "Schedule not found.", 404)
        s.delete(row)
        s.commit()
    log_activity(a.project.id, "seo", "SEO schedule removed", a.actor, schedule_id=schedule_id)


def _describe(sch: MaintSeoSchedule) -> str:
    days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
    if sch.frequency == "custom":
        return f"every {sch.interval_hours} h"
    when = {"daily": "daily", "weekly": f"every {days[sch.weekday]}", "monthly": f"monthly on day {sch.day_of_month}"}[sch.frequency]
    return f"{when} at {sch.time_of_day} {sch.timezone}"


# ── budgets ─────────────────────────────────────────────────────────────────
def usage(project_id: str, now: Optional[datetime] = None) -> dict:
    now = _aware(now or utcnow())
    day0 = now - timedelta(days=1)
    month0 = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    with session() as s:
        rows = s.exec(select(MaintSeoAudit).where(MaintSeoAudit.project_id == project_id, MaintSeoAudit.created_at >= min(day0, month0).replace(tzinfo=None),
                                                  MaintSeoAudit.status.in_(("queued", "running", "succeeded", "partial", "failed")))).all()  # type: ignore[attr-defined]
    today = [r for r in rows if _aware(r.created_at) >= day0]
    month = [r for r in rows if _aware(r.created_at) >= month0]
    return {"audits_24h": len(today), "pages_month": sum(r.pages_crawled or 0 for r in month),
            "ai_credits_month": sum((r.cost or {}).get("ai_credits", 0) for r in month)}


def _budget_block(project_id: str, cfg: MaintSeoConfig, pages: int) -> Optional[str]:
    b = {**DEFAULT_BUDGET, **(cfg.budget or {})}
    u = usage(project_id)
    if u["audits_24h"] >= b["audits_per_day"]:
        return f"Daily limit reached ({b['audits_per_day']} audits in 24 h)."
    if u["pages_month"] + pages > b["pages_per_month"]:
        left = max(0, b["pages_per_month"] - u["pages_month"])
        return f"Monthly page budget: {u['pages_month']} of {b['pages_per_month']} pages used, this audit needs up to {pages} ({left} left)."
    return None


# ── audits ──────────────────────────────────────────────────────────────────
def public_audit(r: MaintSeoAudit, full: bool = False) -> dict:
    out = {"id": r.id, "trigger": r.trigger, "schedule_id": r.schedule_id, "status": r.status, "detail": r.detail, "attempts": r.attempts,
           "max_pages": r.max_pages, "pages_crawled": r.pages_crawled, "health": r.health, "counts": r.counts, "diff": r.diff,
           "baseline_id": r.baseline_id, "cost": r.cost, "created_by": r.created_by, "created_at": iso(r.created_at),
           "started_at": iso(r.started_at), "finished_at": iso(r.finished_at)}
    if full:
        out["summary"] = r.summary
    return out


def _running(s, project_id: str) -> Optional[MaintSeoAudit]:
    now = utcnow()
    return s.exec(select(MaintSeoAudit).where(MaintSeoAudit.project_id == project_id, MaintSeoAudit.status == "running",
                                              MaintSeoAudit.lease_until > now)).first()  # type: ignore[operator]


def enqueue(project_id: str, key: str, trigger: str, by: str, schedule_id: Optional[str] = None, max_pages: Optional[int] = None,
            max_retries: int = 0, skip_reason: Optional[str] = None) -> tuple[MaintSeoAudit, bool]:
    """(audit, created). The same key never makes a second audit. A skip is recorded, not run."""
    cfg = config(project_id)
    pages = min(max_pages or cfg.max_pages, cfg.max_pages, HARD_MAX_PAGES)
    status, detail = "queued", ""
    if skip_reason:
        status, detail = "skipped", skip_reason
    elif not cfg.enabled:
        status, detail = "skipped", "SEO audits are switched off for this project."
    else:
        block = _budget_block(project_id, cfg, pages)
        if block:
            status, detail = "skipped", block
    row = MaintSeoAudit(project_id=project_id, idempotency_key=key[:200], trigger=trigger, schedule_id=schedule_id, status=status, detail=detail,
                        max_pages=pages, max_retries=max_retries, created_by=by, finished_at=utcnow() if status == "skipped" else None)
    with session() as s:
        prior = s.exec(select(MaintSeoAudit).where(MaintSeoAudit.project_id == project_id, MaintSeoAudit.idempotency_key == row.idempotency_key)).first()
        if prior:
            return MaintSeoAudit.model_validate(prior.model_dump()), False
        s.add(row)
        try:
            s.commit()
        except IntegrityError:  # a concurrent duplicate won
            s.rollback()
            prior = s.exec(select(MaintSeoAudit).where(MaintSeoAudit.project_id == project_id, MaintSeoAudit.idempotency_key == row.idempotency_key)).first()
            return MaintSeoAudit.model_validate(prior.model_dump()), False
        s.refresh(row)
        row = MaintSeoAudit.model_validate(row.model_dump())
    if status == "skipped":
        log_activity(project_id, "seo", f"SEO audit skipped ({trigger}): {detail}", by, audit_id=row.id)
    return row, True


def start_manual(a, key: Optional[str] = None) -> dict:
    a.need("manage_components")
    if not a.project.url:
        raise MaintError("NO_URL", "Add the website address first.")
    with session() as s:
        if _running(s, a.project.id):
            raise MaintError("AUDIT_RUNNING", "An SEO audit is already running for this project.", 409)
        queued = s.exec(select(MaintSeoAudit).where(MaintSeoAudit.project_id == a.project.id, MaintSeoAudit.status == "queued")).first()
        if queued:
            return public_audit(MaintSeoAudit.model_validate(queued.model_dump()))
    row, created = enqueue(a.project.id, key or f"manual:{new_id()}", "manual", a.actor)
    if row.status == "skipped":
        raise MaintError("BUDGET", row.detail, 429)
    if created:
        log_activity(a.project.id, "seo", "SEO audit started", a.actor, audit_id=row.id)
        _dispatch(row.id)
    return public_audit(get_audit_row(a.project.id, row.id))


def _dispatch(audit_id: str) -> None:
    from app.maintenance.repair import inline

    if inline():
        run_audit(audit_id, "inline")
    else:
        threading.Thread(target=run_audit, args=(audit_id, f"thread:{audit_id[:8]}"), name=f"seo-{audit_id[:8]}", daemon=True).start()


def _claim(audit_id: str, worker: str) -> Optional[MaintSeoAudit]:
    """Take the audit (queued, or running with an expired lease) — unless another audit of the project is running."""
    now = utcnow()
    with session() as s:
        row = s.get(MaintSeoAudit, audit_id)
        if not row or row.status not in ("queued", "running"):
            return None
        other = _running(s, row.project_id)
        if other and other.id != audit_id:
            return None
        if row.status == "running" and row.attempts > row.max_retries:  # its worker died, and the retries are used up
            row.status, row.detail, row.lease_until, row.finished_at = "failed", "The audit stopped unexpectedly (worker restarted) and has no retries left.", None, now
            s.add(row)
            s.commit()
            failed = MaintSeoAudit.model_validate(row.model_dump())
            _schedule_result(failed)
            return None
        res = s.execute(update(MaintSeoAudit).where(MaintSeoAudit.id == audit_id, MaintSeoAudit.status.in_(("queued", "running")),
                                                    or_(MaintSeoAudit.lease_until.is_(None), MaintSeoAudit.lease_until < now))  # type: ignore[union-attr]
                       .values(status="running", lease_until=now + LEASE, attempts=MaintSeoAudit.attempts + 1, started_at=now)
.execution_options(synchronize_session=False))
        s.commit()
        if res.rowcount != 1:
            return None
        return MaintSeoAudit.model_validate(s.get(MaintSeoAudit, audit_id).model_dump())


def run_audit(audit_id: str, worker: str = "worker") -> Optional[dict]:
    row = _claim(audit_id, worker)
    if not row:
        return None
    with session() as s:
        project = MaintProject.model_validate(s.get(MaintProject, row.project_id).model_dump())
    cfg = config(row.project_id)
    try:
        result = seo_audit.run(project.url, {**public_config(cfg), "max_pages": row.max_pages, "timeout_s": min(cfg.timeout_s, HARD_MAX_TIMEOUT_S)}, netguard.fetch)
    except Exception as e:  # noqa: BLE001 — our failure, not the site's
        log.exception("SEO audit %s crashed", audit_id)
        return _fail(row, f"Internal error ({type(e).__name__}).")
    pages = result["pages"]
    if not pages or not any(p["status"] for p in pages):
        first = pages[0] if pages else {}
        return _fail(row, f"The site didn't answer: {first.get('error') or 'no pages could be fetched'}.", transient=True)
    return _store(row, project, result)


def _fail(row: MaintSeoAudit, why: str, transient: bool = False) -> dict:
    retry = transient and row.attempts <= row.max_retries
    with session() as s:
        r = s.get(MaintSeoAudit, row.id)
        if retry:  # back in the queue; the worker picks it up after the backoff
            r.status, r.detail, r.lease_until = "queued", f"Attempt {row.attempts} failed: {why} Retrying.", utcnow() + timedelta(minutes=2 * row.attempts)
        else:
            r.status, r.detail, r.lease_until, r.finished_at = "failed", why, None, utcnow()
        s.add(r)
        s.commit()
        r = MaintSeoAudit.model_validate(r.model_dump())
    _schedule_result(r)
    if not retry:
        log_activity(row.project_id, "seo", f"SEO audit failed: {why}", "system", audit_id=row.id)
    return public_audit(r)


def _baseline(s, project_id: str, before: datetime, exclude: str) -> Optional[MaintSeoAudit]:
    return s.exec(select(MaintSeoAudit).where(MaintSeoAudit.project_id == project_id, MaintSeoAudit.status.in_(("succeeded", "partial")),
                                              MaintSeoAudit.id != exclude, MaintSeoAudit.finished_at <= before)  # type: ignore[operator]
                  .order_by(MaintSeoAudit.finished_at.desc())).first()  # type: ignore[union-attr]


def _store(row: MaintSeoAudit, project: MaintProject, result: dict) -> dict:
    now = utcnow()
    found = {f["fingerprint"]: f for f in result["findings"]}
    counts = {sev: sum(1 for f in found.values() if f["severity"] == sev) for sev in ("critical", "warning", "info")}
    score = health_of(list(found.values()))
    new, regressed, resolved = [], [], []
    with session() as s:
        base = _baseline(s, row.project_id, now, row.id)
        for pg in result["pages"]:
            s.add(MaintSeoPage(audit_id=row.id, url=pg["url"][:1000], status=pg["status"], ms=pg["ms"],
                               data={k: v for k, v in pg.items() if k not in ("url", "status", "ms")}))
        existing = {f.fingerprint: f for f in s.exec(select(MaintSeoFinding).where(MaintSeoFinding.project_id == row.project_id)).all()}
        for fp, f in found.items():
            cur = existing.get(fp)
            if not cur:
                s.add(MaintSeoFinding(project_id=row.project_id, fingerprint=fp[:500], rule=f["rule"], category=f["category"], severity=f["severity"],
                                      title=f["title"][:300], url=f["url"][:1000], evidence=f["evidence"], how=f["how"], diagnosis=f["diagnosis"],
                                      first_audit_id=row.id, last_audit_id=row.id, first_seen=now, last_seen=now,
                                      history=[{"at": iso(now), "by": "system", "from": None, "to": "open", "why": "Found by an audit"}]))
                new.append(f)
                continue
            cur.title, cur.severity, cur.evidence, cur.how, cur.diagnosis = f["title"][:300], f["severity"], f["evidence"], f["how"], f["diagnosis"]
            cur.last_audit_id, cur.last_seen = row.id, now
            if cur.status == "resolved":  # it came back
                cur.status, cur.resolved_at, cur.regressions = "open", None, cur.regressions + 1
                cur.history = [*(cur.history or []), {"at": iso(now), "by": "system", "from": "resolved", "to": "open", "why": f"Seen again by audit {row.id[:8]} (regression)"}]
                regressed.append(f)
            elif cur.status == "deferred" and cur.deferred_until and _aware(cur.deferred_until) <= _aware(now):
                cur.status, cur.deferred_until = "open", None
                cur.history = [*(cur.history or []), {"at": iso(now), "by": "system", "from": "deferred", "to": "open", "why": "Deferral ended and the issue is still present"}]
            s.add(cur)
        partial = bool(result["site"].get("stopped"))
        for fp, cur in existing.items():
            # only judge pages this audit actually looked at — a smaller crawl doesn't "resolve" pages it never fetched
            looked = cur.url == "" or any(p["url"] == cur.url for p in result["pages"]) or cur.rule.split(".")[0] in ("robots", "sitemap", "https")
            if fp not in found and cur.status in ("open", "deferred") and looked:
                prev = cur.status
                cur.status, cur.resolved_at = "resolved", now
                cur.history = [*(cur.history or []), {"at": iso(now), "by": "system", "from": prev, "to": "resolved", "why": f"Not seen by audit {row.id[:8]}"}]
                s.add(cur)
                resolved.append({"rule": cur.rule, "title": cur.title, "url": cur.url, "severity": cur.severity})
        persisting = [fp for fp in found if fp in existing and existing[fp].status != "resolved"]
        diff = {"new": len(new), "regressed": len(regressed), "resolved": len(resolved), "persisting": len(persisting),
                "health_before": base.health if base else None, "health_delta": (score - base.health) if base and base.health is not None else None,
                "new_critical": [{"title": f["title"], "url": f["url"]} for f in new + regressed if f["severity"] == "critical"][:10],
                "regressions": [{"title": f["title"], "url": f["url"]} for f in regressed][:10],
                "resolved_items": resolved[:10]}
        r = s.get(MaintSeoAudit, row.id)
        r.status = "partial" if partial else "succeeded"
        r.detail = f"Stopped at the {result['site']['stopped']}." if partial else ""
        r.pages_crawled, r.health, r.counts, r.diff = len(result["pages"]), score, counts, diff
        r.summary = result["site"]
        r.baseline_id = base.id if base else None
        r.cost = {**result["cost"], "ms": result["site"].get("elapsed_ms"), "ai_credits": 0}
        r.lease_until, r.finished_at = None, now
        s.add(r)
        s.commit()
        r = MaintSeoAudit.model_validate(r.model_dump())
    _schedule_result(r)
    text = f"SEO audit finished: health {score}/100, {counts['critical']} critical · {counts['warning']} warnings · {counts['info']} notes on {len(result['pages'])} pages"
    if diff["health_delta"] is not None:
        text += f" ({'+' if diff['health_delta'] >= 0 else ''}{diff['health_delta']} vs previous)"
    log_activity(row.project_id, "seo", text, "system", audit_id=row.id, diff={k: diff[k] for k in ("new", "regressed", "resolved")})
    _announce(project, r)
    return public_audit(r)


def health_of(findings: list) -> int:
    """0–100. Each rule costs its severity weight per affected page, at most three pages' worth."""
    weight = {"critical": 15, "warning": 4, "info": 1}
    per_rule: dict = {}
    for f in findings:
        k = (f["rule"], f["severity"])
        per_rule[k] = per_rule.get(k, 0) + 1
    return max(0, 100 - sum(weight.get(sev, 1) * min(n, 3) for (_, sev), n in per_rule.items()))


def _announce(project: MaintProject, r: MaintSeoAudit) -> None:
    """Regression alerts, per the project's rules — never for the first audit (no baseline)."""
    if not r.baseline_id:
        return
    rules = {**DEFAULT_RULES, **(config(project.id).rules or {})}
    d = r.diff or {}
    lines, severity = [], "warning"
    if rules["notify_new_critical"] and d.get("new_critical"):
        severity = "critical"
        lines.append("New critical SEO issues:\n" + "\n".join(f"• {x['title']} — {x['url'] or 'site-wide'}" for x in d["new_critical"][:5]))
    if rules["notify_regressions"] and d.get("regressions"):
        lines.append("Issues that were fixed and came back:\n" + "\n".join(f"• {x['title']} — {x['url'] or 'site-wide'}" for x in d["regressions"][:5]))
    drop = rules["notify_health_drop"]
    if drop and d.get("health_delta") is not None and d["health_delta"] <= -drop:
        lines.append(f"SEO health fell {-d['health_delta']} points, to {r.health}/100 (alert threshold {drop}).")
    if not lines:
        return
    try:
        from app.maintenance import notify

        notify.deliver(project, None, "seo", f"SEO regression on {project.name}", "\n\n".join(lines), severity)
    except Exception:  # noqa: BLE001
        log.exception("SEO notification failed")


def _schedule_result(r: MaintSeoAudit) -> None:
    if not r.schedule_id or r.status in ("queued", "running"):
        return
    with session() as s:
        sch = s.get(MaintSeoSchedule, r.schedule_id)
        if sch:
            sch.last_status, sch.last_detail = r.status, (r.detail or (f"Health {r.health}/100" if r.health is not None else ""))[:300]
            s.add(sch)
            s.commit()


def get_audit_row(project_id: str, audit_id: str) -> MaintSeoAudit:
    with session() as s:
        r = s.get(MaintSeoAudit, audit_id)
        if not r or r.project_id != project_id:
            raise MaintError("NOT_FOUND", "Audit not found.", 404)
        return MaintSeoAudit.model_validate(r.model_dump())


def audit_detail(project_id: str, audit_id: str) -> dict:
    r = get_audit_row(project_id, audit_id)
    with session() as s:
        pages = s.exec(select(MaintSeoPage).where(MaintSeoPage.audit_id == audit_id).order_by(MaintSeoPage.id)).all()  # type: ignore[arg-type]
    out = public_audit(r, full=True)
    out["pages"] = [{"url": p.url, "status": p.status, "ms": p.ms, **{k: p.data.get(k) for k in ("data", "redirects", "error", "in_sitemap", "depth", "bytes")}} for p in pages]
    return out


def list_audits(project_id: str, limit: int = 30) -> list[dict]:
    with session() as s:
        rows = s.exec(select(MaintSeoAudit).where(MaintSeoAudit.project_id == project_id).order_by(MaintSeoAudit.created_at.desc()).limit(limit)).all()  # type: ignore[attr-defined]
    return [public_audit(r) for r in rows]


# ── findings ────────────────────────────────────────────────────────────────
def public_finding(f: MaintSeoFinding) -> dict:
    return {"id": f.id, "rule": f.rule, "category": f.category, "severity": f.severity, "title": f.title, "url": f.url, "evidence": f.evidence, "risk": risk_of(f.rule),
            "bolt_task_id": (f.diagnosis or {}).get("bolt_task_id"),
            "how": f.how, "diagnosis": f.diagnosis, "status": f.status, "deferred_until": iso(f.deferred_until), "note": f.note, "history": f.history,
            "first_seen": iso(f.first_seen), "last_seen": iso(f.last_seen), "resolved_at": iso(f.resolved_at), "regressions": f.regressions,
            "first_audit_id": f.first_audit_id, "last_audit_id": f.last_audit_id}


def list_findings(project_id: str, status: Optional[str] = None, severity: Optional[str] = None, category: Optional[str] = None) -> list[dict]:
    with session() as s:
        q = select(MaintSeoFinding).where(MaintSeoFinding.project_id == project_id)
        if status:
            q = q.where(MaintSeoFinding.status == status)
        if severity:
            q = q.where(MaintSeoFinding.severity == severity)
        if category:
            q = q.where(MaintSeoFinding.category == category)
        rows = s.exec(q.limit(1000)).all()
    rows = sorted(rows, key=lambda f: (-SEVERITY_RANK.get(f.severity, 0), f.status != "open", f.rule, f.url))
    return [public_finding(f) for f in rows]


def act_on_finding(a, finding_id: str, action: str, until: Optional[datetime] = None, note: str = "") -> dict:
    """dismiss / defer / reopen — the user's decision, recorded with who and why."""
    a.need("propose_repair")
    with session() as s:
        f = s.get(MaintSeoFinding, finding_id)
        if not f or f.project_id != a.project.id:
            raise MaintError("NOT_FOUND", "Finding not found.", 404)
        now = utcnow()
        if action == "dismiss":
            if f.status == "resolved":
                raise MaintError("INVALID_STATE", "This issue is already resolved.", 409)
            to = "dismissed"
        elif action == "defer":
            if f.status not in ("open", "deferred"):
                raise MaintError("INVALID_STATE", "Only open issues can be deferred.", 409)
            until = _aware(until)
            if not until or until <= _aware(now) or until > _aware(now) + timedelta(days=180):
                raise MaintError("BAD_DATE", "Defer until a date within the next 180 days.")
            to = "deferred"
            f.deferred_until = until.replace(tzinfo=None)
        elif action == "reopen":
            if f.status not in ("dismissed", "deferred"):
                raise MaintError("INVALID_STATE", "Only dismissed or deferred issues can be reopened.", 409)
            to, f.deferred_until = "open", None
        else:
            raise MaintError("BAD_ACTION", "Action must be dismiss, defer or reopen.")
        f.history = [*(f.history or []), {"at": iso(now), "by": a.actor, "from": f.status, "to": to, "why": note[:300]}]
        f.status, f.note = to, (note[:500] or f.note)
        s.add(f)
        s.commit()
        s.refresh(f)
        out = public_finding(MaintSeoFinding.model_validate(f.model_dump()))
    log_activity(a.project.id, "seo", f"SEO issue {to}: {out['title']}", a.actor, finding_id=finding_id)
    return out


# ── fixes: Miso → approval → Bolt → verification ────────────────────────────
# How much authorisation a fix needs. All fixes need the approach approved and the
# release published by an admin (Bolt's task flow); "high" also needs an admin to
# approve the approach. Nothing is applied automatically.
HIGH_RISK = ("index.", "robots.", "canonical.other_host", "canonical.to_error", "http.error", "http.redirect_chain", "sitemap.")
LOW_RISK = ("images.alt_missing", "social.og_missing", "lang.missing", "meta.title_length", "meta.description_length", "headings.", "mobile.viewport_missing", "schema.none")
CROSS_PAGE = ("meta.title_duplicate", "meta.description_duplicate", "links.broken", "canonical.to_error", "index.noindex_in_sitemap", "sitemap.", "schema.none")


def risk_of(rule: str) -> str:
    if rule.startswith(HIGH_RISK):
        return "high"
    return "low" if rule.startswith(LOW_RISK) else "medium"


def send_to_bolt(a, finding_id: str) -> dict:
    """Miso hands an SEO finding to Bolt: a validated handoff → a Bolt task (approach approval,
    preview, quality gate incl. the SEO rule, publish approval, then Miso's live re-check)."""
    from urllib.parse import urlsplit

    from app.maintenance import bolt, miso, tasks

    a.need("propose_repair")
    with session() as s:
        f = s.get(MaintSeoFinding, finding_id)
        if not f or f.project_id != a.project.id:
            raise MaintError("NOT_FOUND", "Finding not found.", 404)
        f = MaintSeoFinding.model_validate(f.model_dump())
    if f.status != "open":
        raise MaintError("INVALID_STATE", "Only open issues can be sent to Bolt.", 409)
    risk = risk_of(f.rule)
    if risk == "high":
        a.need("change_policies")  # indexing / robots / canonical / redirect changes: admins only
    path = urlsplit(f.url).path if f.url else ""
    d = f.diagnosis or {}
    handoff = miso.Handoff(
        project_id=a.project.id, environment=a.project.environment, incident_id="", correlation_id=f"seo:{f.id}", summary=f"SEO: {f.title}", severity=f.severity,
        impact=d.get("impact", ""), first_seen=iso(f.first_seen), last_seen=iso(f.last_seen), affected_components=[],
        evidence=[{"type": "check", "ref": f.last_audit_id, "summary": f"{f.rule} on {f.url or 'the site'}: {str(f.evidence)[:300]}"}],
        facts=[f"{f.title} ({'seen directly' if f.how == 'confirmed' else 'inferred'}) on {f.url or 'the whole site'}", f"Audit {f.last_audit_id[:8]} reported it"],
        likely_causes=[{"cause": d.get("root_cause", ""), "confidence": d.get("confidence", "medium")}], unknowns=[] if f.how == "confirmed" else ["Inferred from the served HTML, not seen directly"],
        recommended_action=d.get("fix", "Fix the issue on the page."), suggested_tests=[{"method": "GET", "path": path or "/", "expect": "status < 400"}],
        success_criteria=[f"The SEO check “{f.rule}” no longer reports {path or 'the site'}", f"GET {path or '/'} still answers with status < 400"],
        issue_key=f"seo:{f.rule}", created_at=iso(utcnow()),
    ).model_dump()
    handoff.update(kind="seo", seo={"finding_id": f.id, "rule": f.rule, "url": f.url, "path": path, "risk": risk, "cross_page": f.rule.startswith(CROSS_PAGE)})
    task, created = tasks.create(a.project.id, title=f"SEO fix: {f.title}"[:200], handoff=handoff, incident_id=None,
                                 idempotency_key=f"seo:{f.id}:{iso(f.last_seen)}", created_by=a.actor)
    if created:
        with session() as s:
            row = s.get(MaintSeoFinding, f.id)
            row.diagnosis = {**(row.diagnosis or {}), "bolt_task_id": task.id}
            row.history = [*(row.history or []), {"at": iso(utcnow()), "by": a.actor, "from": row.status, "to": row.status, "why": f"Sent to Bolt (task {task.id[:8]}, {risk} risk)"}]
            s.add(row)
            s.commit()
        tasks.say(task, "miso", "finding", f"I found an SEO issue: {f.title} on {f.url or 'the site'}. Cause: {d.get('root_cause')} Fix I recommend: {d.get('fix')} "
                  f"Risk: {risk}{' — an admin has to approve the approach' if risk == 'high' else ''}. I've sent it to Bolt; I don't change the site myself.", "handoff", {"handoff": True})
        log_activity(a.project.id, "seo", f"SEO issue sent to Bolt: {f.title}", a.actor, finding_id=f.id, task_id=task.id)
        tasks.run_step(bolt.resume, task.id)
    return tasks.detail(a.project.id, task.id)


def mark_verified(project_id: str, finding_id: Optional[str], task_id: str) -> None:
    """Miso re-ran the rule on the live page and it's gone: the finding is resolved, with the reason."""
    if not finding_id:
        return
    with session() as s:
        f = s.get(MaintSeoFinding, finding_id)
        if not f or f.project_id != project_id or f.status == "resolved":
            return
        now = utcnow()
        f.history = [*(f.history or []), {"at": iso(now), "by": "miso", "from": f.status, "to": "resolved", "why": f"Verified on the live site after Bolt's fix (task {task_id[:8]})"}]
        f.status, f.resolved_at = "resolved", now
        s.add(f)
        s.commit()
    log_activity(project_id, "seo", "SEO issue verified fixed on the live site", "Miso", finding_id=finding_id, task_id=task_id)


# ── overview ────────────────────────────────────────────────────────────────
def overview(project_id: str) -> dict:
    cfg = config(project_id)
    with session() as s:
        last = s.exec(select(MaintSeoAudit).where(MaintSeoAudit.project_id == project_id, MaintSeoAudit.status.in_(("succeeded", "partial")))
                      .order_by(MaintSeoAudit.finished_at.desc())).first()  # type: ignore[union-attr]
        latest = s.exec(select(MaintSeoAudit).where(MaintSeoAudit.project_id == project_id).order_by(MaintSeoAudit.created_at.desc())).first()  # type: ignore[attr-defined]
        running = _running(s, project_id)
        findings = s.exec(select(MaintSeoFinding).where(MaintSeoFinding.project_id == project_id, MaintSeoFinding.status == "open")).all()
        trend = s.exec(select(MaintSeoAudit).where(MaintSeoAudit.project_id == project_id, MaintSeoAudit.status.in_(("succeeded", "partial")))
                       .order_by(MaintSeoAudit.finished_at.desc()).limit(12)).all()  # type: ignore[union-attr]
    schedules = list_schedules(project_id)
    nxt = min((x["next_run_at"] for x in schedules if x["enabled"] and x["next_run_at"]), default=None)
    by_cat: dict = {}
    for f in findings:
        by_cat[f.category] = by_cat.get(f.category, 0) + 1
    return {
        "config": public_config(cfg), "health": last.health if last else None, "last_audit": public_audit(last, full=True) if last else None,
        "latest": public_audit(latest) if latest else None, "running": public_audit(running) if running else None, "next_run_at": nxt,
        "open": {sev: sum(1 for f in findings if f.severity == sev) for sev in ("critical", "warning", "info")}, "by_category": by_cat,
        "pages_analyzed": last.pages_crawled if last else 0, "usage": usage(project_id), "schedules": schedules,
        "trend": [{"at": iso(t.finished_at), "health": t.health, "id": t.id} for t in reversed(trend)],
        "pending_approvals": 0,  # SEO changes go through Bolt tasks (approval-gated) — none are opened by audits
        "ai": "Audits use no AI credits. Miso's diagnoses come from a fixed rulebook.",
    }


# ── the worker ──────────────────────────────────────────────────────────────
def tick(worker: str, now: Optional[datetime] = None) -> int:
    """Due schedules → audits; deploy triggers; queued / stalled audits → run. Returns audits started."""
    now = _aware(now or utcnow())
    started = 0
    with session() as s:
        due = s.exec(select(MaintSeoSchedule).where(MaintSeoSchedule.enabled == True, MaintSeoSchedule.next_run_at <= now.replace(tzinfo=None))  # noqa: E712
                     .where(or_(MaintSeoSchedule.lease_until.is_(None), MaintSeoSchedule.lease_until < now.replace(tzinfo=None)))).all()  # type: ignore[union-attr]
        due = [MaintSeoSchedule.model_validate(x.model_dump()) for x in due]
    for sch in due:
        with session() as s:  # claim the schedule row so two workers don't both fire it
            res = s.execute(update(MaintSeoSchedule).where(MaintSeoSchedule.id == sch.id, MaintSeoSchedule.next_run_at == sch.next_run_at)
                            .values(lease_owner=worker, lease_until=(now + timedelta(minutes=2)).replace(tzinfo=None)))
            s.commit()
            if res.rowcount != 1:
                continue
        slot = _aware(sch.next_run_at)
        late = now - slot
        missed = late > timedelta(minutes=sch.window_minutes)
        key = f"schedule:{sch.id}:{iso(slot)}"
        if missed and not sch.catch_up:
            enqueue(sch.project_id, key, "schedule", "scheduler", sch.id, skip_reason=f"Missed: the {iso(slot)} run couldn't start within its {sch.window_minutes}-minute window, and catch-up is off.")
            audit_row = None
        else:
            audit_row, _ = enqueue(sch.project_id, key, "schedule", "scheduler", sch.id, sch.max_pages, sch.max_retries)
            if missed:
                with session() as s:
                    r = s.get(MaintSeoAudit, audit_row.id)
                    if r and r.status == "queued":
                        r.detail = f"Catching up the {iso(slot)} run (it couldn't start in its window)."
                        s.add(r)
                        s.commit()
        with session() as s:
            row = s.get(MaintSeoSchedule, sch.id)
            if row:
                row.last_run_at = now.replace(tzinfo=None)
                # the next slot after NOW: missed slots are never replayed one by one
                row.next_run_at = next_slot(MaintSeoSchedule.model_validate({**row.model_dump(), "last_run_at": now}), now).replace(tzinfo=None)
                row.lease_owner, row.lease_until = None, None
                if audit_row is None:
                    row.last_status, row.last_detail = "skipped", "Missed its window (catch-up off)."
                elif audit_row.status == "skipped":
                    row.last_status, row.last_detail = "skipped", audit_row.detail[:300]
                s.add(row)
                s.commit()
    _deploy_triggers()
    with session() as s:
        queued = s.exec(select(MaintSeoAudit.id).where(MaintSeoAudit.status.in_(("queued", "running")),
                                                       or_(MaintSeoAudit.lease_until.is_(None), MaintSeoAudit.lease_until < now.replace(tzinfo=None)))  # type: ignore[union-attr]
                        .order_by(MaintSeoAudit.created_at).limit(3)).all()
    for aid in queued:
        try:
            if run_audit(aid, worker):
                started += 1
        except Exception:  # noqa: BLE001
            log.exception("SEO audit %s failed", aid)
    return started


def _deploy_triggers() -> None:
    """rules.on_deploy: one audit per new production release of a Deployer.io project."""
    with session() as s:
        cfgs = [MaintSeoConfig.model_validate(c.model_dump()) for c in s.exec(select(MaintSeoConfig).where(MaintSeoConfig.enabled == True)).all()  # noqa: E712
                if (c.rules or {}).get("on_deploy")]
    for c in cfgs:
        with session() as s:
            p = s.get(MaintProject, c.project_id)
            if not p or p.source != "deployer" or not p.site_project_id:
                continue
            p = MaintProject.model_validate(p.model_dump())
        try:
            from app.sitehost import engine as site

            live = next((d for d in site.list_deployments(p.owner_uid, p.site_project_id, "production", 5) if d["status"] == "LIVE"), None)
        except Exception:  # noqa: BLE001
            continue
        if not live or (c.state or {}).get("last_release") == live["id"]:
            continue
        first = not (c.state or {}).get("last_release")
        with session() as s:
            row = s.get(MaintSeoConfig, c.project_id)
            row.state = {**(row.state or {}), "last_release": live["id"]}
            s.add(row)
            s.commit()
        if not first:  # the release that was live when the trigger was switched on isn't "new"
            enqueue(c.project_id, f"deploy:{live['id']}", "deployment", "scheduler", max_retries=1)


def timezones() -> list[str]:
    return sorted(z for z in available_timezones() if "/" in z and not z.startswith(("Etc/", "SystemV/", "posix/", "right/")))
