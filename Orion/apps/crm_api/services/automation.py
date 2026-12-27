"""Runs automations.

    a record changes ──(same transaction)──> automation_events
    events           ──work()──────────────> one automation_runs row per listening automation
    runs             ──work()──────────────> steps, one transaction each

`work()` is called right after a change is saved (so results show in seconds) and
every 30 seconds by the scheduler, which also starts scheduled automations,
resumes waits and picks up anything a restart interrupted. Any number of
processes can call it: rows are claimed with SKIP LOCKED and a lease.

Loops: a change made by an automation never starts that same automation, and a
chain of different automations stops after three.
"""

from __future__ import annotations

import asyncio
import logging
import time
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import and_, delete, event, func, inspect, or_, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from apps.crm_api.models.automation import AutomationEvent, AutomationRun, AutomationStore
from apps.crm_api.models.contact import Contact
from apps.crm_api.models.deal import Deal, DealStatus
from apps.crm_api.models.lead import Lead
from apps.crm_api.models.task import Task, TaskStatus
from apps.crm_api.services import automation_steps as steps
from apps.crm_api.services.automation_steps import Ctx, Done, StepError
from apps.crm_api.services.work import IST
from shared.auth_rbac import levels
from shared.auth_rbac.plans import allows, is_expired
from shared.config.settings import get_settings
from shared.db import session as db_session
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.timezones import zone_for

log = logging.getLogger("orion.automation")
MAX_DEPTH = 3
MAX_STEPS = 60
LEASE = timedelta(minutes=5)
GRACE = timedelta(hours=2)  # a schedule missed by more than this waits for its next time
RETRY = {"immediate": 0, "1-minute": 1, "5-minutes": 5, "1-hour": 60}
OPEN = ("queued", "running", "waiting")
#: The settings a run carries with it, so a run already going keeps the ones it started with.
SETTINGS = (
    "retryPolicy", "maxRetries", "executionPolicy", "failureThreshold", "timeoutMs", "concurrencyLimit",
    "notifyOnFailure", "notifyOnPause", "notifyOnRecovery", "notifyOnSuccess",
)  # fmt: skip
#: Steps where Nova reads and writes: they are given longer than the step timeout.
SLOW = frozenset({"Ask Your Data", "AI / Nova Action", "Draft Email Reply"})
KEEP_DAYS = 90  # run history, unless the automation says otherwise


# ── noticing changes ──────────────────────────────────────────────────────
def _changed(obj: Any, *names: str) -> bool:
    attrs = inspect(obj).attrs
    return any(attrs[n].history.has_changes() for n in names)


def _kinds(obj: Any, new: bool) -> list[str]:
    if isinstance(obj, Lead):
        if new:
            return ["Lead Created"]
        edited = _changed(obj, "first_name", "last_name", "email", "phone", "company_name", "source", "status", "score", "owner_id")  # fmt: skip
        return ["Lead Updated"] * edited + ["Lead Status Changed"] * _changed(obj, "status")
    if isinstance(obj, Deal):
        if new:
            return ["Deal Created"]
        status = obj.status if _changed(obj, "status") else None
        return (
            ["Deal Stage Changed"] * _changed(obj, "stage_id")
            + ["Deal Won"] * (status == DealStatus.WON)
            + ["Deal Lost"] * (status == DealStatus.LOST)
        )
    if isinstance(obj, Contact):
        return ["Contact Created" if new else "Contact Updated"]
    if isinstance(obj, Task):
        if new:
            return ["Task Created"]
        return ["Task Completed"] * (_changed(obj, "status") and obj.status == TaskStatus.COMPLETED)
    return []


_NOTE = text(
    "INSERT INTO automation_events (workspace_id, kind, record_type, record_id, depth, caused_by) "
    "SELECT :w, CAST(:k AS varchar), :t, :r, :d, :c FROM automation_stores "
    "WHERE workspace_id = :w AND jsonb_exists(listening, CAST(:k AS varchar))"
)


async def note(db: AsyncSession, workspace_id: uuid.UUID, kind: str, record_id: uuid.UUID) -> None:
    """Something happened that ORION's own change watcher can't see (a GitHub webhook,
    saved with plain SQL). Queued with the change, so it runs once it is saved."""
    done = await db.execute(_NOTE, {"w": workspace_id, "k": kind, "t": steps.TRIGGERS[kind], "r": record_id, "d": 0, "c": None})
    if getattr(done, "rowcount", 0):
        db.sync_session.info["automation_due"] = True


