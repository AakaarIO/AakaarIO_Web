# app/agents/boss/stages.py
#
# Bolt's stage gates — continuous supervision of the whole lifecycle.
#
# Every run has one persistent gate per stage. Work on a stage is SUBMITTED to
# Bolt as a StageSubmission (what changed, evidence, test results, known
# limitations); Bolt answers with a BoltDecision (approved / changes requested
# / blocked / failed, with passed and failed criteria, evidence, the fixes and
# who owns them next). Submissions and decisions are kept append-only
# (boss_reviews); each gate keeps its transition history (boss_stage_gates).
#
#   PENDING ─► IN_PROGRESS ─► SUBMITTED_FOR_REVIEW ─► APPROVED
#                                   │                   │ a later change
#                                   ▼                   ▼ re-opens it
#                           CHANGES_REQUESTED ─► RETESTING ─► SUBMITTED_FOR_REVIEW …
#                                   └─(retries used up)─► BLOCKED
#   FAILED   the stage ran and failed (e.g. production unhealthy)
#   SKIPPED  an optional stage nobody asked for (maintenance / SEO), with the reason
#
# Rules enforced here, in code:
#   • a stage can't start (IN_PROGRESS) before the stages it depends on are
#     APPROVED (or SKIPPED, for optional ones) — the blueprint gate holds
#     backend and frontend; integration waits for both
#   • the agent that did the work can't approve it: submitter ≠ reviewer
#   • APPROVED needs evidence and no failed criteria
#   • invalidate(): a change to an approved stage re-opens it (RETESTING) and
#     sends every stage that depended on it back to PENDING

from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal, Optional

from pydantic import BaseModel, Field, model_validator
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from app.models.pipeline import BossReview, BossStageGate
from app.services.audit_service import Event


def _db():
    """The workflow's database (one place to point at — tests swap workflow.engine)."""
    from app.agents.boss import workflow

    return workflow.engine


class _Audit:
    def log(self, *a, **kw):
        from app.agents.boss import workflow

        return workflow.audit.log(*a, **kw)


audit = _Audit()

# (id, label shown to the user, who does the work, mandatory)
STAGES = [
    ("intake", "Understanding the request", "boss-intake", True),
    ("blueprint", "Blueprint", "blueprint", True),
    ("backend", "Backend", "backend", True),
    ("frontend", "Frontend", "frontend", True),
    ("integration", "Integration", "integration", True),
    ("testing", "Quality checks & readiness", "test-runner", True),
    ("deployment", "Deployment", "deployer", True),
    ("maintenance", "Maintenance IO", "maintenance-io", False),
    ("seo", "SEO", "seo-engine", False),
    ("delivery", "Final verification", "verifier", True),
]
STAGE_IDS = [s[0] for s in STAGES]
LABEL = {s[0]: s[1] for s in STAGES}
OWNER = {s[0]: s[2] for s in STAGES}
MANDATORY = {s[0] for s in STAGES if s[3]}
DEPENDS = {
    "intake": [], "blueprint": ["intake"], "backend": ["blueprint"], "frontend": ["blueprint"], "integration": ["backend", "frontend"],
    "testing": ["integration"], "deployment": ["testing"], "maintenance": ["deployment"], "seo": ["deployment"], "delivery": ["deployment"],
}
STATES = ("PENDING", "IN_PROGRESS", "SUBMITTED_FOR_REVIEW", "CHANGES_REQUESTED", "RETESTING", "APPROVED", "BLOCKED", "FAILED", "SKIPPED")
TRANSITIONS = {
    "PENDING": {"IN_PROGRESS", "BLOCKED", "SKIPPED", "FAILED"},
    "IN_PROGRESS": {"SUBMITTED_FOR_REVIEW", "BLOCKED", "FAILED"},
    "SUBMITTED_FOR_REVIEW": {"APPROVED", "CHANGES_REQUESTED", "BLOCKED", "FAILED", "SKIPPED"},
    "CHANGES_REQUESTED": {"RETESTING", "BLOCKED"},
    "RETESTING": {"SUBMITTED_FOR_REVIEW", "BLOCKED", "FAILED"},
    "APPROVED": {"RETESTING", "PENDING"},             # re-opened by a later change
    "BLOCKED": {"RETESTING", "IN_PROGRESS", "PENDING", "FAILED"},  # the user grants another round / clarifies
    "FAILED": {"PENDING", "RETESTING"},
    "SKIPPED": {"PENDING"},
}
DONE = ("APPROVED", "SKIPPED")


class GateError(Exception):
    def __init__(self, code: str, message: str, status: int = 409):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _iso(dt) -> Optional[str]:
    if not dt:
        return None
    dt = dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt
    return dt.isoformat().replace("+00:00", "Z")


