# app/agents/boss/workflow.py
#
# The Boss Agent's full workflow. The Boss is Bolt — the same agent who is the
# Lead Developer and quality gate in Maintenance.io. A stateful orchestrator with durable state,
# not one long LLM conversation. The Boss decides what happens next;
# specialists do the work; automated checks decide whether it passes; the
# Deployer (Site Host) is the only path to production.
#
#   RECEIVED ─ understand the request (ask when it's too vague)
#   PLANNING ─ Blueprint agent → its checks → retry with feedback → task graph
#              + acceptance criteria
#   EXECUTING ─ Backend ‖ Frontend (concurrently; on a retry only the agents
#              responsible for the failures) → structured AgentResults + files
#   VALIDATING ─ the Boss's quality gate (gate.py) on the actual files
#        fail → RETRYING: targeted feedback to the responsible agent, within
#               the retry budget → else BLOCKED + escalation ticket
#        pass → APPROVED: release candidate authorised
#   DEPLOYING (candidate) ─ the Deployer builds + validates it on PREVIEW,
#        health checks → AWAITING_RELEASE (production needs the user's
#        approval unless BOSS_AUTO_PROMOTE) — or a build failure goes back to
#        the frontend agent as feedback
#   DEPLOYING (production) ─ health checks → MONITORING, or ROLLING_BACK to
#        the previous release → FAILED with the diagnosis
#   MONITORING ─ Maintenance IO stage: the release hook registered the app;
#        its components run their first checks; Bolt reviews the setup
#   SEO_SETUP ─ SEO stage: the initial audit and a schedule — only when the
#        user asked for them (dynamic SEO stays off otherwise)
#   VERIFYING ─ final verification: production re-checked, the delivery
#        report built from evidence → COMPLETED
#
# Bolt supervises every stage through its gate (stages.py): each piece of
# work is submitted with evidence and gets a structured decision; a stage
# can't start before the stages it depends on are approved; a later change
# re-opens what depended on it. Specialists get a validated handoff contract
# (delivery.AgentHandoff); the canonical project state and the delivery report
# are assembled from the sources (delivery.py).
#
# The user hears about phases (planning, implementation, repairing,
# deployment, result) — not every internal message — and the Boss only says
# "deployed" after the Deployer confirmed it.

from __future__ import annotations

import asyncio
import logging
import os
import threading
import time
from datetime import datetime, timedelta, timezone
from typing import Any, Optional
from uuid import uuid4

from sqlalchemy import or_, update
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from app.models import engine
from app.models.pipeline import BossArtifact, BossMessage, BossRun, EscalationTicket
from app.services import events
from app.services.audit_service import Event, audit

from . import delivery, specialists, stages
from app.ace import engine as ace, metering as ace_metering
from app.ace.errors import AceError, BudgetExceeded
from . import gate as boss_gate

log = logging.getLogger("aakaario.boss.workflow")

STATES = ("RECEIVED", "PLANNING", "EXECUTING", "VALIDATING", "RETRYING", "APPROVED", "DEPLOYING", "AWAITING_RELEASE",
          "ROLLING_BACK", "MONITORING", "SEO_SETUP", "VERIFYING", "COMPLETED", "BLOCKED", "FAILED")
TERMINAL = ("COMPLETED", "FAILED")
TRANSITIONS = {
    "RECEIVED": {"PLANNING", "BLOCKED", "FAILED"},
    "PLANNING": {"EXECUTING", "BLOCKED", "FAILED"},
    "EXECUTING": {"VALIDATING", "BLOCKED", "FAILED"},
    "VALIDATING": {"APPROVED", "RETRYING", "BLOCKED"},
    "RETRYING": {"EXECUTING", "BLOCKED"},
    "APPROVED": {"DEPLOYING", "BLOCKED"},
    "DEPLOYING": {"AWAITING_RELEASE", "MONITORING", "RETRYING", "ROLLING_BACK", "BLOCKED", "FAILED"},
    "AWAITING_RELEASE": {"DEPLOYING", "COMPLETED", "BLOCKED"},
    "ROLLING_BACK": {"FAILED"},
    "MONITORING": {"SEO_SETUP", "COMPLETED"},
    "SEO_SETUP": {"VERIFYING", "COMPLETED"},
    "VERIFYING": {"COMPLETED"},
    "BLOCKED": {"RETRYING", "PLANNING", "FAILED"},  # the user grants another attempt, clarifies, or gives up
}
AGENT_IDS = {"blueprint": 1, "backend": 2, "frontend": 3}
# A run is driven by whoever holds its lease. The holder renews it every
# LEASE/3 while it works; a lease that runs out means the process died, and
# recover() (every RECOVER_EVERY_S, in the API or in the Boss worker) hands
# the run to someone else. LEASE outlives any single step's quiet stretch.
LEASE = timedelta(minutes=2)
RECOVER_EVERY_S = 30
ACTIVE = ("RECEIVED", "PLANNING", "EXECUTING", "VALIDATING", "RETRYING", "APPROVED", "DEPLOYING", "MONITORING", "SEO_SETUP", "VERIFYING")
WORKER_ID = f"{os.uname().nodename if hasattr(os, 'uname') else 'host'}:{os.getpid()}"


class BossError(Exception):
    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(dt):
    return dt.replace(tzinfo=timezone.utc) if dt is not None and dt.tzinfo is None else dt


def _iso(dt) -> Optional[str]:
    return _aware(dt).isoformat().replace("+00:00", "Z") if dt else None


# ── persistence helpers ─────────────────────────────────────────────────────
def get(run_id: str, user_id: Optional[str] = None) -> BossRun:
    with Session(engine) as s:
        r = s.get(BossRun, run_id)
        if not r or (user_id and r.user_id != user_id):
            raise BossError("NOT_FOUND", "Run not found.", 404)
        return BossRun.model_validate(r.model_dump())


def _update(run_id: str, **fields) -> BossRun:
    with Session(engine) as s:
        r = s.get(BossRun, run_id)
        for k, v in fields.items():
            setattr(r, k, v)
        r.updated_at = _now()
        s.add(r)
        s.commit()
        s.refresh(r)
        return BossRun.model_validate(r.model_dump())


def transition(run_id: str, to: str, by: str = "bolt", why: str = "", **fields) -> BossRun:
    with Session(engine) as s:
        r = s.get(BossRun, run_id)
        if to not in TRANSITIONS.get(r.status, set()):
            raise BossError("INVALID_STATE", f"A {r.status.lower()} run can't move to {to.lower()}.", 409)
        frm = r.status
        r.status = to
        r.transitions = [*(r.transitions or []), {"from": frm, "to": to, "by": by, "at": _iso(_now()), "why": why[:300]}]
        for k, v in fields.items():
            setattr(r, k, v)
        r.updated_at = _now()
        s.add(r)
        # ORION hears about outcomes in the same transaction (app/services/events.py)
        if to in ("COMPLETED", "FAILED"):
            events.generation_completed(s, r.user_id, run_id=r.id, project_id=r.project_id, ok=to == "COMPLETED", outcome=why)
        elif to == "BLOCKED":
            events.task_escalated(s, r.user_id, run_id=r.id, reason=why)
        s.commit()
        s.refresh(r)
        out = BossRun.model_validate(r.model_dump())
    audit.log(Event.STATE_TRANSITION, task_id=run_id, project_id=out.project_id, payload={"scope": "boss_run", "old_status": frm, "new_status": to, "by": by, "why": why[:300]})
    if to in TERMINAL:
        _settle_credits(out, why)
    return out


# ── credits (ACE) ───────────────────────────────────────────────────────────
# A run reserves its budget when it's created, every model call it makes is
# metered against that reservation, and it settles once — on COMPLETED or
# FAILED. ACE decides the amounts; the Boss only reports what happened.
def _ace_key(run_id: str) -> str:
    return f"boss:{run_id}"


def _settle_credits(run: BossRun, why: str) -> None:
    t = ace.task_by_key(_ace_key(run.id))
    if t is None:
        return  # a run from before ACE
    if run.status == "COMPLETED":
        outcome = "success"
    elif run.error == "CANCELLED":
        outcome = "user_cancel"
    elif why.startswith("Unexpected error"):
        outcome = "platform_failure"
    else:
        outcome = "provider_failure"
    try:
        ace.finish(t.id, outcome, why)
    except Exception:  # noqa: BLE001 — ACE's recovery job retries SETTLING tasks
        log.exception("boss run %s: credit settlement failed", run.id)