def _after_flush(session: Session, _context: Any) -> None:
    caused_by, depth = session.info.get("automation", (None, 0))
    if depth > MAX_DEPTH:
        return
    for objects, new in ((session.new, True), (session.dirty, False)):
        for obj in objects:
            if not isinstance(obj, (Lead, Deal, Contact, Task)):
                continue
            for kind in _kinds(obj, new):
                done = session.connection().execute(
                    _NOTE,
                    {"w": obj.workspace_id, "k": kind, "t": steps.TRIGGERS[kind], "r": obj.id, "d": depth, "c": caused_by},
                )  # fmt: skip
                if done.rowcount:
                    session.info["automation_due"] = True


_soon: set[asyncio.Task[None]] = set()


def _after_commit(session: Session) -> None:
    if session.info.pop("automation_due", False):
        work_soon()


def work_soon() -> None:
    """Start on it now, in this process. Skipped where no event loop stays
    around (Celery); the scheduler picks it up there."""
    if db_session._pooling_disabled or get_settings().environment == "test" or _soon:
        return
    try:
        task = asyncio.get_running_loop().create_task(_work_quietly())
    except RuntimeError:
        return
    _soon.add(task)
    task.add_done_callback(_soon.discard)


async def _work_quietly() -> None:
    try:
        await asyncio.sleep(0.2)  # let a burst of changes gather
        await work()
    except Exception:
        log.exception("automations: working failed; the scheduler will try again")


event.listen(Session, "after_flush", _after_flush)
event.listen(Session, "after_commit", _after_commit)


# ── the workflows ─────────────────────────────────────────────────────────
def active(document: dict[str, Any]) -> list[dict[str, Any]]:
    return [
        a for a in document.get("automations") or [] if isinstance(a, dict) and a.get("status") == "Active"
    ]


def trigger_of(automation: dict[str, Any]) -> dict[str, Any] | None:
    return next((n for n in automation.get("nodes") or [] if n.get("category") == "trigger"), None)


def listening(document: dict[str, Any]) -> list[str]:
    return sorted({t["type"] for a in active(document) if (t := trigger_of(a))})


def graph_of(a: dict[str, Any]) -> dict[str, Any]:
    s = a.get("settings") or {}
    return {
        "name": a.get("name") or "Automation",
        "nodes": a.get("nodes") or [],
        "edges": a.get("edges") or [],
        "settings": {k: s.get(k) for k in SETTINGS},
        # Set by the server when someone saves the workflow (routers/automation_store.py),
        # never by the browser: whose access "Ask Your Data" uses.
        "run_as": a.get("runAs"),
    }


async def may_change(db: AsyncSession, workspace_id: uuid.UUID, user_id: uuid.UUID | None) -> bool:
    """Whether steps that change things may run as this person, as of now.

    None (saved by an API key, or before automations ran as someone) keeps
    working as it always did; a person needs automations:write or automations:act.
    """
    if user_id is None:
        return True
    from shared.auth_rbac.service import AuthService

    p = await AuthService(db, workspace_id).load_principal(user_id)
    return p is not None and bool({"automations:write", "automations:act"} & p.permissions)


def run_as_of(run: AutomationRun) -> uuid.UUID | None:
    try:
        return uuid.UUID(str((run.graph or {}).get("run_as")))
    except ValueError:
        return None


async def store_of(db: AsyncSession, workspace_id: uuid.UUID, *, lock: bool = False) -> AutomationStore | None:
    q = select(AutomationStore).where(AutomationStore.workspace_id == workspace_id)
    return (await db.execute(q.with_for_update() if lock else q)).scalar_one_or_none()


async def find(db: AsyncSession, workspace_id: uuid.UUID, automation_id: str) -> dict[str, Any] | None:
    store = await store_of(db, workspace_id)
    rows = (store.document.get("automations") or []) if store else []
    return next((a for a in rows if a.get("id") == automation_id), None)


def month_start(now: datetime | None = None) -> datetime:
    return (now or datetime.now(UTC)).astimezone(IST).replace(day=1, hour=0, minute=0, second=0, microsecond=0)


async def refusal(db: AsyncSession, workspace_id: uuid.UUID) -> str | None:
    """Why this workspace can't run automations right now, if it can't."""
    w = await db.get(Workspace, workspace_id)
    if w is None or is_expired(w):
        return "Your ORION plan has ended"
    if not allows(w, "automation"):
        return "Running automations is part of ORION Pro, or the Automation add-on"
    limit = (w.entitlements or {}).get("automation_runs") if w.plan else None
    if limit is not None:
        used = await db.execute(
            select(func.count()).select_from(AutomationRun).where(
                AutomationRun.workspace_id == workspace_id, AutomationRun.mode == "live",
                AutomationRun.status != "cancelled", AutomationRun.created_at >= month_start(),
            )
        )  # fmt: skip
        if used.scalar_one() >= int(limit):
            return f"This month’s {int(limit):,} automation runs are used up"
    return None