# ── the review contract ─────────────────────────────────────────────────────
class TestResults(BaseModel):
    passed: list[str] = Field(default_factory=list)
    failed: list[str] = Field(default_factory=list)
    not_run: list[str] = Field(default_factory=list)   # unsupported / unavailable — never counted as passed


class StageSubmission(BaseModel):
    """What an agent or service hands Bolt for review."""

    project_id: str
    run_id: str
    stage: str
    submitted_by: str
    requirement: str = Field(default="", max_length=6000)
    blueprint_version: Optional[int] = None
    summary: str = Field(min_length=1, max_length=2000)
    changed_files: list[str] = Field(default_factory=list)
    api_changes: list[str] = Field(default_factory=list)
    schema_changes: list[str] = Field(default_factory=list)
    tests: TestResults = Field(default_factory=TestResults)
    security: list[str] = Field(default_factory=list)
    known_limitations: list[str] = Field(default_factory=list)
    acceptance_criteria: list[str] = Field(default_factory=list)
    proposed_next_stage: Optional[str] = None
    evidence: dict = Field(default_factory=dict)

    @model_validator(mode="after")
    def _known_stage(self):
        if self.stage not in STAGE_IDS:
            raise ValueError(f"unknown stage {self.stage}")
        return self


class BoltDecision(BaseModel):
    """Bolt's structured answer to a submission."""

    decision: Literal["APPROVED", "CHANGES_REQUESTED", "BLOCKED", "FAILED"]
    stage: str
    reviewer: str = "bolt"
    passed_criteria: list[str] = Field(default_factory=list)
    failed_criteria: list[str] = Field(default_factory=list)
    evidence: list[str] = Field(default_factory=list)
    required_fixes: list[str] = Field(default_factory=list)
    next_owner: str = ""
    retry_count: int = 0
    next_action: str = ""

    @model_validator(mode="after")
    def _approval_needs_evidence(self):
        if self.decision == "APPROVED" and self.failed_criteria:
            raise ValueError("an approval can't carry failed criteria")
        if self.decision == "APPROVED" and not (self.evidence or self.passed_criteria):
            raise ValueError("an approval needs evidence")
        if self.decision == "CHANGES_REQUESTED" and not self.required_fixes:
            raise ValueError("changes requested without saying which")
        return self


# ── persistence ─────────────────────────────────────────────────────────────
def init(run_id: str) -> None:
    """Create the run's gates (idempotent)."""
    with Session(_db()) as s:
        have = {g.stage for g in s.exec(select(BossStageGate).where(BossStageGate.run_id == run_id)).all()}
        for sid in STAGE_IDS:
            if sid not in have:
                s.add(BossStageGate(run_id=run_id, stage=sid, owner=OWNER[sid], detail="Waiting for " + ", ".join(LABEL[d].lower() for d in DEPENDS[sid]) if DEPENDS[sid] else "",
                                    history=[{"from": None, "to": "PENDING", "by": "bolt", "at": _iso(_now()), "why": "Run created"}]))
        try:
            s.commit()
        except IntegrityError:
            s.rollback()


def _gates(s, run_id: str) -> dict:
    return {g.stage: g for g in s.exec(select(BossStageGate).where(BossStageGate.run_id == run_id)).all()}


def get(run_id: str) -> dict:
    with Session(_db()) as s:
        return {k: BossStageGate.model_validate(v.model_dump()) for k, v in _gates(s, run_id).items()}


def status(run_id: str, stage: str) -> str:
    g = get(run_id).get(stage)
    return g.status if g else "PENDING"


def _move(s, g: BossStageGate, to: str, by: str, why: str, detail: Optional[str] = None) -> None:
    if to == g.status:
        if detail is not None:
            g.detail = detail[:500]
        return
    if to not in TRANSITIONS[g.status]:
        raise GateError("INVALID_GATE_STATE", f"{LABEL[g.stage]}: {g.status.lower()} can't move to {to.lower()}.")
    g.history = [*(g.history or []), {"from": g.status, "to": to, "by": by, "at": _iso(_now()), "why": why[:300]}][-60:]
    g.status = to
    g.detail = (detail if detail is not None else why)[:500]
    g.updated_at = _now()


