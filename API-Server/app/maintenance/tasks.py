# app/maintenance/tasks.py
#
# The shared task record for Bolt (Lead Developer) and Remy (Maintenance
# Specialist): one row per engineering task, with explicit, audited state
# transitions, a deduplicated message thread both agents (and the user) write
# to, and a lease so a step never runs twice when events repeat.
#
#   NEW → ANALYZING → APPROACH_PROPOSED ─(user approves)→ IMPLEMENTING
#     → VALIDATING ─(quality gate fails)→ RETRYING → IMPLEMENTING …
#                  ─(retries used up)→ BLOCKED
#                  ─(gate passes)→ AWAITING_APPROVAL ─(admin publishes)→ COMPLETE
#                                                     ─(declined)→ PARTIALLY_COMPLETE
#   ANALYZING → BLOCKED (not a code change / no source / can't reproduce)
#   any open state → BLOCKED (cancelled by the user)
#
# Bolt's quality gate (task.quality_gate) and Remy's health gate
# (task.health_gate) are tracked separately: passing checks on a preview
# doesn't prove the live site recovered, and a recovered site doesn't prove
# the change was right.

from __future__ import annotations

import logging
import os
import threading
from datetime import timedelta
from typing import Optional

from sqlalchemy import or_
from sqlalchemy import update as sql_update
from sqlalchemy.exc import IntegrityError
from sqlmodel import select

from app.maintenance.models import MaintProject, MaintTask, MaintTaskMessage, iso, utcnow
from app.maintenance.service import MaintError, audit, log_activity, session

log = logging.getLogger("aakaario.maintenance.tasks")

STATUSES = ("NEW", "ANALYZING", "APPROACH_PROPOSED", "AWAITING_APPROVAL", "IMPLEMENTING", "VALIDATING", "RETRYING", "COMPLETE", "BLOCKED", "PARTIALLY_COMPLETE")
TERMINAL = ("COMPLETE", "BLOCKED", "PARTIALLY_COMPLETE")
TRANSITIONS = {
    "NEW": {"ANALYZING", "BLOCKED"},
    "ANALYZING": {"APPROACH_PROPOSED", "BLOCKED"},
    "APPROACH_PROPOSED": {"IMPLEMENTING", "BLOCKED"},
    "IMPLEMENTING": {"VALIDATING", "BLOCKED"},
    "VALIDATING": {"AWAITING_APPROVAL", "RETRYING", "BLOCKED", "PARTIALLY_COMPLETE"},
    "RETRYING": {"IMPLEMENTING", "BLOCKED"},
    "AWAITING_APPROVAL": {"COMPLETE", "PARTIALLY_COMPLETE", "BLOCKED"},
}
OWNER = {"NEW": "bolt", "ANALYZING": "bolt", "APPROACH_PROPOSED": "user", "IMPLEMENTING": "bolt", "VALIDATING": "bolt", "RETRYING": "bolt",
         "AWAITING_APPROVAL": "user", "COMPLETE": "miso", "BLOCKED": "user", "PARTIALLY_COMPLETE": "user"}
LEASE = timedelta(minutes=15)


def max_retries() -> int:
    try:
        return max(0, min(5, int(os.getenv("MAINT_BOLT_MAX_RETRIES") or 2)))
    except ValueError:
        return 2


def public(t: MaintTask, messages: Optional[list] = None) -> dict:
    return {
        "id": t.id, "project_id": t.project_id, "incident_id": t.incident_id, "parent_task_id": t.parent_task_id, "title": t.title,
        "status": t.status, "owner": t.owner, "handoff": t.handoff, "review": t.review, "approach": t.approach, "attempts": t.attempts,
        "retry_count": t.retry_count, "max_retries": t.max_retries, "failure_reason": t.failure_reason, "approvals": t.approvals,
        "quality_gate": t.quality_gate, "health_gate": t.health_gate, "final_report": t.final_report, "transitions": t.transitions,
        "created_by": t.created_by, "created_at": iso(t.created_at), "updated_at": iso(t.updated_at),
        "messages": [{"agent": m.agent, "kind": m.kind, "text": m.text, "data": m.data, "at": iso(m.at)} for m in messages] if messages is not None else None,
    }


