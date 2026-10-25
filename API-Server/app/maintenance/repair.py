# app/maintenance/repair.py
#
# Fix Center & repair orchestrator: recommend → (approve) → execute → verify.
#
# Actions are an allow-list — nothing else can be executed:
#
#   manual            Mode 1 "explain": the recommended steps; a person makes
#                     the change, then "Mark done" runs the verification.
#   recheck           low risk, read-only: run the affected checks now.
#   pause_component   low risk: snooze one component for N minutes.
#   rollback_release  HIGH risk, needs an admin's approval: make the previous
#                     Deployer.io release live again (Site Host rollback, which
#                     re-verifies that release before switching), then verify.
#
# Policy automation (Mode 4) may only run actions marked `automatable`, and
# only when the project's policy enables them.
#
# A repair is "succeeded" ONLY when its verification checks pass. Otherwise it
# is "failed", the incident goes back to open, and admins are notified.
# Approver, executor identity and results go to the activity log and the
# platform's audit trail. Production actions run through Bolt's tool gate
# (crew_tools) — Remy never executes them. Code changes are Bolt's tasks
# (bolt.py): built on a preview, quality-gated, published only with approval.

from __future__ import annotations

import os
import threading
import time
from datetime import timedelta
from typing import Optional

from sqlalchemy import update
from sqlmodel import select

from app.maintenance.models import MaintComponent, MaintIncident, MaintProject, MaintRepair, iso, utcnow
from app.maintenance.service import MaintError, audit, log_activity, rank, session

ACTIONS = {
    "manual": {"title": "Follow the recommended steps", "risk": "medium", "role": "developer", "approval": False, "automatable": None,
               "changes": "Made by a person, outside Maintenance IO.", "side_effects": "Depends on the change you make."},
    "recheck": {"title": "Re-run the affected checks", "risk": "low", "role": "developer", "approval": False, "automatable": "auto_recheck",
                "changes": "None — read-only checks.", "side_effects": "None."},
    "pause_component": {"title": "Snooze this component", "risk": "low", "role": "developer", "approval": False, "automatable": "auto_pause_flapping",
                        "changes": "The component stops checking for a while.", "side_effects": "Problems in that area aren't detected while snoozed."},
    "rollback_release": {"title": "Roll back to the previous release", "risk": "high", "role": "admin", "approval": True, "automatable": None,
                         "changes": "Production switches to the previous Deployer.io release (one pointer change; nothing is deleted).",
                         "side_effects": "Changes in the current release disappear from the live site until it's fixed and redeployed."},
}


def inline() -> bool:
    return (os.getenv("MAINT_INLINE_REPAIRS") or "").strip().lower() in ("1", "true", "yes")


def public(r: MaintRepair) -> dict:
    return {
        "id": r.id, "incident_id": r.incident_id, "action": r.action, "title": r.title, "params": r.params, "plan": r.plan, "risk": r.risk,
        "required_role": r.required_role, "requires_approval": r.requires_approval, "status": r.status, "proposed_by": r.proposed_by,
        "approved_by": r.approved_by, "approved_at": iso(r.approved_at), "executed_by": r.executed_by, "result": r.result,
        "created_at": iso(r.created_at), "finished_at": iso(r.finished_at),
    }


def _plan(action: str, inc: MaintIncident, steps: list, extra: Optional[dict] = None) -> dict:
    a = ACTIONS[action]
    recover = 2
    return {
        "problem": inc.title, "evidence": (inc.diagnosis or {}).get("facts", [])[:4], "proposed": a["changes"], "steps": steps,
        "affected": inc.affected or inc.category, "expected": "The affected checks pass again and the incident resolves.",
        "side_effects": a["side_effects"], "risk": a["risk"], "permissions": f"{a['role']} or higher" + (" — needs approval" if a["approval"] else ""),
        "rollback": (extra or {}).get("rollback", "Nothing to undo — this action doesn't change your systems." if action in ("recheck",) else "Undo the change you made."),
        "verification": f"{recover} consecutive passing checks of the affected component.", **(extra or {}),
    }


def _previous_release(project: MaintProject, current_id: Optional[str]) -> Optional[dict]:
    from app.sitehost import engine as site

    deps = site.list_deployments(project.owner_uid, project.site_project_id, "production", 30)
    return next((d for d in deps if d["id"] != current_id and d.get("rollback_available")), None)