def _correction(attempt: int, limit: int, reason: str):
    """Attempts 2..retry_limit are Boss's own quality-control corrections:
    metered and absorbed (credit architecture §11). The first attempt is the
    customer's work; an attempt the customer grants past the limit (BLOCKED →
    RETRYING) is customer-approved work and is billed normally."""
    import contextlib

    return ace_metering.internal_retry(reason) if 1 < attempt <= limit else contextlib.nullcontext()


def _budget_ok(run: BossRun) -> bool:
    """Between steps: stop at the approved budget and wait for the user."""
    t = ace.task_by_key(_ace_key(run.id))
    if t is None:
        return True
    try:
        ace.checkpoint(t.id, pause=True)
        return True
    except BudgetExceeded as e:
        if "BLOCKED" in TRANSITIONS.get(run.status, set()):
            run = transition(run.id, "BLOCKED", why="Credit budget reached", error="BUDGET")
            say(run, "budget", f"I've used the {e.extra['reserved_credits']:,} credits approved for this build. Approve more credits to let me continue.",
                f"budget-{len(run.transitions)}")
        return False


def say(run: BossRun, phase: str, text: str, key: str, agent: str = "bolt") -> bool:
    """One progress message per (run, key) — retries and recoveries never repeat it."""
    with Session(engine) as s:
        if s.exec(select(BossMessage).where(BossMessage.run_id == run.id, BossMessage.dedupe_key == key)).first():
            return False
        s.add(BossMessage(run_id=run.id, agent=agent, phase=phase, text=text[:2000], dedupe_key=key[:200]))
        try:
            s.commit()
        except IntegrityError:
            return False
    return True


def public(run: BossRun, with_messages: bool = True) -> dict:
    out = {k: getattr(run, k) for k in ("id", "project_id", "project_name", "requirement", "request_type", "status", "plan", "tasks", "gate", "release",
                                         "monitoring", "approvals", "transitions", "retry_limit", "report", "error")}
    out.update(created_at=_iso(run.created_at), updated_at=_iso(run.updated_at), stages=stages.snapshot(run.id))
    if with_messages:
        with Session(engine) as s:
            msgs = s.exec(select(BossMessage).where(BossMessage.run_id == run.id).order_by(BossMessage.at, BossMessage.id)).all()  # type: ignore[arg-type]
        out["messages"] = [{"agent": m.agent, "phase": m.phase, "text": m.text, "at": _iso(m.at)} for m in msgs]
    return out


def list_runs(user_id: str, limit: int = 30) -> list[dict]:
    with Session(engine) as s:
        rows = s.exec(select(BossRun).where(BossRun.user_id == user_id).order_by(BossRun.created_at.desc()).limit(limit)).all()  # type: ignore[attr-defined]
    return [public(BossRun.model_validate(r.model_dump()), with_messages=False) for r in rows]


def latest_files(run_id: str, agent: str) -> dict:
    with Session(engine) as s:
        a = s.exec(select(BossArtifact).where(BossArtifact.run_id == run_id, BossArtifact.agent == agent).order_by(BossArtifact.attempt.desc())).first()  # type: ignore[attr-defined]
        return dict(a.files) if a else {}


def _save_artifact(run_id: str, agent: str, attempt: int, files: dict, result: dict) -> None:
    with Session(engine) as s:
        s.add(BossArtifact(run_id=run_id, agent=agent, attempt=attempt, files=files, result=result))
        s.commit()


def _escalate(run: BossRun, agent: str, reason: str) -> None:
    with Session(engine) as s:
        s.add(EscalationTicket(task_id=run.id, project_id=run.project_id, agent_id=AGENT_IDS.get(agent, 0), reason=reason[:500],
                               attempt_history=(run.tasks.get(agent) or {}).get("attempts", [])))
        s.commit()
    audit.log(Event.TASK_ESCALATED, task_id=run.id, project_id=run.project_id, payload={"agent": agent, "reason": reason[:300]})


# ── starting & driving a run ────────────────────────────────────────────────
def create(user: dict, requirement: str, project_name: str = "", theme: str = "light", options: Optional[dict] = None) -> dict:
    """options: {"maintenance": bool (default on), "seo": {"initial_audit": bool, "schedule": {frequency, time_of_day, timezone, …} | None}}.
    Dynamic SEO is never switched on unless a schedule is passed here (or set later in Maintenance IO)."""
    requirement = (requirement or "").strip()
    if len(requirement) > 6000:
        raise BossError("INVALID", "Keep the request under 6,000 characters.")
    uid = str(user.get("uid"))
    with Session(engine) as s:
        busy = s.exec(select(BossRun).where(BossRun.user_id == uid, BossRun.status.in_(("RECEIVED", "PLANNING", "EXECUTING", "VALIDATING", "RETRYING", "APPROVED", "DEPLOYING")))).all()  # type: ignore[attr-defined]
        if len(busy) >= 3:
            raise BossError("TOO_MANY_RUNS", "You already have 3 builds in progress — wait for one to finish.", 429)
        name = (project_name or "").strip()[:60] or "Generated app"
        slug = "".join(ch if ch.isalnum() else "-" for ch in name.lower()).strip("-")[:30] or "app"
        run_id = uuid4().hex
        project_id = f"boss-{slug}-{os.urandom(3).hex()}"
        try:   # reserve the build's budget before anything runs (402 if it can't be covered)
            ace.begin(owner_id=uid, user_id=uid, action="boss.run", prompt=requirement, project_id=project_id,
                      idempotency_key=_ace_key(run_id))
        except AceError as e:
            raise BossError(e.code, e.message, e.status) from None
        run = BossRun(id=run_id, user_id=uid, user_email=str(user.get("email") or ""), project_id=project_id, project_name=name,
                      requirement=requirement, retry_limit=_retry_limit(), plan={"theme": theme, "options": _options(options)},
                      transitions=[{"from": None, "to": "RECEIVED", "by": "user", "at": _iso(_now()), "why": "Request received"}])
        s.add(run)
        events.generation_started(s, uid, run_id=run.id, project_id=run.project_id)
        s.commit()
        s.refresh(run)
        run = BossRun.model_validate(run.model_dump())
    stages.init(run.id)
    audit.log(Event.GENERATION_STARTED, task_id=run.id, project_id=run.project_id, payload={"scope": "boss_run"})
    say(run, "received", "Hi, I'm Bolt — I've got your request. I'll analyse it, plan the work with the Blueprint agent, and keep you posted at each step.", "received")
    start(run.id)
    return public(get(run.id))


def _options(o: Optional[dict]) -> dict:
    o = o or {}
    seo = o.get("seo") or {}
    out = {"maintenance": bool(o.get("maintenance", True)),
           "seo": {"initial_audit": bool(seo.get("initial_audit", False)), "schedule": seo.get("schedule") or None}}
    disc = o.get("discovery")
    if disc and (disc.get("spec_text") or "").strip():
        # Blueprint.io's discovery: the requirements the person answered, approved or delegated —
        # assumptions stay labelled as assumptions. The agents work from these instead of re-asking.
        out["discovery"] = {"spec_text": disc["spec_text"].strip()[:8000], "assumptions": [str(a)[:200] for a in (disc.get("assumptions") or [])][:40],
                            "approved": bool(disc.get("approved")), "answered": int(disc.get("answered") or 0)}
    return out


def _agent_requirement(run: BossRun) -> str:
    """What the specialists are given: the request plus the discovery's requirements, if any."""
    disc = ((run.plan or {}).get("options") or {}).get("discovery")
    if not disc:
        return run.requirement
    head = "Approved requirements" if disc.get("approved") else "Requirements from discovery (not yet approved)"
    return (f"{run.requirement}\n\n{head} — use these, don't ask again; items marked as assumptions are not confirmed:\n"
            f"{disc['spec_text']}")


def _retry_limit() -> int:
    try:
        return max(1, min(5, int(os.getenv("BOSS_MAX_RETRIES") or 3)))
    except ValueError:
        return 3


def inline() -> bool:
    return (os.getenv("BOSS_INLINE") or "").lower() in ("1", "true", "yes")


def worker_mode() -> str:
    """inline (default): the API process drives runs on threads. external: it only
    records them and `python -m app.agents.boss.worker` processes drive them."""
    return (os.getenv("BOSS_WORKER") or "inline").strip().lower()