def get(task_id: str, project_id: Optional[str] = None) -> MaintTask:
    with session() as s:
        t = s.get(MaintTask, task_id)
        if not t or (project_id and t.project_id != project_id):
            raise MaintError("NOT_FOUND", "Task not found.", 404)
        return MaintTask.model_validate(t.model_dump())


def detail(project_id: str, task_id: str) -> dict:
    t = get(task_id, project_id)
    with session() as s:
        msgs = s.exec(select(MaintTaskMessage).where(MaintTaskMessage.task_id == task_id).order_by(MaintTaskMessage.at, MaintTaskMessage.id)).all()  # type: ignore[arg-type]
    return public(t, list(msgs))


def list_tasks(project_id: str, limit: int = 50) -> list[dict]:
    with session() as s:
        rows = s.exec(select(MaintTask).where(MaintTask.project_id == project_id).order_by(MaintTask.created_at.desc()).limit(limit)).all()  # type: ignore[attr-defined]
        out = []
        for t in rows:
            last = s.exec(select(MaintTaskMessage).where(MaintTaskMessage.task_id == t.id).order_by(MaintTaskMessage.at.desc(), MaintTaskMessage.id.desc())).first()  # type: ignore[attr-defined]
            d = public(t)
            d["last_message"] = {"agent": last.agent, "kind": last.kind, "text": last.text, "at": iso(last.at)} if last else None
            out.append(d)
    return out


def open_for_incident(incident_id: str) -> Optional[MaintTask]:
    with session() as s:
        t = s.exec(select(MaintTask).where(MaintTask.incident_id == incident_id, MaintTask.status.notin_(TERMINAL))).first()  # type: ignore[attr-defined]
        return MaintTask.model_validate(t.model_dump()) if t else None


def create(project_id: str, *, title: str, handoff: dict, incident_id: Optional[str], idempotency_key: str, created_by: str, parent_task_id: Optional[str] = None) -> tuple[MaintTask, bool]:
    """(task, created). The same idempotency key returns the existing task."""
    with session() as s:
        prior = s.exec(select(MaintTask).where(MaintTask.project_id == project_id, MaintTask.idempotency_key == idempotency_key)).first()
        if prior:
            return MaintTask.model_validate(prior.model_dump()), False
        t = MaintTask(project_id=project_id, incident_id=incident_id, parent_task_id=parent_task_id, idempotency_key=idempotency_key, title=title[:200],
                      handoff=handoff, max_retries=max_retries(), created_by=created_by,
                      transitions=[{"from": None, "to": "NEW", "by": created_by, "at": iso(utcnow()), "why": "Handoff received"}])
        s.add(t)
        try:
            s.commit()
        except IntegrityError:  # a concurrent duplicate won
            s.rollback()
            prior = s.exec(select(MaintTask).where(MaintTask.project_id == project_id, MaintTask.idempotency_key == idempotency_key)).first()
            return MaintTask.model_validate(prior.model_dump()), False
        s.refresh(t)
        t = MaintTask.model_validate(t.model_dump())
    log_activity(project_id, "task", f"Task opened: {t.title}", created_by, task_id=t.id, incident_id=incident_id)
    audit("MAINT_TASK_CREATED", project_id, created_by, task_id=t.id, incident_id=incident_id)
    return t, True


def update(task_id: str, **fields) -> MaintTask:
    with session() as s:
        t = s.get(MaintTask, task_id)
        for k, v in fields.items():
            setattr(t, k, v)
        t.updated_at = utcnow()
        s.add(t)
        s.commit()
        s.refresh(t)
        return MaintTask.model_validate(t.model_dump())