def propose_for(incident_id: str) -> list[dict]:
    """Proposals that fit a new incident (from its diagnosis). Idempotent per incident + action."""
    from app.maintenance import notify

    with session() as s:
        inc = s.get(MaintIncident, incident_id)
        project = s.get(MaintProject, inc.project_id)
        inc, project = MaintIncident.model_validate(inc.model_dump()), MaintProject.model_validate(project.model_dump())
        have = {r.action for r in s.exec(select(MaintRepair).where(MaintRepair.incident_id == incident_id, MaintRepair.status.in_(["proposed", "approved", "executing", "verifying"]))).all()}  # type: ignore[attr-defined]
    d = inc.diagnosis or {}
    made = []
    rows = []
    if "manual" not in have and d.get("next_steps"):
        rows.append(MaintRepair(project_id=project.id, incident_id=inc.id, action="manual", title=ACTIONS["manual"]["title"], risk="medium",
                                required_role="developer", requires_approval=False, plan=_plan("manual", inc, d["next_steps"]), proposed_by="diagnosis"))
    if "rollback_release" in (d.get("can_repair") or []) and "rollback_release" not in have and project.source == "deployer" and project.site_project_id:
        prev = None
        try:
            prev = _previous_release(project, inc.related_deployment)
        except Exception:  # noqa: BLE001
            prev = None
        if prev:
            cur = (d.get("release") or {}).get("commit") or (inc.related_deployment or "")[:12]
            rows.append(MaintRepair(
                project_id=project.id, incident_id=inc.id, action="rollback_release", title=f"Roll back production to {(prev.get('commit') or prev['id'])[:12]}",
                params={"deployment_id": prev["id"], "from": inc.related_deployment}, risk="high", required_role="admin", requires_approval=True, proposed_by="diagnosis",
                plan=_plan("rollback_release", inc, [f"Make release {(prev.get('commit') or prev['id'])[:12]} live again (it's re-verified before switching).", "Verify the affected checks pass.", f"Fix release {cur} and redeploy."],
                           {"rollback": f"Deployer.io keeps release {cur}: roll forward to it from the history at any time.", "target_release": {"id": prev["id"], "commit": prev.get("commit"), "created_at": prev.get("created_at")}}),
            ))
    with session() as s:
        for r in rows:
            s.add(r)
        s.commit()
        for r in rows:
            s.refresh(r)
            made.append(public(r))
    needs_approval = [r for r in made if r["requires_approval"]]
    if needs_approval:
        with session() as s:
            row = s.get(MaintIncident, incident_id)
            row.status = "awaiting_approval"
            from app.maintenance.incidents import event

            event(s, row.id, "repair", f"Proposed: {needs_approval[0]['title']} — waiting for an admin's approval.")
            s.add(row)
            s.commit()
            row = MaintIncident.model_validate(row.model_dump())
        notify.incident(project, row, "awaiting_approval")
    for r in made:
        log_activity(project.id, "repair", f"Proposed: {r['title']} ({r['risk']} risk)", "diagnosis", repair_id=r["id"], incident_id=incident_id)
    return made


def on_incident_change(inc: MaintIncident, kind: str) -> None:
    """Policy automation and bookkeeping when an incident opens or resolves."""
    with session() as s:
        project = s.get(MaintProject, inc.project_id)
        policy = dict(project.policy or {}) if project else {}
        if kind in ("opened", "reopened") and policy.get("auto_recheck") and inc.component_id:
            comp = s.get(MaintComponent, inc.component_id)
            soon = utcnow() + timedelta(seconds=120)
            if comp and (comp.next_run_at is None or (comp.next_run_at.replace(tzinfo=soon.tzinfo) if comp.next_run_at.tzinfo is None else comp.next_run_at) > soon):
                comp.next_run_at = soon
                s.add(comp)
                s.commit()
                log_activity(inc.project_id, "policy", f"Policy: confirmation check of {comp.name} in 2 minutes (auto re-check)", "policy", incident_id=inc.id)
        if kind == "resolved":
            for r in s.exec(select(MaintRepair).where(MaintRepair.incident_id == inc.id, MaintRepair.status == "proposed")).all():
                r.status, r.finished_at = "rejected", utcnow()
                r.result = {**(r.result or {}), "reason": "No longer needed — the incident resolved."}
                s.add(r)
            s.commit()


