"""Running automations, and what they did.

GET    /api/v1/automations/catalog        steps that work here, people, stages     automations:read
GET    /api/v1/automations/recipes        ready-made ones                          automations:read
GET    /api/v1/automations/stats          runs per automation                      automations:read
GET    /api/v1/automations/{id}/runs      results, newest first                    automations:read
GET    /api/v1/automations/{id}/check     why it can't be activated, if it can't   automations:read
POST   /api/v1/automations/{id}/test      dry run: changes and sends nothing       automations:write
POST   /api/v1/automations/{id}/run       run it now (scheduled or MCP)            automations:write

The workflows themselves are in /api/v1/automation-store.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import case, delete, func, literal_column, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.automation import AutomationCard, AutomationRun
from apps.crm_api.models.pipeline_stage import PipelineStage
from apps.crm_api.routers.automation_store import _Caller, _caller, mine, owner_of
from apps.crm_api.services import automation, github_sync, mail, nova_build
from apps.crm_api.services import automation_steps as steps
from apps.crm_api.services.work import IST
from shared.auth_rbac import levels
from shared.auth_rbac.dependencies import get_current_principal
from shared.auth_rbac.rate_limit import shared_limiter
from shared.auth_rbac.service import Principal
from shared.db.models.user import User
from shared.db.session import get_session
from shared.integrations import gemini

router = APIRouter(prefix="/api/v1/automations", tags=["automations"])
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
Read = Annotated[_Caller, Depends(_caller("read"))]
Write = Annotated[_Caller, Depends(_caller("write"))]
Me = Annotated[Principal, Depends(get_current_principal)]


class RunIn(BaseModel):
    #: Values from an MCP client, usable in steps by name.
    data: dict[str, str] = Field(default_factory=dict, max_length=50)


def out(r: AutomationRun) -> dict[str, Any]:
    end = r.finished_at or (None if r.status in automation.OPEN else r.updated_at)
    return {
        "id": str(r.id),
        "automationId": r.automation_id,
        "mode": r.mode,
        "status": {"queued": "Running"}.get(r.status, r.status.title()),
        "startedAt": r.created_at.isoformat(),
        "finishedAt": end.isoformat() if end else None,
        "durationMs": sum(s.get("durationMs", 0) for s in r.steps),
        "triggerRecord": r.record_name or ("Run by hand" if r.mode == "live" else "Sample"),
        "resumesAt": r.resume_at.isoformat() if r.resume_at else None,
        "steps": r.steps,
        "error": r.error,
    }


async def _find(db: AsyncSession, c: _Caller, automation_id: str) -> dict[str, Any]:
    a = await automation.find(db, c.workspace_id, automation_id)
    # someone who sees only their own automations doesn't learn others exist
    if a is None or (c.own_only and owner_of(a) != str(c.user_id)):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Automation not found")
    return a


async def _own_ids(db: AsyncSession, c: _Caller) -> set[str] | None:
    """The automations this caller may see results of; None: all of them."""
    if not c.own_only:
        return None
    store = await automation.store_of(db, c.workspace_id)
    return {str(a.get("id")) for a in mine(store.document if store else {}, c.user_id)["automations"]}


async def _has_mailbox(db: AsyncSession, c: Principal) -> bool:
    return await mail.company_box(db, c.workspace_id) is not None


def _check(a: dict[str, Any], *, dry: bool, mailbox: bool) -> None:
    found = steps.problems(a.get("nodes") or [], a.get("edges") or [], mailbox)
    if dry:  # a test sends nothing, so email and Nova needn't be set up yet
        found = [p for p in found if "set up on this server" not in p["message"]]
    if found:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, found[0]["message"])


@router.get("/catalog")
async def catalog(db: Db, c: Read) -> dict[str, Any]:
    people = await db.execute(
        select(User.full_name, User.email)
        .where(User.workspace_id == c.workspace_id, User.is_active.is_(True))
        .order_by(User.full_name)
    )
    stages = await db.execute(
        select(PipelineStage.name)
        .where(PipelineStage.workspace_id == c.workspace_id, PipelineStage.is_lost.is_(False))
        .order_by(PipelineStage.order)
    )
    conn = await github_sync.connection_of(db, c.workspace_id)
    repos = [r["name"] for r in (github_sync.chosen_repo(conn, x["id"]) for x in conn.chosen) if r] if conn else []
    return {
        # GitHub: connected, and the repositories open for issues (the issue step picks one)
        "github": {"connected": conn is not None, "repos": repos},
        "triggers": list(steps.TRIGGERS),
        "logic": sorted(steps.LOGIC),
        "actions": list(steps.ACTIONS),
        "schedules": list(steps.SCHEDULES),
        "audiences": list(steps.AUDIENCES),
        "people": [name or email for name, email in people],
        "stages": list(stages.scalars()),
        "email_ready": steps.email_ready(),
        # The company's own address, when its mailbox is connected (the Inbox page).
        "mailbox": getattr(await mail.company_box(db, c.workspace_id), "address", None),
        "nova_ready": gemini.configured(),
        "refusal": await automation.refusal(db, c.workspace_id),
    }


def _recipe_needs(kinds: set[str]) -> list[dict[str, Any]]:
    """What a template needs to work here, and whether it is there (QA ORN-30)."""
    needs: list[dict[str, Any]] = []
    if "Send Email" in kinds:
        ok = steps.email_ready()
        needs.append({"what": "Email", "ready": ok,
                      "note": None if ok else "Email isn't set up on this server yet"})
    if kinds & {"AI / Nova Action", "Ask Your Data"}:
        ok = gemini.configured()
        needs.append({"what": "Nova", "ready": ok,
                      "note": None if ok else "Nova isn't set up on this server yet"})
    if kinds & {"Create GitHub Issue", "Pull Request Opened", "Pull Request Merged", "GitHub Issue Opened", "Commits Pushed"}:
        needs.append({"what": "GitHub", "ready": True,
                      "note": "An Admin connects GitHub and chooses repositories on the GitHub page"})
    if "Send Slack Notification" in kinds:
        # works with any Slack incoming-webhook URL, pasted into the step
        needs.append({"what": "Slack", "ready": True,
                      "note": "Paste a Slack incoming-webhook URL into the Slack step"})
    return needs


@router.get("/recipes")
async def recipes(_c: Read) -> list[dict[str, Any]]:
    """Ready-made automations, each with what it needs and whether that is here."""
    out = []
    for ident, name, description, _, rows in nova_build.RECIPES:
        d = nova_build.recipe(ident)
        needs = _recipe_needs({kind for kind, _, _ in rows})
        out.append({
            "id": ident, "name": name, "description": description, "nodes": d.nodes, "edges": d.edges,
            "needs": needs, "ready": all(n["ready"] for n in needs),
        })
    return out


# ── dashboard cards ───────────────────────────────────────────────────────
def _card(c: AutomationCard) -> dict[str, Any]:
    return {
        "id": str(c.id),
        "automationId": c.automation_id,
        "automationName": c.automation_name,
        "title": c.title,
        "body": c.body,
        "audience": next((k for k, v in steps.AUDIENCES.items() if v == c.audience), "Everyone"),
        "postedAt": c.created_at.isoformat(),
    }


@router.get("/cards")
async def cards(db: Db, p: Me) -> list[dict[str, Any]]:
    """The newest dashboard card of each automation that this person may see."""
    newest = (
        select(AutomationCard.id)
        .where(AutomationCard.workspace_id == p.workspace_id, AutomationCard.audience <= p.level)
        .distinct(AutomationCard.automation_id)
        .order_by(AutomationCard.automation_id, AutomationCard.created_at.desc())
    )
    rows = await db.execute(
        select(AutomationCard)
        .where(AutomationCard.id.in_(newest))
        .order_by(AutomationCard.created_at.desc())
        .limit(12)
    )
    return [_card(c) for c in rows.scalars()]


@router.get("/cards/{automation_id}")
async def card_history(automation_id: str, db: Db, p: Me) -> list[dict[str, Any]]:
    """Earlier cards of one automation, newest first."""
    rows = await db.execute(
        select(AutomationCard)
        .where(
            AutomationCard.workspace_id == p.workspace_id,
            AutomationCard.automation_id == automation_id,
            AutomationCard.audience <= p.level,
        )
        .order_by(AutomationCard.created_at.desc())
        .limit(steps.CARDS_KEPT)
    )
    return [_card(c) for c in rows.scalars()]


@router.delete("/cards/{automation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def clear_cards(automation_id: str, db: Db, p: Me) -> None:
    """Take an automation's cards off the dashboard. Admins and Owners."""
    if p.level < levels.ADMIN:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only an Admin can clear dashboard cards")
    await db.execute(
        delete(AutomationCard).where(
            AutomationCard.workspace_id == p.workspace_id,
            AutomationCard.automation_id == automation_id,
        )
    )
    await db.commit()