def start(run_id: str) -> None:
    if inline():
        asyncio.run(advance(run_id)) if not _in_loop() else asyncio.get_event_loop().run_until_complete(advance(run_id))
    elif worker_mode() == "external":
        return  # a Boss worker claims it within its poll interval
    else:
        threading.Thread(target=lambda: asyncio.run(advance(run_id)), name=f"boss-{run_id[:8]}", daemon=True).start()


def _null_binding():
    import contextlib

    return contextlib.nullcontext()


def _in_loop() -> bool:
    try:
        asyncio.get_running_loop()
        return True
    except RuntimeError:
        return False


def _naive(dt: datetime) -> datetime:
    return dt.replace(tzinfo=None) if dt.tzinfo else dt


def _acquire(run_id: str, owner: str = WORKER_ID) -> bool:
    """Take the run's lease in one UPDATE: two processes can never both win."""
    now = _now()
    with Session(engine) as s:
        res = s.execute(update(BossRun)
                        .where(BossRun.id == run_id, BossRun.status.in_(ACTIVE))  # type: ignore[attr-defined]
                        .where(or_(BossRun.lease_until.is_(None), BossRun.lease_until < _naive(now)))  # type: ignore[union-attr]
                        .values(lease_until=_naive(now + LEASE), lease_owner=owner))
        s.commit()
        return res.rowcount == 1


def _renew(run_id: str, owner: str = WORKER_ID) -> bool:
    with Session(engine) as s:
        res = s.execute(update(BossRun).where(BossRun.id == run_id, BossRun.lease_owner == owner)
                        .values(lease_until=_naive(_now() + LEASE)))
        s.commit()
        return res.rowcount == 1


def _release(run_id: str, owner: str = WORKER_ID) -> None:
    with Session(engine) as s:
        s.execute(update(BossRun).where(BossRun.id == run_id, BossRun.lease_owner == owner)
                  .values(lease_until=None, lease_owner=None))
        s.commit()


def _heartbeat(run_id: str, done: threading.Event) -> None:
    while not done.wait(LEASE.total_seconds() / 3):
        if not _renew(run_id):
            log.warning("boss run %s: lease lost", run_id)
            return


async def advance(run_id: str) -> None:
    """Drive the run until it needs the user (BLOCKED / AWAITING_RELEASE) or finishes."""
    if not _acquire(run_id):
        return
    done = threading.Event()
    threading.Thread(target=_heartbeat, args=(run_id, done), name=f"boss-lease-{run_id[:8]}", daemon=True).start()
    t = ace.task_by_key(_ace_key(run_id))
    binding = ace_metering.bound(t.id) if t else _null_binding()
    try:
        with binding:   # every model call in this drive is metered against the run's reservation
            for _ in range(60):  # a hard ceiling on steps per drive
                run = get(run_id)
                step = STEPS.get(run.status)
                if step is None:
                    return
                if not _budget_ok(run):
                    return
                await step(run)
    except Exception as e:  # noqa: BLE001 — a run never stays silently stuck
        log.exception("boss run %s crashed", run_id)
        run = get(run_id)
        if "BLOCKED" in TRANSITIONS.get(run.status, set()):
            run = transition(run_id, "BLOCKED", why=f"Unexpected error: {type(e).__name__}", error=str(e)[:500])
            say(run, "blocked", f"I hit an unexpected error ({type(e).__name__}) and stopped safely. Nothing was released. You can retry the run.", f"crash-{len(run.transitions)}")
        elif "FAILED" in TRANSITIONS.get(run.status, set()):
            transition(run_id, "FAILED", why=f"Unexpected error: {type(e).__name__}", error=str(e)[:500])
    finally:
        done.set()
        _release(run_id)


# ── phase 1: understand ─────────────────────────────────────────────────────
async def _understand(run: BossRun) -> None:
    words = run.requirement.split()
    low = run.requirement.lower()
    kind = "bug_fix" if any(w in low for w in ("bug", "broken", "error", "doesn't work", "not working", "fix ")) else \
        "deployment" if any(w in low for w in ("deploy", "release", "hosting")) and len(words) < 12 else "new_app"
    if not _review_intake(run, kind):
        run = transition(run.id, "BLOCKED", why="Request too vague", request_type=kind, error="NEEDS_CLARIFICATION")
        say(run, "clarify", "Before I plan anything: what should the app do, and for whom? For example “A booking app where clients reserve 30-minute slots and I approve them.” Reply with a fuller description and I'll start.", "clarify")
        return
    if kind != "new_app":
        note = ("For bugs in an app that's already live, open it in Maintenance.io — Remy diagnoses it and Bolt fixes it on a preview." if kind == "bug_fix"
                else "To deploy an existing project, use Deployer.io.")
        say(run, "understand", f"This sounds like a {kind.replace('_', ' ')}. {note} I'll treat it as a request to build the app described.", "kind")
    transition(run.id, "PLANNING", why="Request understood", request_type=kind)


def _review_intake(run: BossRun, kind: Optional[str] = None) -> bool:
    """Intake gate: is the request specific enough to plan safely?"""
    disc = ((run.plan or {}).get("options") or {}).get("discovery")
    words = (run.requirement + (" " + disc["spec_text"] if disc else "")).split()
    sub = stages.StageSubmission(project_id=run.project_id, run_id=run.id, stage="intake", submitted_by="boss-intake", requirement=run.requirement,
                                 summary=f"{(kind or run.request_type).replace('_', ' ')} request, {len(words)} words" + (f", with discovery ({disc['answered']} answers)" if disc else ""),
                                 acceptance_criteria=["The request says what the app should do"],
                                 known_limitations=[f"Assumption: {a}" for a in (disc or {}).get("assumptions", [])][:20],
                                 evidence={"words": len(words), "request_type": kind or run.request_type, "discovery": bool(disc), "discovery_approved": bool(disc and disc.get("approved"))})
    if len(words) < 4:
        stages.review(sub, lambda s, g: stages.BoltDecision(decision="BLOCKED", stage="intake", failed_criteria=["Too vague to plan safely (fewer than 4 words)"],
                                                             evidence=[f"words={len(words)}"], required_fixes=["Describe what the app should do, and for whom."],
                                                             next_owner="user", next_action="Waiting for the user to clarify the request."))
        return False
    stages.review(sub, lambda s, g: stages.BoltDecision(decision="APPROVED", stage="intake",
                                                         passed_criteria=["The request describes the app to build"] + ([f"Discovery requirements {'approved by the user' if disc.get('approved') else 'provided (not approved)'}, {len(disc.get('assumptions', []))} assumption(s) kept labelled"] if disc else []),
                                                         evidence=[f"words={len(words)}", f"request_type={kind or run.request_type}", f"discovery={'yes' if disc else 'no'}"], next_owner="blueprint",
                                                         next_action="Approved — the Blueprint agent may start."))
    return True


def _blueprint_checks(checks) -> list[dict]:
    """Blueprint CheckResults in the gate's check format (for Bolt's decision)."""
    out = []
    for c in checks:
        st = {"PASS": "passed", "FAIL": "failed"}.get(str(c.status), "not_run")
        out.append({"key": c.check_id, "label": c.check_name, "status": st, "severity": c.severity,
                    "detail": c.details or "; ".join(f.detail for f in c.failures[:3]) or st, "fix_instruction": "; ".join(f.fix_instruction for f in c.failures[:3])})
    return out