def new_run(a: dict[str, Any], workspace_id: uuid.UUID, mode: str, **kw: Any) -> AutomationRun:
    trigger = trigger_of(a)
    return AutomationRun(
        workspace_id=workspace_id, automation_id=str(a["id"])[:64], mode=mode, status="queued",
        graph=graph_of(a), next_node=trigger["id"] if trigger else None, steps=[],
        created_at=datetime.now(UTC), **kw,
    )  # fmt: skip


# ── events and schedules become runs ──────────────────────────────────────
async def _take_events(db: AsyncSession) -> int:
    picked = (
        select(AutomationEvent.id).order_by(AutomationEvent.created_at).limit(50).with_for_update(skip_locked=True)
    )
    rows = (
        await db.execute(delete(AutomationEvent).where(AutomationEvent.id.in_(picked)).returning(
            AutomationEvent.workspace_id, AutomationEvent.kind, AutomationEvent.record_type,
            AutomationEvent.record_id, AutomationEvent.depth, AutomationEvent.caused_by,
        ))
    ).all()  # fmt: skip
    seen: set[tuple[str, uuid.UUID]] = set()
    for e in rows:
        store = await store_of(db, e.workspace_id)
        for a in active(store.document if store else {}):
            trigger = trigger_of(a)
            if not trigger or trigger["type"] != e.kind or a["id"] == e.caused_by or (a["id"], e.record_id) in seen:
                continue
            seen.add((a["id"], e.record_id))  # several edits saved together are one run
            no = await refusal(db, e.workspace_id)
            found = await steps.load(db, e.workspace_id, e.record_type, e.record_id)
            run = new_run(
                a, e.workspace_id, "live", record_type=e.record_type, record_id=e.record_id,
                record_name=found[0] if found else "", data=found[1] if found else {}, depth=e.depth,
            )  # fmt: skip
            if no:
                run.status, run.error, run.finished_at = "cancelled", no, datetime.now(UTC)
            db.add(run)
            await db.flush()
    await db.commit()
    return len(rows)


def slot_of(schedule: str, now: datetime, tz: Any = IST) -> datetime | None:
    """The latest time, up to now, that this schedule was due, on the company's own clock."""
    return steps.schedule_slot(schedule, now, tz)


async def start_scheduled(db: AsyncSession, now: datetime | None = None) -> int:
    now, made = now or datetime.now(UTC), 0
    stores = (
        await db.execute(
            select(AutomationStore).where(func.jsonb_exists(AutomationStore.listening, "Scheduled Trigger"))
        )
    ).scalars()
    for store in list(stores):
        tz = zone_for(None, await db.get(Workspace, store.workspace_id))
        for a in active(store.document):
            trigger = trigger_of(a)
            if not trigger or trigger["type"] != "Scheduled Trigger":
                continue
            slot = slot_of(str((trigger.get("config") or {}).get("schedule")), now, tz)
            try:
                since = datetime.fromisoformat(str(a.get("activatedAt") or a["updatedAt"]).replace("Z", "+00:00"))
            except (KeyError, ValueError):
                continue
            if slot is None or slot < since or now - slot > GRACE:
                continue
            no = await refusal(db, store.workspace_id)
            done = await db.execute(
                insert(AutomationRun)
                .values(
                    workspace_id=store.workspace_id, automation_id=str(a["id"])[:64], mode="live",
                    status="cancelled" if no else "queued", error=no, graph=graph_of(a), next_node=trigger["id"],
                    record_name=str((trigger.get("config") or {}).get("schedule")), slot=slot.isoformat(),
                    data={"today": slot.astimezone(tz).date().isoformat()},
                )
                .on_conflict_do_nothing(constraint="uq_automation_runs_slot")
            )  # fmt: skip
            made += done.rowcount  # type: ignore[attr-defined]
    await db.commit()
    return made


# ── running ───────────────────────────────────────────────────────────────
async def _claim(db: AsyncSession, run_id: uuid.UUID | None = None) -> AutomationRun | None:
    now = datetime.now(UTC)
    ready = or_(
        AutomationRun.status == "queued",
        and_(AutomationRun.status == "waiting", AutomationRun.resume_at <= now),
        and_(AutomationRun.status == "running", AutomationRun.lease_until < now),
    )
    q = select(AutomationRun).where(ready).order_by(AutomationRun.created_at).limit(1 if run_id else 25)
    if run_id:
        q = q.where(AutomationRun.id == run_id)
    waiting = (await db.execute(q.with_for_update(skip_locked=True))).scalars().all()
    busy: dict[str, int] = {}
    for run in waiting:
        # At most `concurrencyLimit` runs of one automation at a time: the rest keep their place in line.
        if run_id is None and run.mode == "live" and not await _has_room(db, run, now, busy):
            continue
        run.status, run.lease_until = "running", now + LEASE
        await db.commit()
        return run
    await db.rollback()
    return None