def list_repairs(project_id: str, status: Optional[str] = None) -> list[dict]:
    with session() as s:
        q = select(MaintRepair).where(MaintRepair.project_id == project_id)
        if status == "pending":
            q = q.where(MaintRepair.status.in_(["proposed", "approved", "executing", "verifying"]))  # type: ignore[attr-defined]
        elif status:
            q = q.where(MaintRepair.status == status)
        return [public(r) for r in s.exec(q.order_by(MaintRepair.created_at.desc()).limit(200)).all()]  # type: ignore[attr-defined]


def _get(project_id: str, repair_id: str) -> MaintRepair:
    with session() as s:
        r = s.get(MaintRepair, repair_id)
        if not r or r.project_id != project_id:
            raise MaintError("NOT_FOUND", "Repair not found.", 404)
        return MaintRepair.model_validate(r.model_dump())


def _set(repair_id: str, **fields) -> MaintRepair:
    with session() as s:
        r = s.get(MaintRepair, repair_id)
        for k, v in fields.items():
            setattr(r, k, v)
        s.add(r)
        s.commit()
        s.refresh(r)
        return MaintRepair.model_validate(r.model_dump())


def _transition(repair_id: str, frm: tuple[str, ...], **fields) -> MaintRepair:
    """Move a repair on only if it's still in one of `frm` — one atomic UPDATE,
    so two people approving / executing at the same moment can't both win
    (BUG-021). The loser gets a 409."""
    with session() as s:
        res = s.exec(update(MaintRepair).where(MaintRepair.id == repair_id, MaintRepair.status.in_(frm)).values(**fields))  # type: ignore[attr-defined]
        s.commit()
        if res.rowcount != 1:
            r = s.get(MaintRepair, repair_id)
            raise MaintError("CONFLICT", f"This repair is already {r.status if r else 'gone'}.", 409)
        return MaintRepair.model_validate(s.get(MaintRepair, repair_id).model_dump())


def _incident_status(incident_id: Optional[str], status: str, text: str, actor: str = "system") -> None:
    if not incident_id:
        return
    from app.maintenance.incidents import event

    with session() as s:
        inc = s.get(MaintIncident, incident_id)
        if inc and inc.status != "resolved":
            inc.status = status
            s.add(inc)
        event(s, incident_id, "repair", text, actor)
        s.commit()


def propose_manual(a, incident_id: str, title: str, steps: list) -> dict:
    a.need("propose_repair")
    with session() as s:
        inc = s.get(MaintIncident, incident_id)
        if not inc or inc.project_id != a.project.id:
            raise MaintError("NOT_FOUND", "Incident not found.", 404)
        inc = MaintIncident.model_validate(inc.model_dump())
    steps = [str(x)[:300] for x in steps if str(x).strip()][:10]
    if not steps:
        raise MaintError("INVALID", "Add at least one step.")
    with session() as s:
        r = MaintRepair(project_id=a.project.id, incident_id=incident_id, action="manual", title=(title or "Proposed fix")[:120], risk="medium", required_role="developer",
                        requires_approval=False, plan=_plan("manual", inc, steps), proposed_by=a.actor)
        s.add(r)
        s.commit()
        s.refresh(r)
        out = public(r)
    log_activity(a.project.id, "repair", f"Proposed: {out['title']}", a.actor, repair_id=out["id"], incident_id=incident_id)
    return out


def approve(a, repair_id: str) -> dict:
    r = _get(a.project.id, repair_id)
    a.need("approve_repair")
    if rank(a.role) < rank(r.required_role):
        raise MaintError("FORBIDDEN", f"This repair needs {r.required_role} or higher.", 403)
    if r.status != "proposed":
        raise MaintError("CONFLICT", f"This repair is already {r.status}.", 409)
    r = _transition(repair_id, ("proposed",), status="approved", approved_by=a.actor, approved_at=utcnow())
    log_activity(a.project.id, "repair", f"Approved: {r.title}", a.actor, repair_id=r.id)
    audit("MAINT_REPAIR_APPROVED", a.project.id, a.actor, repair_id=r.id, action=r.action, params=r.params)
    _incident_status(r.incident_id, "fix_in_progress", f"Approved by {a.actor}: {r.title}", a.actor)
    return execute(a, repair_id, approved=True)