# ── phase 2: plan (Blueprint agent, its checks, retries) ────────────────────
async def _plan(run: BossRun) -> None:
    from app.agents.blueprint.schemas import PlanConstraints
    from app.agents.boss.blueprint_checks import run_blueprint_checks
    from app.agents.boss.feedback_composer import compose, has_blocking_failures, render_for_prompt

    say(run, "planning", "I've analysed your request. The Blueprint agent is designing the data model, API contract and pages; I'll check the plan before anyone builds on it.", "planning")
    tasks = dict(run.tasks or {})
    bp_task = tasks.get("blueprint") or {"status": "running", "attempts": []}
    feedback = bp_task.get("feedback_text")
    stages.start(run.id, "blueprint", "Blueprint agent designing")
    for attempt in range(len(bp_task["attempts"]) + 1, run.retry_limit + 1):
        try:
            with _correction(attempt, run.retry_limit, "boss_blueprint_correction"):
                result, files, bp = await specialists.run_blueprint(f"{run.id}-bp-{attempt}", run.project_id, run.user_id, _agent_requirement(run), feedback)
        except Exception as e:  # noqa: BLE001
            bp_task["attempts"].append({"n": attempt, "error": f"{type(e).__name__}: {str(e)[:200]}", "at": _iso(_now())})
            tasks["blueprint"] = bp_task
            _update(run.id, tasks=tasks)
            if attempt >= run.retry_limit:
                stages.move(run.id, "blueprint", "BLOCKED", "bolt", f"Blueprint agent unavailable: {type(e).__name__}")
                run = transition(run.id, "BLOCKED", why="Blueprint agent unavailable", tasks=tasks, error=str(e)[:300])
                _escalate(run, "blueprint", f"Blueprint agent failed {attempt}x: {e}")
                say(run, "blocked", f"The Blueprint agent couldn't produce a plan ({type(e).__name__}). I've stopped and logged it — check that the AI model is configured, then retry.", "bp-unavailable")
                return
            continue
        checks = run_blueprint_checks(bp, run.requirement, PlanConstraints(), task_id=run.id, project_id=run.project_id)
        _save_artifact(run.id, "blueprint", attempt, files, result.model_dump(mode="json"))
        bp_task["attempts"].append({"n": attempt, "summary": result.summary, "checks": [c.model_dump(mode="json") for c in checks], "at": _iso(_now())})
        gate_checks = _blueprint_checks(checks)
        sub = stages.StageSubmission(project_id=run.project_id, run_id=run.id, stage="blueprint", submitted_by="blueprint", requirement=run.requirement,
                                     blueprint_version=attempt, summary=result.summary, changed_files=result.changedFiles, api_changes=result.dependencies[:60],
                                     schema_changes=[t.name for t in bp.db_tables][:40] if bp else [],
                                     tests=stages.TestResults(passed=[c["key"] for c in gate_checks if c["status"] == "passed"], failed=[c["key"] for c in gate_checks if c["status"] == "failed"],
                                                              not_run=[c["key"] for c in gate_checks if c["status"] == "not_run"]),
                                     acceptance_criteria=["Complete, consistent, feasible and well-formed blueprint"], proposed_next_stage="backend")
        stages.review(sub, lambda s, g, gc=gate_checks, last=attempt >= run.retry_limit: stages.decide_from_checks("blueprint", gc, owner_on_fail="blueprint", retries_left=not last, next_on_pass="backend"))
        if not has_blocking_failures(checks):
            bp_task.update(status="approved", result=result.model_dump(mode="json"))
            tasks["blueprint"] = bp_task
            plan = _task_graph(bp.model_dump(mode="json"), run)
            plan["plan"]["blueprint_version"] = attempt
            run = transition(run.id, "EXECUTING", why=f"Plan approved on attempt {attempt}", tasks={**tasks, **plan["agent_tasks"]}, plan={**(run.plan or {}), **plan["plan"]})
            crit = plan["plan"]["acceptance_criteria"]
            say(run, "plan", f"Plan approved: {result.summary}. The Backend and Frontend agents start now, in parallel. Acceptance criteria: {'; '.join(crit[:4])}{' …' if len(crit) > 4 else ''}.", "plan")
            return
        fb = compose(checks, agent_id=1, task_id=run.id, retry_number=attempt)
        feedback = render_for_prompt(fb)
        bp_task["feedback_text"] = feedback
        tasks["blueprint"] = bp_task
        _update(run.id, tasks=tasks)
        say(run, "repairing", f"The plan didn't pass my checks (attempt {attempt}): {'; '.join(f.detail for f in fb.failures[:2])}. I've sent the details back to the Blueprint agent.", f"bp-retry-{attempt}")
    run = transition(run.id, "BLOCKED", why="Blueprint failed its checks", tasks=tasks)
    _escalate(run, "blueprint", f"Blueprint failed quality checks {run.retry_limit}x")
    say(run, "blocked", f"The plan still fails my checks after {run.retry_limit} attempts, so I've stopped instead of building on a bad plan. Add detail to the request (entities, roles, key screens) and retry.", "bp-blocked")


def _task_graph(bp: dict, run: BossRun) -> dict:
    endpoints = [f"{e['method']} {e['path']}" for e in bp.get("api_endpoints", [])]
    tables = [t["name"] for t in bp.get("db_tables", [])]
    plan = {
        "blueprint": bp,
        "graph": [
            {"id": "blueprint", "agent": "blueprint", "depends_on": [], "scope": "architecture"},
            {"id": "backend", "agent": "backend", "depends_on": ["blueprint"], "scope": "backend/** (API, Prisma schema, auth)"},
            {"id": "frontend", "agent": "frontend", "depends_on": ["blueprint"], "scope": "frontend/** (UI component)"},
            {"id": "release", "agent": "deployer", "depends_on": ["backend", "frontend"], "scope": "release candidate → production"},
        ],
        "acceptance_criteria": [f"A Prisma model for each of: {', '.join(tables[:8])}", f"The backend implements all {len(endpoints)} contract endpoints",
                                "The UI calls only endpoints in the contract", "No secrets in any file", "The UI bundle passes the Deployer's pre-flight and health checks"],
        "tests_required": ["backend_structure", "backend_schema", "backend_contract", "frontend_component", "frontend_contract", "security", "bundle_preflight"],
        "app_name": bp.get("app_name"),
    }
    agent_tasks = {a: {"status": "pending", "attempts": [], "feedback_text": None} for a in ("backend", "frontend")}
    return {"plan": plan, "agent_tasks": agent_tasks}


# ── phase 3: execute (concurrently, only what's pending) ────────────────────
async def _execute(run: BossRun) -> None:
    bp = (run.plan or {}).get("blueprint") or {}
    tasks = {k: dict(v) for k, v in (run.tasks or {}).items()}
    pending = [a for a in ("backend", "frontend") if tasks.get(a, {}).get("status") in ("pending", "retry")]
    say(run, "implementation", f"The {' and '.join(a.capitalize() for a in pending)} agent{'s are' if len(pending) > 1 else ' is'} working. I'll check their results against the contract before anything moves forward.",
        f"impl-{'-'.join(pending)}-{len(tasks.get(pending[0], {}).get('attempts', [])) if pending else 0}")

    for agent in pending:
        if stages.status(run.id, agent) == "APPROVED":  # a fix for integration / deployment re-opens an approved stage
            stages.invalidate(run.id, agent, f"{agent} is changing again ({(tasks[agent].get('feedback_text') or 'new feedback').splitlines()[0][:120]})")
        else:
            stages.start(run.id, agent, "Agent working" if not tasks[agent]["attempts"] else "Correcting after Bolt's review")
        tasks[agent]["handoff"] = delivery.handoff(run, agent, len(tasks[agent]["attempts"]) + 1, tasks[agent].get("feedback_text"))

    async def one(agent: str):
        t = tasks[agent]
        n = len(t["attempts"]) + 1
        try:
            with _correction(n, run.retry_limit, f"boss_{agent}_correction"):
                if agent == "backend":
                    result, files = await specialists.run_backend(f"{run.id}-{agent}-{n}", bp, _agent_requirement(run), t.get("feedback_text"))
                else:
                    result, files = await specialists.run_frontend(f"{run.id}-{agent}-{n}", bp, _agent_requirement(run), t.get("feedback_text"), (run.plan or {}).get("theme", "light"))
            res = result.model_dump(mode="json")
        except Exception as e:  # noqa: BLE001 — an agent failure is a result, not a crash
            files, res = {}, {"taskId": f"{run.id}-{agent}-{n}", "agent": agent, "status": "failed", "summary": f"{type(e).__name__}: {str(e)[:200]}", "changedFiles": [],
                              "tests": {"passed": 0, "failed": 0, "not_run": []}, "dependencies": [], "knownIssues": [str(e)[:200]], "needsBossReview": True}
        _save_artifact(run.id, agent, n, files, res)
        t["attempts"].append({"n": n, "summary": res["summary"], "status": res["status"], "files": res["changedFiles"], "tests": res["tests"], "at": _iso(_now())})
        t.update(status="submitted", result=res)
        return agent, res

    await asyncio.gather(*(one(a) for a in pending))
    transition(run.id, "VALIDATING", why="Agent results collected", tasks=tasks)