async def _has_room(db: AsyncSession, run: AutomationRun, now: datetime, busy: dict[str, int]) -> bool:
    key = f"{run.workspace_id}:{run.automation_id}"
    if key not in busy:
        busy[key] = (
            await db.execute(
                select(func.count()).select_from(AutomationRun).where(
                    AutomationRun.workspace_id == run.workspace_id, AutomationRun.automation_id == run.automation_id,
                    AutomationRun.mode == "live", AutomationRun.status == "running",
                    AutomationRun.lease_until >= now, AutomationRun.id != run.id,
                )
            )
        ).scalar_one()  # fmt: skip
    most = (run.graph.get("settings") or {}).get("concurrencyLimit")
    try:
        most = max(1, min(int(5 if most is None else most), 50))
    except (TypeError, ValueError):
        most = 5
    return busy[key] < most


def _finish(run: AutomationRun, status: str, error: str | None = None) -> None:
    run.status, run.error, run.next_node = status, (error or None) and str(error)[:500], None
    run.finished_at, run.resume_at, run.lease_until = datetime.now(UTC), None, None


def _log(run: AutomationRun, node: dict[str, Any], began: datetime, status: str, said: str, **kw: Any) -> None:
    step = {
        "id": str(uuid.uuid4()), "nodeId": node["id"], "nodeTitle": node.get("title") or node["type"],
        "type": node["type"], "status": status, "startedAt": began.isoformat(),
        "durationMs": round((datetime.now(UTC) - began).total_seconds() * 1000), "message": said,
        **{k: v for k, v in kw.items() if v is not None},
    }  # fmt: skip
    kept = run.steps[:-1] if run.steps and run.steps[-1]["status"] == "Running" else run.steps
    run.steps = [*kept, step]


def _next(run: AutomationRun, node_id: str, label: str | None = None) -> str | None:
    out = [e for e in run.graph["edges"] if e["source"] == node_id]
    if label is not None:
        out = [e for e in out if e.get("label") == label]
    return out[0]["target"] if out else None


async def execute(db: AsyncSession, run: AutomationRun) -> None:
    """Do steps until it ends, waits or fails. Each step is its own transaction."""
    run_id, live = run.id, run.mode == "live"
    db.info["automation"] = (run.automation_id, run.depth + 1)
    try:
        if live and not await _may_continue(db, run):
            return
        if run.record_type and run.record_id:  # it may have changed while waiting
            fresh = await steps.load(db, run.workspace_id, run.record_type, run.record_id)
            if fresh:
                run.data = {**run.data, **fresh[1]}
        if run.steps and run.steps[-1]["status"] == "Running":
            last = run.steps[-1]
            node = {"id": last["nodeId"], "title": last["nodeTitle"], "type": last["type"]}
            why = "ORION restarted during this step. It wasn't repeated, so nothing is sent twice"
            _log(run, node, datetime.now(UTC), "Failed", why)
            _finish(run, "failed", why)
            await db.commit()
            return
        nodes = {n["id"]: n for n in run.graph["nodes"]}
        while run.status == "running":
            node = nodes.get(run.next_node or "")
            if node is None or len(run.steps) >= MAX_STEPS:
                _finish(run, "success" if node is None else "failed", None if node is None else "Too many steps")
                break
            began = datetime.now(UTC)
            try:
                await _step(db, run, node, began, live)
                await db.commit()
            except StepError as exc:
                await db.rollback()
                run = await db.get_one(AutomationRun, run_id, populate_existing=True)
                _failed(run, node, began, exc)
                await db.commit()
            except Exception:
                log.exception("automations: step %s failed", node.get("type"))
                await db.rollback()
                run = await db.get_one(AutomationRun, run_id, populate_existing=True)
                _failed(run, node, began, StepError("Something went wrong in this step"))
                await db.commit()
        if live and run.status in ("failed", "success"):
            await _afterwards(db, run)
        await db.commit()
    finally:
        db.info.pop("automation", None)


async def _may_continue(db: AsyncSession, run: AutomationRun) -> bool:
    a = await find(db, run.workspace_id, run.automation_id)
    cancelled = None
    if a is None:
        cancelled = "The automation was deleted"
    elif a.get("status") in ("Paused", "Error") and run.graph["settings"].get("executionPolicy") == "cancel-running":
        cancelled = "The automation was paused"
    if cancelled:
        _finish(run, "cancelled", cancelled)
        await db.commit()
    return cancelled is None