def move(run_id: str, stage: str, to: str, by: str = "bolt", why: str = "", detail: Optional[str] = None) -> BossStageGate:
    with Session(_db()) as s:
        gates = _gates(s, run_id)
        g = gates[stage]
        if to == "IN_PROGRESS":
            waiting = [d for d in DEPENDS[stage] if gates[d].status not in DONE]
            if waiting:
                raise GateError("GATE_CLOSED", f"{LABEL[stage]} can't start: {', '.join(LABEL[d] for d in waiting)} isn't approved yet.")
        _move(s, g, to, by, why, detail)
        s.add(g)
        s.commit()
        s.refresh(g)
        out = BossStageGate.model_validate(g.model_dump())
    audit.log(Event.STATE_TRANSITION, task_id=run_id, payload={"scope": "stage_gate", "stage": stage, "new_status": to, "by": by, "why": why[:200]})
    return out


def start(run_id: str, stage: str, why: str = "Work started") -> BossStageGate:
    """PENDING → IN_PROGRESS, or a re-run (CHANGES_REQUESTED / BLOCKED / FAILED / re-opened) → RETESTING."""
    st = status(run_id, stage)
    if st in ("IN_PROGRESS", "RETESTING"):
        return get(run_id)[stage]
    if st == "PENDING":
        return move(run_id, stage, "IN_PROGRESS", OWNER[stage], why)
    return move(run_id, stage, "RETESTING", OWNER[stage], why)


def review(sub: StageSubmission, decide) -> BoltDecision:
    """Submit work to Bolt and record his decision. `decide(sub, gate) -> BoltDecision`.

    The submitter can't be the reviewer: no agent approves its own stage."""
    if status(sub.run_id, sub.stage) != "SUBMITTED_FOR_REVIEW":
        start(sub.run_id, sub.stage, "Work submitted")  # PENDING → IN_PROGRESS, or a re-run → RETESTING
        move(sub.run_id, sub.stage, "SUBMITTED_FOR_REVIEW", sub.submitted_by, sub.summary[:200])
    g = get(sub.run_id)[sub.stage]
    d = decide(sub, g)
    if d.reviewer == sub.submitted_by:
        raise GateError("SELF_APPROVAL", f"{sub.submitted_by} can't review its own {LABEL[sub.stage].lower()} work.")
    if d.stage != sub.stage:
        raise GateError("WRONG_STAGE", "The decision is for a different stage.")
    with Session(_db()) as s:
        row = _gates(s, sub.run_id)[sub.stage]
        row.attempts += 1
        d = d.model_copy(update={"retry_count": row.attempts - 1})
        to = {"APPROVED": "APPROVED", "CHANGES_REQUESTED": "CHANGES_REQUESTED", "BLOCKED": "BLOCKED", "FAILED": "FAILED"}[d.decision]
        why = d.next_action or ("; ".join(d.failed_criteria[:3]) if d.failed_criteria else f"{len(d.passed_criteria)} criteria passed")
        _move(s, row, to, d.reviewer, why)
        row.last_decision = d.model_dump()
        s.add(row)
        s.add(BossReview(run_id=sub.run_id, stage=sub.stage, submitted_by=sub.submitted_by, reviewer=d.reviewer, submission=sub.model_dump(mode="json"),
                         decision=d.decision, passed_criteria=d.passed_criteria, failed_criteria=d.failed_criteria, evidence=d.evidence,
                         required_fixes=d.required_fixes, next_owner=d.next_owner, retry_count=d.retry_count, next_action=d.next_action))
        s.commit()
    audit.log(Event.STATE_TRANSITION, task_id=sub.run_id, project_id=sub.project_id,
              payload={"scope": "bolt_review", "stage": sub.stage, "decision": d.decision, "failed": d.failed_criteria[:5], "next_owner": d.next_owner})
    return d


def skip(run_id: str, stage: str, why: str) -> None:
    st = status(run_id, stage)
    if st == "SKIPPED":
        return
    if st not in ("PENDING", "SUBMITTED_FOR_REVIEW"):
        move(run_id, stage, "PENDING", "bolt", "Reset before skipping")
    move(run_id, stage, "SKIPPED", "bolt", why)


def wait(run_id: str, stage: str, detail: str) -> None:
    """Keep a stage where it is but say what it's waiting for."""
    with Session(_db()) as s:
        g = _gates(s, run_id)[stage]
        g.detail, g.updated_at = detail[:500], _now()
        s.add(g)
        s.commit()