def reject(a, repair_id: str, reason: str = "") -> dict:
    r = _get(a.project.id, repair_id)
    a.need("approve_repair" if r.requires_approval else "propose_repair")
    if r.status not in ("proposed", "approved"):
        raise MaintError("CONFLICT", f"This repair is already {r.status}.", 409)
    r = _transition(repair_id, ("proposed", "approved"), status="rejected", finished_at=utcnow(), result={**(r.result or {}), "reason": (reason or "Rejected")[:300], "by": a.actor})
    log_activity(a.project.id, "repair", f"Rejected: {r.title}" + (f" — {reason}" if reason else ""), a.actor, repair_id=r.id)
    if r.incident_id:
        with session() as s:
            inc = s.get(MaintIncident, r.incident_id)
            pending = s.exec(select(MaintRepair).where(MaintRepair.incident_id == r.incident_id, MaintRepair.requires_approval == True, MaintRepair.status == "proposed")).first()  # noqa: E712
            if inc and inc.status == "awaiting_approval" and not pending:
                inc.status = "investigating"
                s.add(inc)
                s.commit()
    return public(r)


def execute(a, repair_id: str, approved: bool = False) -> dict:
    """Run a repair the caller may run. Approval-gated actions must be approved first."""
    r = _get(a.project.id, repair_id)
    if rank(a.role) < rank(r.required_role):
        raise MaintError("FORBIDDEN", f"This repair needs {r.required_role} or higher.", 403)
    if r.requires_approval and r.status != "approved":
        raise MaintError("APPROVAL_REQUIRED", "An admin has to approve this repair first.", 409)
    if not r.requires_approval and r.status not in ("proposed",):
        raise MaintError("CONFLICT", f"This repair is already {r.status}.", 409)
    if r.action == "manual":
        raise MaintError("MANUAL", "Make the change yourself, then use “Mark done & verify”.", 409)
    executor = f"Bolt on behalf of {r.approved_by or a.actor}"  # actions run through Bolt's tool gate
    r = _transition(repair_id, ("approved",) if r.requires_approval else ("proposed",), status="executing", executed_by=executor)
    log_activity(a.project.id, "repair", f"Executing: {r.title}", executor, repair_id=r.id)
    audit("MAINT_REPAIR_EXECUTE", a.project.id, a.actor, repair_id=r.id, action=r.action, params=r.params, executor=executor)
    _incident_status(r.incident_id, "fix_in_progress", f"Executing: {r.title}", executor)
    if inline():
        _run(r.id)
    else:
        threading.Thread(target=_run, args=(r.id,), name=f"repair-{r.id[:8]}", daemon=True).start()
    return public(_get(a.project.id, repair_id))


def mark_done(a, repair_id: str) -> dict:
    """A manual fix was applied — verify it."""
    a.need("propose_repair")
    r = _get(a.project.id, repair_id)
    if r.action != "manual" or r.status not in ("proposed", "failed"):
        raise MaintError("CONFLICT", "Only a pending manual fix can be marked done.", 409)
    r = _transition(repair_id, ("proposed", "failed"), status="verifying", executed_by=a.actor)
    log_activity(a.project.id, "repair", f"Marked done: {r.title} — verifying", a.actor, repair_id=r.id)
    _incident_status(r.incident_id, "verifying", f"{a.actor} applied a fix — verifying.", a.actor)
    if inline():
        _verify(r.id)
    else:
        threading.Thread(target=_verify, args=(r.id,), daemon=True).start()
    return public(_get(a.project.id, repair_id))


def _components_for(r: MaintRepair) -> list[str]:
    with session() as s:
        if r.incident_id:
            inc = s.get(MaintIncident, r.incident_id)
            if inc and inc.component_id:
                return [inc.component_id]
        return [c.id for c in s.exec(select(MaintComponent).where(MaintComponent.project_id == r.project_id, MaintComponent.kind.in_(["uptime", "api"]))).all()]  # type: ignore[attr-defined]


def _verify(repair_id: str, attempts: int = 2) -> bool:
    from app.maintenance import notify, scheduler

    r = _get_any(repair_id)
    results, passed = [], True
    delay = float(os.getenv("MAINT_VERIFY_DELAY_S") or 5)
    for i in range(attempts):
        if i:
            time.sleep(delay)
        for cid in _components_for(r):
            out = scheduler.run_component(cid, reason="verification")
            if out is None:
                continue
            results.append({"component_id": cid, "ok": out["ok"], "summary": out["summary"], "at": out["checked_at"]})
            passed = passed and out["ok"]
    passed = passed and bool(results)
    r = _set(repair_id, status="succeeded" if passed else "failed", finished_at=utcnow(), result={**(r.result or {}), "verification": results, "verified": passed})
    text = f"{'Verified' if passed else 'Verification failed'}: {r.title} — " + ("all checks passed." if passed else "the affected checks still fail.")
    log_activity(r.project_id, "verification", text, "system", repair_id=r.id)
    if r.incident_id:
        if not passed:
            _incident_status(r.incident_id, "open", text)
        with session() as s:
            inc = s.get(MaintIncident, r.incident_id)
            project = s.get(MaintProject, r.project_id)
            inc, project = MaintIncident.model_validate(inc.model_dump()), MaintProject.model_validate(project.model_dump())
        notify.incident(project, inc, "repair", text)
    return passed