async def _step(db: AsyncSession, run: AutomationRun, node: dict[str, Any], began: datetime, live: bool) -> None:
    kind, cfg = node["type"], node.get("config") or {}
    if node.get("category") == "trigger":
        about = f": {run.record_name}" if run.record_name else ""
        _log(run, node, began, "Success", f"Started{about}")
        run.next_node = _next(run, node["id"])
    elif kind in ("Condition", "Filter"):
        hit, said = steps.matches(cfg.get("conditions") or [], run.data)
        if kind == "Condition":
            _log(run, node, began, "Success", f"{'Yes' if hit else 'No'}: {said}", branch="TRUE" if hit else "FALSE")
            run.next_node = _next(run, node["id"], "TRUE" if hit else "FALSE")
        else:
            _log(run, node, began, "Success", f"{'Passed' if hit else 'Stopped here'}: {said}")
            run.next_node = _next(run, node["id"]) if hit else None
    elif kind == "Wait / Delay":
        unit, n = str(cfg.get("delayUnit") or "days"), max(1, min(int(cfg.get("delayValue") or 1), 10_000))
        until = datetime.now(UTC) + min(timedelta(**{unit: n}), timedelta(days=365))
        run.next_node = _next(run, node["id"])
        length = f"{n} {unit[:-1] if n == 1 else unit}"
        if live:
            _log(run, node, began, "Success", f"Waiting {length}, until {until.astimezone(IST):%d %b, %H:%M}")
            run.status, run.resume_at, run.lease_until = "waiting", until, None
        else:
            _log(run, node, began, "Success", f"Would wait {length}")
    elif kind == "Wait for Approval":
        await _approval(db, run, node, began, live)
    elif kind == "Stop Workflow":
        _log(run, node, began, "Success", "Stopped here")
        run.next_node = None
    else:
        action = steps.ACTIONS.get(kind)
        if action is None:
            raise StepError(f"“{kind}” isn't available yet")
        if live and kind in steps.CHANGES and not await may_change(db, run.workspace_id, run_as_of(run)):
            raise StepError(
                f"“{node.get('title') or kind}” changes things, and whoever saved this automation may no longer "
                "use such steps. An Admin can give it back in the team's Access."
            )
        if action.external and live:
            _log(run, node, began, "Running", "Working on it")
            run.lease_until = datetime.now(UTC) + LEASE
            await db.commit()
        ctx = Ctx(
            db, run.workspace_id, dict(run.data), run.record_type, run.record_id, live,
            automation_id=run.automation_id, automation_name=str((run.graph or {}).get("name") or ""),
            run_as=run_as_of(run), run_id=run.id,
        )  # fmt: skip
        limit = _timeout(run, kind)
        try:
            done: Done = await asyncio.wait_for(action.run(ctx, cfg), limit)
        except TimeoutError as exc:
            raise StepError(f"This step took longer than {limit:.0f} seconds and was stopped", retry=True) from exc
        _log(run, node, began, "Success", done.said, href=done.href if live else None, output=done.output)
        if done.data:
            run.data = {**run.data, **done.data}
        run.next_node, run.attempts = _next(run, node["id"]), 0


def approval_key(node_id: str) -> str:
    return f"approval.{node_id}"