def invalidate(run_id: str, stage: str, why: str) -> list[str]:
    """A change to `stage`: it re-opens (RETESTING) and every stage built on it goes back to PENDING."""
    reopened = []
    gates = get(run_id)
    if gates[stage].status in ("APPROVED", "FAILED"):
        move(run_id, stage, "RETESTING", "bolt", why)
        reopened.append(stage)
    frontier, seen = [stage], set()
    while frontier:
        cur = frontier.pop()
        for sid, deps in DEPENDS.items():
            if cur in deps and sid not in seen:
                seen.add(sid)
                frontier.append(sid)
                if get(run_id)[sid].status in ("APPROVED", "SUBMITTED_FOR_REVIEW", "CHANGES_REQUESTED", "RETESTING", "IN_PROGRESS", "FAILED"):
                    with Session(_db()) as s:
                        g = _gates(s, run_id)[sid]
                        if g.status != "PENDING":
                            g.history = [*(g.history or []), {"from": g.status, "to": "PENDING", "by": "bolt", "at": _iso(_now()), "why": f"Invalidated: {why}"[:300]}][-60:]
                            g.status, g.detail, g.updated_at = "PENDING", f"Needs re-review: {why}"[:500], _now()
                            s.add(g)
                            s.commit()
                            reopened.append(sid)
    if reopened:
        audit.log(Event.STATE_TRANSITION, task_id=run_id, payload={"scope": "stage_gate", "invalidated": reopened, "why": why[:200]})
    return reopened


def reviews(run_id: str, stage: Optional[str] = None, limit: int = 200) -> list[dict]:
    with Session(_db()) as s:
        q = select(BossReview).where(BossReview.run_id == run_id)
        if stage:
            q = q.where(BossReview.stage == stage)
        rows = s.exec(q.order_by(BossReview.id).limit(limit)).all()  # type: ignore[arg-type]
    return [{"id": r.id, "stage": r.stage, "submitted_by": r.submitted_by, "reviewer": r.reviewer, "decision": r.decision,
             "passed_criteria": r.passed_criteria, "failed_criteria": r.failed_criteria, "evidence": r.evidence, "required_fixes": r.required_fixes,
             "next_owner": r.next_owner, "retry_count": r.retry_count, "next_action": r.next_action, "summary": (r.submission or {}).get("summary"),
             "tests": (r.submission or {}).get("tests"), "known_limitations": (r.submission or {}).get("known_limitations"), "at": _iso(r.at)} for r in rows]


def snapshot(run_id: str) -> list[dict]:
    gates = get(run_id)
    out = []
    for sid, label, owner, mandatory in STAGES:
        g = gates.get(sid)
        if not g:
            out.append({"id": sid, "label": label, "owner": owner, "mandatory": mandatory, "status": "PENDING", "attempts": 0, "detail": "", "decision": None, "history": []})
            continue
        out.append({"id": sid, "label": label, "owner": owner, "mandatory": mandatory, "status": g.status, "attempts": g.attempts, "detail": g.detail,
                    "decision": g.last_decision or None, "history": g.history, "depends_on": DEPENDS[sid], "updated_at": _iso(g.updated_at)})
    return out


# ── decisions from checks ───────────────────────────────────────────────────
def decide_from_checks(stage: str, checks: list[dict], *, owner_on_fail: str, retries_left: bool, next_on_pass: str) -> BoltDecision:
    """Bolt's decision from executed checks: BLOCKING failures decide; not-run checks are never passes."""
    passed = [f"{c['label']}: {c['detail']}" for c in checks if c["status"] == "passed"]
    failed = [f"{c['label']}: {c['detail']}" for c in checks if c["status"] != "passed" and c.get("severity", "BLOCKING") == "BLOCKING"]
    advisory = [f"{c['label']} ({c['status'].replace('_', ' ')}): {c['detail']}" for c in checks if c["status"] != "passed" and c.get("severity") == "ADVISORY"]
    evidence = [f"{c['key']}={c['status']}" for c in checks]
    if not failed:
        return BoltDecision(decision="APPROVED", stage=stage, passed_criteria=passed, evidence=evidence + [f"advisory: {a}" for a in advisory],
                            next_owner=next_on_pass, next_action=f"Approved — {LABEL.get(next_on_pass, next_on_pass)} may proceed." if next_on_pass in LABEL else "Approved.")
    fixes = [f"[{c['label']}] {c.get('fix_instruction') or 'Make this check pass.'}" for c in checks if c["status"] != "passed" and c.get("severity", "BLOCKING") == "BLOCKING"]
    if not retries_left:
        return BoltDecision(decision="BLOCKED", stage=stage, passed_criteria=passed, failed_criteria=failed, evidence=evidence, required_fixes=fixes,
                            next_owner="user", next_action="Retry budget used up — blocked until the user grants another round or refines the request.")
    return BoltDecision(decision="CHANGES_REQUESTED", stage=stage, passed_criteria=passed, failed_criteria=failed, evidence=evidence, required_fixes=fixes,
                        next_owner=owner_on_fail, next_action=f"Returned to the {owner_on_fail} agent for correction, then re-review.")