# ── phase 4/5: quality gate, targeted retries ───────────────────────────────
async def _validate(run: BossRun) -> None:
    bp = (run.plan or {}).get("blueprint") or {}
    tasks = {k: dict(v) for k, v in (run.tasks or {}).items()}
    files = {a: latest_files(run.id, a) for a in ("backend", "frontend")}
    results = {a: tasks.get(a, {}).get("result") for a in ("backend", "frontend")}
    verdict = boss_gate.run_gate(bp, results, files)
    round_no = len([x for x in run.transitions if x["to"] == "VALIDATING"])
    gate = {"passed": verdict["passed"], "checks": verdict["checks"], "responsible": verdict["responsible"], "round": round_no, "at": _iso(_now())}
    _review_stages(run, tasks, verdict)
    if verdict["passed"]:
        for a in ("backend", "frontend"):
            tasks[a]["status"] = "approved"
        run = transition(run.id, "APPROVED", why="Quality gate passed", gate=gate, tasks=tasks,
                         approvals=[*(run.approvals or []), {"kind": "release_candidate", "by": "bolt", "at": _iso(_now()), "evidence": "quality gate passed"}])
        passed = sum(c["status"] == "passed" for c in verdict["checks"])
        say(run, "validated", f"The changes passed my required checks ({passed}/{len(verdict['checks'])} checks passed; advisory notes are in the gate). I've authorised a release candidate — the Deployer builds and validates it next.", f"gate-pass-{round_no}")
        return
    exhausted = [a for a in verdict["responsible"] if len(tasks.get(a, {}).get("attempts", [])) >= run.retry_limit]
    if exhausted:
        run = transition(run.id, "BLOCKED", why=f"Retry budget exhausted: {', '.join(exhausted)}", gate=gate, tasks=tasks, error="RETRIES_EXHAUSTED")
        for a in exhausted:
            _escalate(run, a, f"{a} still fails the gate after {run.retry_limit} attempts")
        fails = [c for c in verdict["checks"] if c["severity"] == "BLOCKING" and c["status"] != "passed"]
        say(run, "blocked", f"I've stopped: the {', '.join(exhausted)} agent still fails {', '.join(c['label'] for c in fails[:3])} after {run.retry_limit} attempts. "
            "Nothing was released. You can grant another round, or refine the request.", f"blocked-{round_no}")
        return
    for a in verdict["responsible"]:
        tasks[a].update(status="retry", feedback_text=boss_gate.render_feedback(verdict["feedback"][a]))
    run = transition(run.id, "RETRYING", why="Gate failed: " + "; ".join(c["label"] for c in verdict["checks"] if c["severity"] == "BLOCKING" and c["status"] != "passed")[:200], gate=gate, tasks=tasks)
    lines = [f"{c['label']} → {c['responsible']} agent" for c in verdict["checks"] if c["severity"] == "BLOCKING" and c["status"] != "passed"]
    say(run, "repairing", f"Validation found problems: {'; '.join(lines[:4])}. I've sent the failing details to the responsible agent{'s' if len(verdict['responsible']) > 1 else ''} and will rerun the checks after the fix.", f"retry-{round_no}")


def _review_stages(run: BossRun, tasks: dict, verdict: dict) -> None:
    """Bolt reviews each stage that was worked on, from the gate's executed checks."""
    parts = delivery.split_checks(verdict["checks"])
    exhausted = {a for a in ("backend", "frontend") if len(tasks.get(a, {}).get("attempts", [])) >= run.retry_limit}
    crit = (run.plan or {}).get("acceptance_criteria", [])

    def sub(stage, by, checks, summary, res=None):
        return stages.StageSubmission(
            project_id=run.project_id, run_id=run.id, stage=stage, submitted_by=by, requirement=run.requirement, blueprint_version=(run.plan or {}).get("blueprint_version"),
            summary=summary[:2000] or stage, changed_files=(res or {}).get("changedFiles", []), api_changes=(res or {}).get("dependencies", [])[:60],
            tests=stages.TestResults(passed=[c["key"] for c in checks if c["status"] == "passed"], failed=[c["key"] for c in checks if c["status"] == "failed"],
                                     not_run=[c["key"] for c in checks if c["status"] == "not_run"]),
            security=[c["detail"] for c in checks if c["key"] == "security"], known_limitations=(res or {}).get("knownIssues", [])[:10], acceptance_criteria=crit,
            proposed_next_stage="integration" if stage in ("backend", "frontend") else "testing" if stage == "integration" else "deployment")

    for agent in ("backend", "frontend"):
        if stages.status(run.id, agent) in ("IN_PROGRESS", "RETESTING"):
            res = (tasks.get(agent) or {}).get("result") or {}
            stages.review(sub(agent, agent, parts[agent], res.get("summary", ""), res),
                          lambda s, g, a=agent: stages.decide_from_checks(a, parts[a], owner_on_fail=a, retries_left=a not in exhausted, next_on_pass="integration"))
    if all(stages.status(run.id, a) == "APPROVED" for a in ("backend", "frontend")):
        ic = parts["integration"]
        owner = next((c["responsible"] for c in ic if c["status"] != "passed" and c.get("responsible")), "backend")
        stages.review(sub("integration", "integration-tests", ic, "Frontend calls checked against the backend's routes and the contract"),
                      lambda s, g: stages.decide_from_checks("integration", ic, owner_on_fail=owner, retries_left=owner not in exhausted, next_on_pass="testing"))
    else:
        waiting = [a for a in ("backend", "frontend") if stages.status(run.id, a) != "APPROVED"]
        stages.wait(run.id, "integration", f"Waiting for {' and '.join(waiting)} approval")
    if stages.status(run.id, "integration") == "APPROVED":
        owner = verdict["responsible"][0] if verdict["responsible"] else "backend"
        stages.review(sub("testing", "test-runner", verdict["checks"], f"Full quality gate: {sum(c['status'] == 'passed' for c in verdict['checks'])}/{len(verdict['checks'])} checks passed"),
                      lambda s, g: stages.decide_from_checks("testing", verdict["checks"], owner_on_fail=owner, retries_left=owner not in exhausted, next_on_pass="deployment"))


async def _retry(run: BossRun) -> None:
    transition(run.id, "EXECUTING", why="Re-running the responsible agents")


# ── phase 6: deploy (candidate on preview, then production) ─────────────────
def _wait(owner: str, dep_id: str) -> dict:
    from app.sitehost import engine as site

    deadline = time.monotonic() + float(os.getenv("BOSS_DEPLOY_TIMEOUT_S") or 600)
    dep = site.get_deployment(owner, dep_id)
    while dep["status"] not in ("LIVE", "FAILED", "CANCELLED", "SUPERSEDED") and time.monotonic() < deadline:
        time.sleep(1)
        dep = site.get_deployment(owner, dep_id)
    return dep


def _health(base: str) -> dict:
    """The Deployer's post-release health checks (read-only GETs)."""
    from app.maintenance import netguard

    checks = []
    for path, want in (("/", 'id="root"'), ("/app.jsx", "GeneratedComponent")):
        f = netguard.fetch(base.rstrip("/") + path, timeout=15, max_bytes=2 * 1024 * 1024)
        ok = f.ok_transport and f.status == 200 and want in f.text()
        checks.append({"path": path, "status": f.status, "ms": f.ms, "ok": ok, "detail": f.error or ("" if ok else f"expected “{want}”")})
    return {"healthy": all(c["ok"] for c in checks), "checks": checks, "at": _iso(_now())}


def _deploy(run: BossRun, env: str, files: dict, label: str) -> dict:
    from app.sitehost import engine as site
    from app.sitehost.engine import DeployError

    try:
        dep, _ = site.create_deployment(run.user_id, run.project_id, run.project_name, env, files, commit=f"boss {run.id[:8]} {label}",
                                        idempotency_key=f"boss-{run.id}-{env}-{label}", actor="Boss")
    except DeployError as e:
        return {"status": "FAILED", "error": {"code": e.code, "message": e.message}}
    return _wait(run.user_id, dep.id)