async def _approval(db: AsyncSession, run: AutomationRun, node: dict[str, Any], began: datetime, live: bool) -> None:
    """The run stops here until the person named says yes or no in ORION. With no
    answer in time it is cancelled: nothing after this step happens unapproved."""
    from apps.crm_api.services import notify as nt

    cfg, key = node.get("config") or {}, approval_key(node["id"])
    title = node.get("title") or "Approval"
    who = await steps.person(db, run.workspace_id, str(cfg.get("assignee") or ""), run.data)
    whom = (who.full_name or who.email) if who else "an Admin or Owner"
    try:
        hours = max(1, min(int(cfg.get("approvalHours") or 72), 720))
    except (TypeError, ValueError):
        hours = 72
    if not live:
        _log(run, node, began, "Success", f"Would wait for {whom} to approve")
        run.next_node = _next(run, node["id"])
        return
    said = run.data.get(key)
    by, note = str(run.data.get(f"{key}.by") or "someone"), str(run.data.get(f"{key}.note") or "")
    if said == "approved":
        _log(run, node, began, "Success", f"Approved by {by}" + (f": {note}" if note else ""))
        run.next_node = _next(run, node["id"])
    elif said == "rejected":
        why = f"Rejected by {by}" + (f": {note}" if note else "")
        _log(run, node, began, "Cancelled", why)
        _finish(run, "cancelled", why)
    elif said == "pending":
        why = f"Nobody answered “{title}” within {hours} hours"
        _log(run, node, began, "Cancelled", why)
        _finish(run, "cancelled", why)
    else:
        if who is None:
            asked = set((await db.execute(
                select(User.id).where(User.workspace_id == run.workspace_id, User.is_active.is_(True), User.level >= levels.ADMIN)
            )).scalars())  # fmt: skip
        else:
            asked = {who.id}
        until = datetime.now(UTC) + timedelta(hours=hours)
        facts = [("Automation", str(run.graph.get("name") or "Automation"))]
        if run.record_name:
            facts.append(("About", str(run.record_name)[:200]))
        facts.append(("Answer by", f"{until.astimezone(IST):%d %b, %H:%M}"))
        await nt.notify(
            db, workspace_id=run.workspace_id, users=asked, category="automation", event="automation.approval",
            title=f"Your approval is needed: {title}"[:200],
            body=steps.render(str(cfg.get("message") or ""), run.data)[:600] or "A run is waiting for your yes or no before it goes on.",
            facts=facts, link=f"/approvals/{run.automation_id}/{run.id}", entity_id=run.id,
            dedupe_key=f"automation:{run.id}:approval:{node['id']}",
        )  # fmt: skip
        _log(run, node, began, "Waiting", f"Waiting for {whom} to approve", approval=True)
        run.data = {**run.data, key: "pending", f"{key}.who": str(who.id) if who else ""}
        run.status, run.resume_at, run.lease_until = "waiting", until, None


def _timeout(run: AutomationRun, kind: str) -> float:
    """How long one step may take, in seconds (the automation's own setting, within reason)."""
    raw = (run.graph.get("settings") or {}).get("timeoutMs")
    try:
        secs = max(5.0, min(float(60_000 if raw is None else raw) / 1000, 300.0))
    except (TypeError, ValueError):
        secs = 60.0
    return max(secs, 150.0) if kind in SLOW else secs


def _failed(run: AutomationRun, node: dict[str, Any], began: datetime, exc: StepError) -> None:
    settings = run.graph.get("settings") or {}
    most = settings.get("maxRetries")
    if run.mode == "live" and exc.retry and run.attempts < min(int(3 if most is None else most), 10):
        run.attempts += 1
        at = datetime.now(UTC) + timedelta(minutes=RETRY.get(str(settings.get("retryPolicy")), 5))
        _log(run, node, began, "Waiting", f"{exc}. Trying again at {at.astimezone(IST):%H:%M} (attempt {run.attempts + 1})")
        run.status, run.resume_at, run.lease_until = "waiting", at, None
        return
    if str((node.get("config") or {}).get("onFail") or "") == "continue" and node.get("category") != "trigger":
        # This step is set not to hold the rest up: it is shown as failed, and the run goes on.
        _log(run, node, began, "Failed", f"{exc}. The run carried on, as this step is set to")
        run.next_node, run.attempts = _next(run, node["id"]), 0
        return
    _log(run, node, began, "Failed", str(exc))
    _finish(run, "failed", str(exc))


async def _tell(db: AsyncSession, run: AutomationRun, event: str, title: str, body: str) -> None:
    """Whoever saved the automation, and every Admin and Owner: in ORION, and by
    email unless they switched Automations emails off."""
    from apps.crm_api.services import notify as nt  # it sends the emails; nothing here waits on it

    admins = await db.execute(
        select(User.id).where(
            User.workspace_id == run.workspace_id, User.is_active.is_(True), User.level >= levels.ADMIN
        )
    )
    last = next((x for x in reversed(run.steps or []) if x.get("status") in ("Failed", "Waiting")), None)
    facts = [("Automation", str(run.graph.get("name") or "Automation"))]
    if run.record_name:
        facts.append(("Started by", str(run.record_name)[:200]))
    if event in ("failed", "paused") and last:
        facts.append(("Step", str(last.get("nodeTitle") or last.get("type"))[:200]))
    if event in ("failed", "paused") and run.error:
        facts.append(("Why", str(run.error)[:300]))
    await nt.notify(
        db,
        workspace_id=run.workspace_id,
        users={*admins.scalars(), run_as_of(run)},
        category="automation",
        event=f"automation.{event}",
        title=title,
        body=body,
        facts=facts,
        link=f"/automations/{run.automation_id}/runs",
        entity_id=run.id,
        dedupe_key=f"automation:{run.id}:{event}",
    )