def transition(task_id: str, to: str, by: str, why: str = "", **fields) -> MaintTask:
    """Move a task to another state — only along TRANSITIONS — and record it."""
    with session() as s:
        t = s.get(MaintTask, task_id)
        if to not in TRANSITIONS.get(t.status, set()):
            raise MaintError("INVALID_STATE", f"A {t.status.lower().replace('_', ' ')} task can't move to {to.lower().replace('_', ' ')}.", 409)
        frm = t.status
        values = {"status": to, "owner": OWNER[to], "updated_at": utcnow(),
                  "transitions": [*(t.transitions or []), {"from": frm, "to": to, "by": by, "at": iso(utcnow()), "why": why[:300]}], **fields}
        # Only if nobody moved it since we read it: two approvals (or an approval
        # racing a decline) at the same moment can't both win (BUG-022).
        res = s.exec(sql_update(MaintTask).where(MaintTask.id == task_id, MaintTask.status == frm).values(**values))
        s.commit()
        if res.rowcount != 1:
            raise MaintError("INVALID_STATE", "Someone else just changed this task — reload it.", 409)
        s.expire_all()
        out = MaintTask.model_validate(s.get(MaintTask, task_id).model_dump())
    audit("MAINT_TASK_STATE", out.project_id, by, task_id=task_id, frm=frm, to=to, why=why[:300])
    if to in TERMINAL:
        from app.maintenance import credits

        credits.settle(task_id, to, why)   # capture verified usage, release the rest
    return out


def say(task: MaintTask, agent: str, kind: str, text: str, key: str, data: Optional[dict] = None, notify_event: Optional[str] = None, severity: str = "info", admins_only: bool = False) -> bool:
    """Post to the task thread once per (task, key). Returns False for a duplicate.

    notify_event also sends it as a notification (in-app, and channels at or
    above their severity) — only the first time, so repeated events never
    produce duplicate or contradictory alerts.
    """
    with session() as s:
        s.add(MaintTaskMessage(task_id=task.id, project_id=task.project_id, agent=agent, kind=kind, text=text[:4000], data=data or {}, dedupe_key=key[:200]))
        try:
            s.commit()
        except IntegrityError:
            s.rollback()
            return False
    if notify_event:
        try:
            from app.maintenance import notify

            with session() as s:
                project = MaintProject.model_validate(s.get(MaintProject, task.project_id).model_dump())
            notify.deliver(project, None, notify_event, f"{agent.capitalize()}: {task.title}", text, severity, admins_only=admins_only)
        except Exception:  # noqa: BLE001
            log.exception("task notification failed")
    return True


# ── leases & running steps ───────────────────────────────────────────────────
def acquire(task_id: str, statuses: tuple) -> Optional[MaintTask]:
    """Take the task's lease if it's in one of `statuses` and nobody holds it."""
    now = utcnow()
    with session() as s:
        res = s.exec(sql_update(MaintTask).where(
            MaintTask.id == task_id, MaintTask.status.in_(statuses),  # type: ignore[attr-defined]
            or_(MaintTask.lease_until.is_(None), MaintTask.lease_until <= now),  # type: ignore[union-attr,operator]
        ).values(lease_until=now + LEASE))
        s.commit()
        if res.rowcount != 1:
            return None
        return MaintTask.model_validate(s.get(MaintTask, task_id).model_dump())


def release(task_id: str) -> None:
    with session() as s:
        t = s.get(MaintTask, task_id)
        if t:
            t.lease_until = None
            s.add(t)
            s.commit()


def run_step(fn, task_id: str) -> None:
    """Run a step now (MAINT_INLINE_REPAIRS / tests) or on a background thread."""
    from app.maintenance.repair import inline

    if inline():
        fn(task_id)
    else:
        threading.Thread(target=fn, args=(task_id,), name=f"task-{task_id[:8]}", daemon=True).start()


def recover() -> int:
    """Housekeeping: resume steps whose worker died (lease expired) and pending health gates."""
    from app.maintenance import bolt, miso

    now = utcnow()
    n = 0
    with session() as s:
        rows = s.exec(select(MaintTask).where(MaintTask.status.in_(("NEW", "ANALYZING", "IMPLEMENTING", "VALIDATING", "RETRYING")))).all()  # type: ignore[attr-defined]
        stuck = [t.id for t in rows if not t.lease_until or (t.lease_until.replace(tzinfo=now.tzinfo) if t.lease_until.tzinfo is None else t.lease_until) < now]
        gates = [t.id for t in s.exec(select(MaintTask).where(MaintTask.status == "COMPLETE")).all() if (t.health_gate or {}).get("status") == "pending"]
    for tid in stuck:
        run_step(bolt.resume, tid)
        n += 1
    for tid in gates:
        try:
            miso.health_gate(tid)
        except Exception:  # noqa: BLE001
            log.exception("health gate failed for %s", tid)
    return n