async def _deploy_step(run: BossRun) -> None:
    rel = dict(run.release or {})
    comp = latest_files(run.id, "frontend").get("frontend/GeneratedComponent.jsx", "")
    bundle = boss_gate.bundle(comp, (run.plan or {}).get("app_name") or run.project_name)
    if rel.get("stage") != "production":
        n = len(rel.get("candidates", [])) + 1
        stages.start(run.id, "deployment", f"Building release candidate {n} on preview")
        say(run, "deploying", "The Deployer is building the release candidate on a private preview and running health checks.", f"deploy-rc-{n}")
        dep = await asyncio.to_thread(_deploy, run, "preview", bundle, f"rc{n}")
        health = await asyncio.to_thread(_health, dep.get("deployment_url") or dep.get("url") or "") if dep["status"] == "LIVE" else {"healthy": False, "checks": [], "detail": (dep.get("error") or {}).get("message")}
        cand = {"n": n, "deployment_id": dep.get("id"), "status": dep["status"], "url": dep.get("deployment_url"), "health": health, "error": dep.get("error")}
        rel["candidates"] = [*rel.get("candidates", []), cand]
        if dep["status"] == "LIVE" and health["healthy"]:
            rel.update(stage="candidate_ready", candidate=cand)
            stages.move(run.id, "deployment", "SUBMITTED_FOR_REVIEW", "deployer", f"Release candidate {n} healthy on preview",
                        detail=f"Release candidate healthy on preview ({cand['url']}) — production needs approval, then Bolt verifies it live")
            auto = (os.getenv("BOSS_AUTO_PROMOTE") or "").lower() in ("1", "true", "yes")
            if auto:
                rel["stage"] = "production"
                run = _update(run.id, release=rel, approvals=[*(run.approvals or []), {"kind": "production", "by": "policy:BOSS_AUTO_PROMOTE", "at": _iso(_now())}])
                return  # next step deploys production
            run = transition(run.id, "AWAITING_RELEASE", why="Release candidate healthy on preview", release=rel)
            say(run, "ready", f"The release candidate is built and healthy on a private preview: {cand['url']}. It isn't public yet — approve the release and the Deployer will publish it to production.", f"rc-ready-{n}")
            return
        # the candidate didn't build / isn't healthy → back to the frontend agent if budget allows
        tasks = {k: dict(v) for k, v in (run.tasks or {}).items()}
        why = (dep.get("error") or {}).get("message") or "; ".join(f"{c['path']}: {c['status']} {c['detail']}" for c in health.get("checks", []) if not c["ok"]) or dep["status"]
        last = len(tasks["frontend"]["attempts"]) >= run.retry_limit
        stages.review(_deploy_sub(run, f"Release candidate {n} failed the Deployer's checks", cand),
                      lambda s, g: stages.BoltDecision(decision="BLOCKED" if last else "CHANGES_REQUESTED", stage="deployment", failed_criteria=[f"Release candidate healthy on preview: {why}"],
                                                       evidence=[f"deployment={cand.get('deployment_id')}", f"status={cand['status']}"],
                                                       required_fixes=[f"Make the component render on its own in the browser: {why}"[:300]], next_owner="user" if last else "frontend",
                                                       next_action="Blocked — retries used up." if last else "Returned to the Frontend agent; the candidate is rebuilt after the fix."))
        if last:
            run = transition(run.id, "BLOCKED", why="Release candidate unhealthy, retries used", release=rel, error="CANDIDATE_UNHEALTHY")
            _escalate(run, "frontend", f"Release candidate unhealthy: {why}")
            say(run, "blocked", f"The release candidate failed the Deployer's checks ({why}) and the retry budget is used up. Nothing went live.", f"rc-blocked-{n}")
            return
        tasks["frontend"].update(status="retry", feedback_text=f"- [Deployment] The release candidate failed: {why}\n  FIX: make the component render on its own in the browser (React global, no imports).")
        run = transition(run.id, "RETRYING", why=f"Candidate unhealthy: {why[:150]}", release=rel, tasks=tasks)
        say(run, "repairing", f"The Deployer reported a problem with the release candidate ({why}). I've sent it to the Frontend agent and will rebuild after the fix.", f"rc-retry-{n}")
        return
    # production
    say(run, "deploying", "Publishing to production now. I'll confirm it only after the Deployer's health checks pass.", "deploy-prod")
    from app.sitehost import engine as site

    before = [d for d in site.list_deployments(run.user_id, run.project_id, "production", 20) if d.get("is_active") and d["status"] == "LIVE"]
    dep = await asyncio.to_thread(_deploy, run, "production", bundle, "production")
    health = await asyncio.to_thread(_health, dep.get("url") or dep.get("deployment_url") or "") if dep["status"] == "LIVE" else {"healthy": False, "checks": [], "detail": (dep.get("error") or {}).get("message")}
    rel["production"] = {"deployment_id": dep.get("id"), "status": dep["status"], "url": dep.get("url"), "health": health, "error": dep.get("error"), "previous": before[0]["id"] if before else None}
    prod = rel["production"]
    if dep["status"] == "LIVE" and health["healthy"]:
        stages.review(_deploy_sub(run, "Production release live and healthy", prod),
                      lambda s, g: stages.BoltDecision(decision="APPROVED", stage="deployment",
                                                       passed_criteria=["Production release is LIVE", f"Health checks pass on {prod['url']}", "Approved for production by " + ", ".join(a["by"] for a in run.approvals if a.get("kind") == "production")],
                                                       evidence=[f"deployment={prod['deployment_id']}", *[f"{c['path']} → {c['status']} in {c['ms']} ms" for c in health["checks"]], f"rollback_reference={prod.get('previous') or 'none (first release)'}"],
                                                       next_owner="maintenance-io", next_action="Approved — Maintenance IO setup may proceed."))
        run = transition(run.id, "MONITORING", why="Production healthy", release=rel)
        say(run, "deployed", f"Deployed and healthy: {dep.get('url')}. Maintenance IO is now monitoring it.", "deployed")
        return
    if dep["status"] == "LIVE":  # live but unhealthy → roll back
        run = transition(run.id, "ROLLING_BACK", why="Production health checks failed", release=rel)
        await _rollback(run)
        return
    stages.review(_deploy_sub(run, "Production deploy didn't go live", prod),
                  lambda s, g: stages.BoltDecision(decision="FAILED", stage="deployment", failed_criteria=[f"Production release went live: {(dep.get('error') or {}).get('message') or dep['status']}"],
                                                   evidence=[f"status={dep['status']}"], next_owner="user", next_action="The previous production release is unchanged."))
    run = transition(run.id, "FAILED", why=f"Production deploy failed: {(dep.get('error') or {}).get('message') or dep['status']}", release=rel, error="DEPLOY_FAILED")
    say(run, "failed", f"The production deploy didn't go live ({(dep.get('error') or {}).get('message') or dep['status']}). Your previous production release, if any, is unchanged.", "deploy-failed")


def _deploy_sub(run: BossRun, summary: str, rec: dict) -> "stages.StageSubmission":
    health = rec.get("health") or {}
    return stages.StageSubmission(project_id=run.project_id, run_id=run.id, stage="deployment", submitted_by="deployer", summary=summary,
                                  changed_files=["index.html", "app.jsx"], blueprint_version=(run.plan or {}).get("blueprint_version"),
                                  tests=stages.TestResults(passed=[c["path"] for c in health.get("checks", []) if c.get("ok")], failed=[c["path"] for c in health.get("checks", []) if not c.get("ok")]),
                                  evidence={"deployment_id": rec.get("deployment_id"), "status": rec.get("status"), "url": rec.get("url"), "health": health, "previous": rec.get("previous")},
                                  proposed_next_stage="maintenance")


async def _rollback(run: BossRun) -> None:
    from app.sitehost import engine as site

    rel = dict(run.release or {})
    prev = (rel.get("production") or {}).get("previous")
    outcome = "no previous release to roll back to — the unhealthy release stays live until fixed"
    if prev:
        try:
            await asyncio.to_thread(site.rollback, run.user_id, prev)
            back = await asyncio.to_thread(_wait, run.user_id, prev)
            outcome = f"rolled back to release {prev[:8]} ({back['status']})"
        except Exception as e:  # noqa: BLE001
            outcome = f"rollback failed: {getattr(e, 'message', str(e))[:200]}"
    rel["rollback"] = {"outcome": outcome, "at": _iso(_now())}
    stages.review(_deploy_sub(run, "Production unhealthy — rolled back", rel.get("production") or {}),
                  lambda s, g: stages.BoltDecision(decision="FAILED", stage="deployment", failed_criteria=["Production health checks pass"], evidence=[outcome],
                                                   next_owner="user", next_action="Rolled back; fix and retry."))
    checks = (rel.get("production") or {}).get("health", {}).get("checks", [])
    diagnosis = "; ".join(f"{c['path']} → {c['status']} {c['detail']}" for c in checks if not c["ok"]) or "health checks failed"
    run = transition(run.id, "FAILED", why=f"Unhealthy in production; {outcome}", release=rel, error="PRODUCTION_UNHEALTHY",
                     report={"outcome": "FAILED", "diagnosis": diagnosis, "rollback": outcome})
    say(run, "failed", f"Production health checks failed ({diagnosis}); {outcome}. I've recorded the diagnosis — retry once it's addressed.", "rolled-back")