async def _afterwards(db: AsyncSession, run: AutomationRun) -> None:
    """A live run has ended. Switch the automation off if it keeps failing, and
    tell people what its settings say they want to hear about."""
    on = run.graph.get("settings") or {}
    name = str(run.graph.get("name") or "Automation")
    try:
        if run.status == "failed":
            paused = await _stop_if_failing(db, run)
            if on.get("notifyOnFailure") is not False:
                await _tell(db, run, "failed", f"Automation failed: {name}", "A run stopped at a step that couldn't be done.")
            if paused and on.get("notifyOnPause") is not False:
                await _tell(
                    db, run, "paused", f"Automation switched off: {name}",
                    "It failed several times in a row, so ORION switched it off. Fix it, then activate it again.",
                )  # fmt: skip
            return
        if on.get("notifyOnSuccess"):
            await _tell(db, run, "success", f"Automation ran: {name}", "It finished without a problem.")
        if on.get("notifyOnRecovery") is not False:
            before = (
                await db.execute(
                    select(AutomationRun.status).where(
                        AutomationRun.workspace_id == run.workspace_id, AutomationRun.automation_id == run.automation_id,
                        AutomationRun.mode == "live", AutomationRun.status.in_(("success", "failed")),
                        AutomationRun.id != run.id,
                    ).order_by(AutomationRun.finished_at.desc()).limit(1)
                )
            ).scalar_one_or_none()  # fmt: skip
            if before == "failed":
                await _tell(db, run, "recovered", f"Automation is working again: {name}", "Its last run failed; this one finished.")
    except Exception:  # telling people must never undo or fail the run itself
        log.exception("automations: couldn't send the notice for run %s", run.id)


async def purge(db: AsyncSession, now: datetime | None = None) -> int:
    """Delete finished runs older than each automation keeps them for (30 to 365
    days, 90 unless it says otherwise). Runs still going are never touched."""
    now, gone = now or datetime.now(UTC), 0
    done = AutomationRun.finished_at.is_not(None)
    stores = (await db.execute(select(AutomationStore))).scalars().all()
    for store in stores:
        own: dict[str, int] = {}
        for a in store.document.get("automations") or []:
            try:
                own[str(a["id"])[:64]] = max(30, min(int((a.get("settings") or {}).get("auditRetentionDays") or KEEP_DAYS), 365))
            except (KeyError, TypeError, ValueError):
                continue
        mine = AutomationRun.workspace_id == store.workspace_id
        for days in sorted(set(own.values())):
            ids = [k for k, v in own.items() if v == days]
            r = await db.execute(
                delete(AutomationRun).where(mine, done, AutomationRun.automation_id.in_(ids), AutomationRun.finished_at < now - timedelta(days=days))
            )  # fmt: skip
            gone += r.rowcount  # type: ignore[attr-defined]
        r = await db.execute(
            delete(AutomationRun).where(mine, done, AutomationRun.automation_id.not_in(list(own) or [""]), AutomationRun.finished_at < now - timedelta(days=KEEP_DAYS))
        )  # fmt: skip
        gone += r.rowcount  # type: ignore[attr-defined]
    await db.commit()
    return gone


async def _stop_if_failing(db: AsyncSession, run: AutomationRun) -> bool:
    """Several failures in a row: pause it, so it stops failing on every record.
    Returns whether it was switched off just now."""
    most = int((run.graph.get("settings") or {}).get("failureThreshold") or 3)
    recent = (
        await db.execute(
            select(AutomationRun.status).where(
                AutomationRun.workspace_id == run.workspace_id, AutomationRun.automation_id == run.automation_id,
                AutomationRun.mode == "live", AutomationRun.status.in_(("success", "failed")),
            ).order_by(AutomationRun.finished_at.desc()).limit(most)
        )
    ).scalars().all()  # fmt: skip
    if len(recent) < most or any(s != "failed" for s in recent):
        return False
    store = await store_of(db, run.workspace_id, lock=True)
    if store is None:
        return False
    was_on = any(a.get("id") == run.automation_id and a.get("status") == "Active" for a in store.document.get("automations") or [])
    rows = [
        {**a, "status": "Error"} if a.get("id") == run.automation_id and a.get("status") == "Active" else a
        for a in store.document.get("automations") or []
    ]
    store.document = {**store.document, "automations": rows}
    store.listening, store.version = listening(store.document), store.version + 1
    return was_on


_purged_at = 0.0


async def _purge_now_and_then() -> None:
    """Old run history goes about once an hour, from whichever process gets there."""
    global _purged_at
    if time.monotonic() - _purged_at < 3600:
        return
    _purged_at = time.monotonic()
    try:
        async with db_session.get_sessionmaker()() as db:
            await purge(db)
    except Exception:
        log.exception("automations: clearing old runs failed")