@router.get("/stats")
async def stats(db: Db, c: Read) -> dict[str, dict[str, Any]]:
    live = AutomationRun.mode == "live"
    rows = await db.execute(
        select(
            AutomationRun.automation_id,
            func.count().label("total"),
            func.count().filter(AutomationRun.status == "failed").label("failed"),
            func.count().filter(AutomationRun.status == "success").label("success"),
            func.max(AutomationRun.created_at).label("last"),
            func.coalesce(
                func.sum(
                    func.jsonb_array_length(
                        func.jsonb_path_query_array(
                            AutomationRun.steps,
                            literal_column(
                                """'$[*] ? (@.type == "Create Task" && @.status == "Success")'::jsonpath"""
                            ),
                        )
                    )
                ),
                0,
            ).label("tasks"),
            func.max(case((AutomationRun.status.in_(automation.OPEN), 1), else_=0)).label("open"),
        )
        .where(AutomationRun.workspace_id == c.workspace_id, live, AutomationRun.status != "cancelled",
               *([AutomationRun.automation_id.in_(ids)] if (ids := await _own_ids(db, c)) is not None else []))
        .group_by(AutomationRun.automation_id)
    )  # fmt: skip
    return {
        r.automation_id: {
            "total": r.total,
            "failed": r.failed,
            "success": r.success,
            "last": r.last.isoformat(),
            "tasks": int(r.tasks),
            "open": bool(r.open),
        }
        for r in rows
    }