# ── phase 7: Maintenance IO ─────────────────────────────────────────────────
FIRST_CHECKS = ("uptime", "performance", "deployment", "ssl")


async def _monitor(run: BossRun) -> None:
    opts = (run.plan or {}).get("options") or {}
    mon = {"available": False, "at": _iso(_now())}
    if not opts.get("maintenance", True):
        stages.skip(run.id, "maintenance", "Not requested for this run")
        transition(run.id, "SEO_SETUP", why="Maintenance IO not requested", monitoring={**mon, "skipped": True})
        return
    stages.start(run.id, "maintenance", "Checking the Maintenance IO registration")
    first = None
    try:
        from app.maintenance import scheduler
        from app.maintenance.models import MaintComponent, MaintProject
        from app.maintenance.service import session as maint_session

        with maint_session() as s:
            p = s.exec(select(MaintProject).where(MaintProject.source == "deployer", MaintProject.site_project_id == run.project_id, MaintProject.owner_uid == run.user_id)).first()
            comps = s.exec(select(MaintComponent).where(MaintComponent.project_id == p.id, MaintComponent.enabled == True)).all() if p else []  # noqa: E712
            pid, ids = (p.id if p else None), [(c.id, c.kind) for c in comps if c.kind in FIRST_CHECKS]
        ran = {}
        for cid, kind in ids:  # the first real checks — a component is "active" only after one ran
            ran[kind] = await asyncio.to_thread(scheduler.run_component, cid, "initial")
        first = ran.get("uptime")
        if pid:
            mon = {"available": True, "maintenance_project_id": pid, "first_check": {"ok": first.get("ok"), "summary": first.get("summary")} if first else None,
                   "checks": {k: {"ok": (v or {}).get("ok"), "summary": (v or {}).get("summary")} for k, v in ran.items()}, "at": _iso(_now())}
    except Exception as e:  # noqa: BLE001
        mon = {"available": False, "error": type(e).__name__, "at": _iso(_now())}
    run = _update(run.id, monitoring=mon)
    maint = delivery._maint(run)
    comps = maint.get("components", [])
    active = [c for c in comps if c["setup"] in ("active", "degraded")]
    sub = stages.StageSubmission(project_id=run.project_id, run_id=run.id, stage="maintenance", submitted_by="maintenance-io",
                                 summary=f"Registered: {maint.get('registered')}; {len(active)} of {len(comps)} components active",
                                 tests=stages.TestResults(passed=[k for k, v in (mon.get("checks") or {}).items() if v.get("ok")], failed=[k for k, v in (mon.get("checks") or {}).items() if v.get("ok") is False]),
                                 evidence={"registration": maint.get("project_id"), "components": comps}, proposed_next_stage="seo")
    if maint.get("registered") and active:
        degraded = [c for c in comps if c["setup"] in ("degraded", "failed")]
        stages.review(sub, lambda s, g: stages.BoltDecision(
            decision="APPROVED", stage="maintenance", passed_criteria=[f"Registered in Maintenance IO ({maint['project_id'][:8]})", f"{len(active)} component(s) ran their first check"],
            evidence=[f"{c['name'] or c['kind']}: {c['setup']}" for c in comps] + ([f"needs attention: {', '.join(c['kind'] for c in degraded)}"] if degraded else []),
            next_owner="seo-engine", next_action="Approved — monitoring is live." + (" Degraded components are reported, not hidden." if degraded else "")))
    else:
        why = "the release wasn't registered in Maintenance IO" if not maint.get("registered") else "no monitoring component could run a check"
        stages.review(sub, lambda s, g: stages.BoltDecision(decision="FAILED", stage="maintenance", failed_criteria=[f"Maintenance IO setup: {why}"],
                                                             evidence=[f"registered={maint.get('registered')}", f"error={mon.get('error') or maint.get('error') or '-'}"],
                                                             next_owner="user", next_action="Connect the app in Maintenance IO; delivery continues and reports this."))
    transition(run.id, "SEO_SETUP", why="Maintenance IO stage reviewed", monitoring=mon)


# ── phase 8: SEO initialization ─────────────────────────────────────────────
async def _seo_setup(run: BossRun) -> None:
    from app.maintenance import seo

    want = ((run.plan or {}).get("options") or {}).get("seo") or {}
    pid = (run.monitoring or {}).get("maintenance_project_id")
    if not want.get("initial_audit") and not want.get("schedule"):
        stages.skip(run.id, "seo", "Not requested — SEO stays off until you set it up in Maintenance IO")
        transition(run.id, "VERIFYING", why="SEO not requested")
        return
    stages.start(run.id, "seo", "Setting up SEO")
    result, schedule, problems = None, None, []
    if not pid:
        problems.append("SEO runs inside Maintenance IO, and the app isn't registered there")
    else:
        if want.get("initial_audit"):
            row, _ = seo.enqueue(pid, f"boss:{run.id}", "manual", "Bolt (pipeline)")
            if row.status == "queued":
                await asyncio.to_thread(seo.run_audit, row.id, "boss")
            result = seo.public_audit(seo.get_audit_row(pid, row.id), full=True)
            if result["status"] not in ("succeeded", "partial"):
                problems.append(f"Initial audit {result['status']}: {result['detail']}")
        if want.get("schedule"):
            try:
                schedule = seo.create_schedule_system(pid, want["schedule"], f"Bolt for {run.user_email or run.user_id}")
            except Exception as e:  # noqa: BLE001 — a bad schedule is reported, not fatal
                problems.append(f"Schedule not created: {getattr(e, 'message', str(e))[:200]}")
    seo_state = {"audit": {k: result.get(k) for k in ("id", "status", "health", "counts", "pages_crawled", "detail")} if result else None,
                 "schedule": {k: schedule.get(k) for k in ("id", "frequency", "time_of_day", "timezone", "next_run_at")} if schedule else None,
                 "automation": "none — SEO fixes go through Miso → your approval → Bolt → verification"}
    sub = stages.StageSubmission(project_id=run.project_id, run_id=run.id, stage="seo", submitted_by="seo-engine",
                                 summary=(f"Initial audit: health {result['health']}/100 on {result['pages_crawled']} pages" if result and result.get("health") is not None else "SEO configuration")
                                 + (f"; schedule {schedule['frequency']} next {schedule['next_run_at']}" if schedule else ""),
                                 evidence=seo_state, known_limitations=(result or {}).get("summary", {}).get("unavailable", []) if result else [], proposed_next_stage="delivery")
    if problems:
        stages.review(sub, lambda s, g: stages.BoltDecision(decision="FAILED", stage="seo", failed_criteria=problems, evidence=[f"maintenance_project={pid or 'none'}"],
                                                             next_owner="user", next_action="Delivery continues and reports this; SEO can be set up later in Maintenance IO."))
    else:
        stages.review(sub, lambda s, g: stages.BoltDecision(
            decision="APPROVED", stage="seo",
            passed_criteria=[c for c in [f"Initial audit {result['status']}: health {result['health']}/100, {result['counts'].get('critical', 0)} critical" if result else None,
                                         f"Schedule {schedule['frequency']} in {schedule['timezone']}, next run {schedule['next_run_at']}" if schedule else None] if c],
            evidence=[f"audit={result['id']}" if result else "audit=not requested", f"schedule={schedule['id']}" if schedule else "schedule=not requested", seo_state["automation"]],
            next_owner="verifier", next_action="Approved — findings are recommendations, not blockers."))
    transition(run.id, "VERIFYING", why="SEO stage reviewed", monitoring={**(run.monitoring or {}), "seo": seo_state})