async def work(limit: int = 200) -> int:
    """Everything that's due now. Safe to call from anywhere, any number of times."""
    done = 0
    await _purge_now_and_then()
    async with db_session.get_sessionmaker()() as db:
        await start_scheduled(db)
    while done < limit:
        async with db_session.get_sessionmaker()() as db:
            events = await _take_events(db)
        async with db_session.get_sessionmaker()() as db:
            run = await _claim(db)
            if run is not None:
                await execute(db, run)
                done += 1
            elif not events:
                return done
    return done


async def _read_mail_quietly() -> None:
    """The company inbox, read here when there is no worker (it reads only what is due)."""
    from apps.crm_api.services import mail  # it notes new emails here, so it imports us

    try:
        await mail.sync_due()
    except Exception:
        log.exception("automations: reading mail failed")


async def automation_ticker() -> None:
    """For a single local server without Celery: do the scheduler's job here."""
    while get_settings().automation_ticker:
        await _read_mail_quietly()
        await _work_quietly()
        await asyncio.sleep(20)


# ── trying it out ─────────────────────────────────────────────────────────
SAMPLE: dict[str, dict[str, Any]] = {
    "lead": {"lead.first_name": "Asha", "lead.last_name": "Verma", "lead.name": "Asha Verma", "lead.email": "asha@example.com",
             "lead.company": "Sample Company", "lead.source": "Website", "lead.score": 85, "lead.status": "NEW"},
    "deal": {"deal.name": "Sample deal", "deal.amount": 50000.0, "deal.stage": "Proposal", "deal.status": "OPEN",
             "deal.company": "Sample Company", "deal.contact": "Asha Verma", "deal.email": "asha@example.com"},
    "contact": {"contact.first_name": "Asha", "contact.last_name": "Verma", "contact.name": "Asha Verma",
                "contact.email": "asha@example.com", "contact.company": "Sample Company"},
    "task": {"task.title": "Sample task", "task.priority": "medium", "task.stage": "todo", "task.kind": "task"},
    "pull": {"github.repo": "acme/app", "pull.number": 42, "pull.title": "Add saved cards", "pull.author": "octocat",
             "pull.state": "open", "pull.branch": "42-saved-cards", "pull.base": "main", "pull.merged": "no",
             "pull.url": "https://github.com/acme/app/pull/42"},
    "issue": {"github.repo": "acme/app", "issue.number": 7, "issue.title": "Checkout button does nothing",
              "issue.author": "octocat", "issue.state": "open", "issue.labels": "bug", "issue.url": "https://github.com/acme/app/issues/7"},
    "email": {"email.from": "asha@example.org", "email.name": "Asha Verma", "email.subject": "Pricing for 20 seats",
              "email.body": "Hello, could you share your pricing for a team of 20? Thanks, Asha", "email.tag": "inbox",
              "email.domain": "example.org", "email.words": 14},
    "commit": {"github.repo": "acme/app", "commit.title": "Fix rounding in totals", "commit.message": "Fix rounding in totals",
               "commit.sha": "a1b2c3d", "commit.author": "Octo Cat", "commit.branch": "main",
               "commit.url": "https://github.com/acme/app/commit/a1b2c3d"},
}  # fmt: skip


async def try_out(db: AsyncSession, workspace_id: uuid.UUID, a: dict[str, Any]) -> AutomationRun:
    """A dry run on the newest matching record (or a sample): nothing is changed or sent."""
    trigger = trigger_of(a)
    kind = steps.TRIGGERS.get(trigger["type"], "") if trigger else ""
    name, data, record_id = "Sample", dict(SAMPLE.get(kind, {"today": datetime.now(IST).date().isoformat()})), None
    if kind:
        model = steps.RECORDS[kind]
        newest = select(model.id).where(model.workspace_id == workspace_id).order_by(model.created_at.desc()).limit(1)
        record_id = (await db.execute(newest)).scalar_one_or_none()
        found = await steps.load(db, workspace_id, kind, record_id) if record_id else None
        if found:
            name, data = found
    run = new_run(a, workspace_id, "test", record_type=kind or None, record_id=record_id, record_name=name, data=data)
    run.status = "running"
    db.add(run)
    await db.commit()
    await execute(db, run)
    return await db.get_one(AutomationRun, run.id, populate_existing=True)


__all__ = [
    "LEASE", "OPEN", "active", "approval_key", "automation_ticker", "execute", "find", "graph_of", "listening", "may_change", "new_run",
    "note", "refusal",
    "run_as_of", "slot_of",
    "start_scheduled", "store_of", "trigger_of", "try_out", "work", "work_soon",
]  # fmt: skip