@router.get("/{automation_id}/runs")
async def runs(
    automation_id: str, db: Db, c: Read, limit: Annotated[int, Query(ge=1, le=200)] = 50
) -> list[dict[str, Any]]:
    if c.own_only:
        await _find(db, c, automation_id)
    rows = await db.execute(
        select(AutomationRun)
        .where(
            AutomationRun.workspace_id == c.workspace_id,
            AutomationRun.automation_id == automation_id,
        )
        .order_by(AutomationRun.created_at.desc())
        .limit(limit)
    )
    return [out(r) for r in rows.scalars()]


@router.get("/{automation_id}/check")
async def check(automation_id: str, db: Db, c: Read) -> dict[str, Any]:
    a = await _find(db, c, automation_id)
    return {
        "problems": steps.problems(a.get("nodes") or [], a.get("edges") or [], await _has_mailbox(db, c)),
        "refusal": await automation.refusal(db, c.workspace_id),
    }


@router.post("/{automation_id}/test")
async def test(automation_id: str, db: Db, c: Write) -> dict[str, Any]:
    a = await _find(db, c, automation_id)
    _check(a, dry=True, mailbox=await _has_mailbox(db, c))
    if not await shared_limiter().hit(f"automation-test:{c.workspace_id}", limit=30):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many tests. Wait a minute")
    # A test answers "Ask Your Data" with the tester's own access.
    tried = {**a, "runAs": str(c.user_id)} if c.user_id else a
    return out(await automation.try_out(db, c.workspace_id, tried))