# ── phase 9: final verification & delivery report ───────────────────────────
async def _verify(run: BossRun) -> None:
    stages.start(run.id, "delivery", "Re-checking the live app")
    url = ((run.release or {}).get("production") or {}).get("url") or ""
    health = await asyncio.to_thread(_health, url) if url else None
    maint = delivery._maint(run)
    run = get(run.id)
    report = delivery.build_report(run, health, maint)
    gates = {g["id"]: g for g in stages.snapshot(run.id)}
    open_mandatory = [g["label"] for g in gates.values() if g["mandatory"] and g["id"] != "delivery" and g["status"] not in stages.DONE]
    sub = stages.StageSubmission(project_id=run.project_id, run_id=run.id, stage="delivery", submitted_by="verifier", requirement=run.requirement,
                                 summary=f"Final verification: {report['outcome']}", evidence={"health": health, "report_outcome": report["outcome"]},
                                 tests=stages.TestResults(passed=[c["path"] for c in (health or {}).get("checks", []) if c["ok"]], failed=[c["path"] for c in (health or {}).get("checks", []) if not c["ok"]]),
                                 known_limitations=report["limitations"], acceptance_criteria=(run.plan or {}).get("acceptance_criteria", []))
    if report["outcome"] == "NOT_VERIFIED":
        failed = [f"Mandatory stage not approved: {x}" for x in open_mandatory] + ([] if health and health.get("healthy") else ["Production answers and passes its health checks"])
        stages.review(sub, lambda s, g: stages.BoltDecision(decision="FAILED", stage="delivery", failed_criteria=failed, evidence=[f"url={url or 'none'}"],
                                                             next_owner="user", next_action="Not declared complete — see the failed criteria."))
    else:
        stages.review(sub, lambda s, g: stages.BoltDecision(
            decision="APPROVED", stage="delivery", passed_criteria=["Every mandatory stage approved", f"Production healthy at {url}"],
            evidence=[f"{c['path']} → {c['status']}" for c in health["checks"]] + [f"outcome={report['outcome']}"], next_owner="user", next_action="Delivered."))
    run = transition(run.id, "COMPLETED", why=f"Final verification: {report['outcome']}", report=report)
    mon = run.monitoring or {}
    seo_audit_state = (mon.get("seo") or {}).get("audit")
    text = {"DELIVERED": "Done — verified.", "DELIVERED_WITH_ISSUES": "Delivered, with issues to look at.", "NOT_VERIFIED": "I couldn't verify the delivery, so I'm not calling it complete."}[report["outcome"]]
    text += f" The app is live at {url}." if url else ""
    text += (f" Maintenance IO's first check: {mon['first_check']['summary']}." if mon.get("first_check") else " Maintenance IO is watching it." if mon.get("available") else "")
    if seo_audit_state and seo_audit_state.get("health") is not None:
        text += f" Initial SEO audit: {seo_audit_state['health']}/100."
    text += " The delivery report lists every stage, what's verified and what still needs you. If an incident comes up, Remy diagnoses it and Bolt proposes a fix."
    say(run, "completed", text, "completed")


STEPS = {"RECEIVED": _understand, "PLANNING": _plan, "EXECUTING": _execute, "VALIDATING": _validate, "RETRYING": _retry, "APPROVED": None,
         "DEPLOYING": _deploy_step, "MONITORING": _monitor, "SEO_SETUP": _seo_setup, "VERIFYING": _verify}


async def _approved(run: BossRun) -> None:
    transition(run.id, "DEPLOYING", why="Release candidate authorised", release={**(run.release or {}), "stage": "candidate"})


STEPS["APPROVED"] = _approved


# ── user decisions ──────────────────────────────────────────────────────────
def approve_release(user: dict, run_id: str) -> dict:
    run = get(run_id, str(user.get("uid")))
    if run.status != "AWAITING_RELEASE":
        raise BossError("INVALID_STATE", "There's no release waiting for approval.", 409)
    if not (run.gate or {}).get("passed"):
        raise BossError("INVALID_STATE", "Only a release that passed the quality gate can go to production.", 409)
    rel = {**(run.release or {}), "stage": "production"}
    run = transition(run.id, "DEPLOYING", by=str(user.get("email") or user.get("uid")), why="Production release approved", release=rel,
                     approvals=[*(run.approvals or []), {"kind": "production", "by": str(user.get("email") or user.get("uid")), "at": _iso(_now())}])
    start(run.id)
    return public(get(run.id))


def keep_preview(user: dict, run_id: str) -> dict:
    run = get(run_id, str(user.get("uid")))
    if run.status != "AWAITING_RELEASE":
        raise BossError("INVALID_STATE", "There's no release waiting for approval.", 409)
    if stages.status(run.id, "deployment") == "SUBMITTED_FOR_REVIEW":
        stages.move(run.id, "deployment", "SKIPPED", str(user.get("email") or user.get("uid")), "Kept on preview by the user — not published")
    for sid in ("maintenance", "seo", "delivery"):
        stages.skip(run.id, sid, "Not in production (kept on preview)")
    run = transition(run.id, "COMPLETED", by=str(user.get("email") or user.get("uid")), why="Kept on preview",
                     report={"outcome": "PREVIEW_ONLY", "url": ((run.release or {}).get("candidate") or {}).get("url"),
                             "stages": {g["id"]: {"status": g["status"], "attempts": g["attempts"], "detail": g["detail"]} for g in stages.snapshot(run.id)}})
    say(run, "completed", "OK — it stays on the private preview; nothing was published to production.", "kept-preview")
    return public(get(run.id))


def retry(user: dict, run_id: str, requirement: Optional[str] = None) -> dict:
    """BLOCKED → another round: the user grants budget, or clarifies the request."""
    run = get(run_id, str(user.get("uid")))
    if run.status != "BLOCKED":
        raise BossError("INVALID_STATE", "Only a blocked run can be retried.", 409)
    by = str(user.get("email") or user.get("uid"))
    if run.error == "NEEDS_CLARIFICATION" or not (run.plan or {}).get("blueprint"):
        req = (requirement or "").strip() or run.requirement
        if len(req.split()) < 4:
            raise BossError("INVALID", "Describe the app in a sentence or two.")
        run = transition(run.id, "PLANNING", by=by, why="Clarified by the user", requirement=req, error="", tasks={})
        if stages.status(run.id, "intake") != "APPROVED":
            _review_intake(run)
        if stages.status(run.id, "blueprint") in ("BLOCKED", "FAILED"):
            stages.move(run.id, "blueprint", "PENDING", by, "Clarified request — planning again")
    else:
        tasks = {k: dict(v) for k, v in (run.tasks or {}).items()}
        for a in ("backend", "frontend"):
            if a in tasks and tasks[a].get("status") in ("retry", "submitted"):
                tasks[a]["status"] = "retry"
        run = transition(run.id, "RETRYING", by=by, why="Another round granted by the user", tasks=tasks, error="", retry_limit=run.retry_limit + 1)
    say(run, "retry", "Thanks — I'm picking it up again from where it stopped.", f"user-retry-{len(run.transitions)}")
    start(run.id)
    return public(get(run.id))


def cancel(user: dict, run_id: str) -> dict:
    run = get(run_id, str(user.get("uid")))
    if run.status in TERMINAL:
        raise BossError("INVALID_STATE", "This run is already finished.", 409)
    if "FAILED" not in TRANSITIONS.get(run.status, set()) and run.status not in ("BLOCKED", "AWAITING_RELEASE"):
        raise BossError("BUSY", "Wait for the current step to finish, then cancel.", 409)
    if run.status == "AWAITING_RELEASE":
        return keep_preview(user, run_id)
    run = transition(run.id, "FAILED", by=str(user.get("email") or user.get("uid")), why="Cancelled by the user", error="CANCELLED", report={"outcome": "CANCELLED"})
    say(run, "cancelled", "Cancelled. Nothing was published to production.", "cancelled")
    return public(get(run.id))


def claimable(limit: int = 50) -> list[str]:
    """Active runs nobody is driving: new ones, and those whose driver died."""
    now = _naive(_now())
    with Session(engine) as s:
        rows = s.exec(select(BossRun.id).where(BossRun.status.in_(ACTIVE))  # type: ignore[attr-defined]
                      .where(or_(BossRun.lease_until.is_(None), BossRun.lease_until < now))  # type: ignore[union-attr]
                      .order_by(BossRun.created_at).limit(limit)).all()
    return list(rows)


def recover() -> int:
    """Housekeeping (startup and every RECOVER_EVERY_S): resume runs whose driver died."""
    ids = claimable()
    for rid in ids:
        start(rid)
    return len(ids)


def housekeeping(stop: threading.Event) -> None:
    """The API's recovery loop in inline mode; the Boss worker runs its own."""
    while not stop.wait(RECOVER_EVERY_S):
        try:
            recover()
        except Exception:  # noqa: BLE001
            log.exception("boss recovery pass failed")


_ = Any