def _get_any(repair_id: str) -> MaintRepair:
    with session() as s:
        return MaintRepair.model_validate(s.get(MaintRepair, repair_id).model_dump())


def _run(repair_id: str) -> None:
    from app.maintenance import scheduler

    r = _get_any(repair_id)
    try:
        if r.action == "recheck":
            _set(repair_id, status="verifying")
            _verify(repair_id, attempts=1)
        elif r.action == "pause_component":
            mins = int(r.params.get("minutes") or 60)
            with session() as s:
                c = s.get(MaintComponent, r.params.get("component_id"))
                if not c or c.project_id != r.project_id:
                    raise RuntimeError("The component no longer exists.")
                c.status, c.status_detail, c.next_run_at = "paused", f"Snoozed for {mins} min", utcnow() + timedelta(minutes=mins)
                s.add(c)
                s.commit()
            _set(repair_id, status="succeeded", finished_at=utcnow(), result={"snoozed_min": mins})
        elif r.action == "rollback_release":
            _rollback(r)
        else:
            raise RuntimeError(f"Unknown action {r.action}.")
    except Exception as e:  # noqa: BLE001
        msg = str(e)[:300] or type(e).__name__
        _set(repair_id, status="failed", finished_at=utcnow(), result={**(r.result or {}), "error": msg})
        log_activity(r.project_id, "repair", f"Failed: {r.title} — {msg}", "system", repair_id=r.id)
        _incident_status(r.incident_id, "open", f"Repair failed: {msg}")
        from app.maintenance import notify

        if r.incident_id:
            with session() as s:
                inc = MaintIncident.model_validate(s.get(MaintIncident, r.incident_id).model_dump())
                project = MaintProject.model_validate(s.get(MaintProject, r.project_id).model_dump())
            notify.incident(project, inc, "repair", f"Repair failed: {msg}. Nothing else was changed; a person needs to look at it.")
    _ = scheduler


def _rollback(r: MaintRepair) -> None:
    from app.sitehost import engine as site
    from app.sitehost.engine import DeployError

    with session() as s:
        project = MaintProject.model_validate(s.get(MaintProject, r.project_id).model_dump())
    target = r.params.get("deployment_id")
    from app.maintenance import crew_tools

    # Only undo the release this was proposed against. If production has moved
    # on since (say, a fix was shipped), rolling back now would undo that newer
    # release instead (BUG-020) — stop and say so; nothing is changed.
    meant = r.params.get("from")
    if meant:
        targets = site.list_targets(project.owner_uid, project.site_project_id)
        live = next((t.get("active_deployment_id") for t in targets if t.get("env") == "production"), None)
        if live != meant:
            raise RuntimeError(f"Production has changed since this rollback was proposed (release {str(live or 'none')[:12]} is live now, not "
                               f"{meant[:12]}) — nothing was rolled back. Re-check the incident before rolling back.")

    try:
        crew_tools.call("bolt", "rollback_release", project.owner_uid, target, project_id=project.id)
    except DeployError as e:
        raise RuntimeError(f"Deployer.io refused the rollback: {e.message}") from None
    deadline = time.monotonic() + float(os.getenv("MAINT_ROLLBACK_TIMEOUT_S") or 300)
    dep = None
    while time.monotonic() < deadline:
        dep = site.get_deployment(project.owner_uid, target)
        if dep["status"] in ("LIVE", "SUPERSEDED", "FAILED"):
            break
        time.sleep(1)
    if not dep or dep["status"] != "LIVE":
        raise RuntimeError(f"The rollback didn't go live ({(dep or {}).get('status', 'timed out')}); the live site wasn't changed.")
    _set(r.id, status="verifying", result={**(r.result or {}), "rolled_back_to": target, "live_at": dep.get("live_at")})
    _incident_status(r.incident_id, "verifying", f"Release {(dep.get('commit') or target)[:12]} is live again — verifying.")
    _verify(r.id)