@router.post("/{automation_id}/run")
async def run_now(automation_id: str, payload: RunIn, db: Db, c: Write) -> dict[str, Any]:
    a = await _find(db, c, automation_id)
    trigger = automation.trigger_of(a)
    if a.get("status") != "Active":
        raise HTTPException(status.HTTP_409_CONFLICT, "Activate the automation first")
    if not trigger or steps.TRIGGERS.get(trigger["type"]):
        raise HTTPException(
            status.HTTP_409_CONFLICT, "This automation runs by itself when a record changes"
        )
    _check(a, dry=False, mailbox=await _has_mailbox(db, c))
    kinds = {n.get("type") for n in a.get("nodes") or [] if isinstance(n, dict)}
    if not c.may_change and (blocked := sorted(kinds & steps.CHANGES)):
        raise HTTPException(status.HTTP_403_FORBIDDEN, f"{blocked[0]} changes things, and your access doesn't include such steps")
    if no := await automation.refusal(db, c.workspace_id):
        raise HTTPException(status.HTTP_402_PAYMENT_REQUIRED, no)
    run = automation.new_run(
        a,
        c.workspace_id,
        "live",
        record_name="Run by hand" if trigger["type"] == "Scheduled Trigger" else "MCP request",
        data={
            **{steps.key_of(k): v[:2000] for k, v in payload.data.items()},
            "today": datetime.now(IST).date().isoformat(),  # the company's day, as schedules count it
        },
    )
    run.status = "running"
    run.lease_until = datetime.now(UTC) + automation.LEASE
    db.add(run)
    from shared.audit.service import AuditService

    await AuditService(db, c.workspace_id).record(
        action="automation.run_by_hand", entity_type="automation", actor_id=c.user_id,
        after={"id": automation_id[:64], "name": str(a.get("name") or "")[:200]},
    )  # fmt: skip
    await db.commit()
    await automation.execute(db, run)
    return out(await db.get_one(AutomationRun, run.id, populate_existing=True))


class DecisionIn(BaseModel):
    approve: bool
    note: str = Field("", max_length=300)


async def _asked(db: AsyncSession, p: Principal, automation_id: str, run_id: uuid.UUID, lock: bool = False) -> tuple[AutomationRun, str]:
    """A run and its approval step, for the person it asks or an Admin or Owner.
    They need no access to automations: being asked is enough. To anyone else it
    doesn't exist."""
    run = await db.get(AutomationRun, run_id, with_for_update=lock)
    if run is None or run.workspace_id != p.workspace_id or run.automation_id != automation_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Run not found")
    node_id = next((s["nodeId"] for s in reversed(run.steps or []) if s.get("type") == "Wait for Approval"), "")
    key = automation.approval_key(node_id)
    if not node_id or (str(p.user_id) != run.data.get(f"{key}.who") and p.level < levels.ADMIN):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Run not found")
    return run, key


@router.get("/{automation_id}/runs/{run_id}/approval")
async def approval(automation_id: str, run_id: uuid.UUID, db: Db, p: Me) -> dict[str, Any]:
    """What is being asked, for the page the notification opens."""
    run, key = await _asked(db, p, automation_id, run_id)
    node = next((n for n in run.graph.get("nodes") or [] if automation.approval_key(n.get("id", "")) == key), {})
    said = str(run.data.get(key) or "")
    last = (run.steps or [{}])[-1]
    return {
        "automation": str(run.graph.get("name") or "Automation"), "title": str(node.get("title") or "Approval"),
        "question": steps.render(str((node.get("config") or {}).get("message") or ""), run.data)[:600],
        "about": run.record_name, "state": said if run.status == "waiting" or said != "pending" else "expired",
        "by": str(run.data.get(f"{key}.by") or ""), "note": str(run.data.get(f"{key}.note") or ""),
        "answerBy": run.resume_at.isoformat() if run.resume_at and said == "pending" else None,
        "ended": last.get("message") if run.status == "cancelled" else None,
    }  # fmt: skip


