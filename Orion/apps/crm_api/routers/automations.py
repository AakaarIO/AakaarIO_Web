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


def _check(a: dict[str, Any], *, dry: bool) -> None:
    found = steps.problems(a.get("nodes") or [], a.get("edges") or [])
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
        "problems": steps.problems(a.get("nodes") or [], a.get("edges") or []),
        "refusal": await automation.refusal(db, c.workspace_id),
    }


@router.post("/{automation_id}/test")
async def test(automation_id: str, db: Db, c: Write) -> dict[str, Any]:
    a = await _find(db, c, automation_id)
    _check(a, dry=True)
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
    _check(a, dry=False)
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
    await db.commit()
    await automation.execute(db, run)
    return out(await db.get_one(AutomationRun, run.id, populate_existing=True))


__all__ = ["router"]