@router.post("/{automation_id}/runs/{run_id}/decision")
async def decide(automation_id: str, run_id: uuid.UUID, payload: DecisionIn, db: Db, c: Me) -> dict[str, Any]:
    """Yes or no to a run that is waiting at a Wait for Approval step. Only the
    person it asks, or an Admin or Owner, may answer; the run goes on by itself."""
    run, key = await _asked(db, c, automation_id, run_id, lock=True)
    if run.status != "waiting" or run.data.get(key) != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, "This run isn't waiting for an approval")
    me = await db.get_one(User, c.user_id)
    name = me.full_name or me.email
    run.data = {
        **run.data, key: "approved" if payload.approve else "rejected",
        f"{key}.by": name[:200], f"{key}.note": " ".join(payload.note.split()),
    }  # fmt: skip
    run.resume_at = datetime.now(UTC)
    from shared.audit.service import AuditService

    await AuditService(db, c.workspace_id).record(
        action="automation.approved" if payload.approve else "automation.rejected", entity_type="automation",
        actor_id=c.user_id, after={"id": automation_id[:64], "name": str(run.graph.get("name") or "")[:200]},
    )  # fmt: skip
    await db.commit()
    automation.work_soon()
    return out(await db.get_one(AutomationRun, run.id, populate_existing=True))


@router.post("/{automation_id}/runs/{run_id}/retry")
async def run_again(automation_id: str, run_id: uuid.UUID, db: Db, c: Write) -> dict[str, Any]:
    """A failed run, again, from the step that failed: the steps before it are not
    repeated, so nothing they sent goes out twice. It uses the automation as it is
    now, so a step that has since been put right runs the corrected way."""
    a = await _find(db, c, automation_id)
    old = await db.get(AutomationRun, run_id)
    if old is None or old.workspace_id != c.workspace_id or old.automation_id != automation_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Run not found")
    if old.mode != "live" or old.status != "failed":
        raise HTTPException(status.HTTP_409_CONFLICT, "Only a real run that failed can be run again")
    if a.get("status") != "Active":
        raise HTTPException(status.HTTP_409_CONFLICT, "Activate the automation first")
    _check(a, dry=False, mailbox=await _has_mailbox(db, c))
    kinds = {n.get("type") for n in a.get("nodes") or [] if isinstance(n, dict)}
    if not c.may_change and (blocked := sorted(kinds & steps.CHANGES)):
        raise HTTPException(status.HTTP_403_FORBIDDEN, f"{blocked[0]} changes things, and your access doesn't include such steps")
    if no := await automation.refusal(db, c.workspace_id):
        raise HTTPException(status.HTTP_402_PAYMENT_REQUIRED, no)
    failed = next((s for s in reversed(old.steps) if s.get("status") == "Failed"), None)
    ids = {n.get("id") for n in a.get("nodes") or [] if isinstance(n, dict)}
    if failed is None or failed.get("nodeId") not in ids:
        raise HTTPException(status.HTTP_409_CONFLICT, "The step that failed is no longer in this automation, so it can't pick up from there")
    run = automation.new_run(
        a, c.workspace_id, "live", record_type=old.record_type, record_id=old.record_id,
        record_name=(f"{old.record_name or 'Run'} (again)")[:300], data=dict(old.data),
    )  # fmt: skip
    run.next_node, run.status = failed["nodeId"], "running"
    run.lease_until = datetime.now(UTC) + automation.LEASE
    db.add(run)
    from shared.audit.service import AuditService

    await AuditService(db, c.workspace_id).record(
        action="automation.run_again", entity_type="automation", actor_id=c.user_id,
        after={"id": automation_id[:64], "name": str(a.get("name") or "")[:200], "from_step": str(failed.get("nodeTitle") or "")[:200]},
    )  # fmt: skip
    await db.commit()
    await automation.execute(db, run)
    return out(await db.get_one(AutomationRun, run.id, populate_existing=True))


__all__ = ["router"]
