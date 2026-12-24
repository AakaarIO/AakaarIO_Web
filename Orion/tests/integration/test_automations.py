"""Automations that really run, against PostgreSQL: a change starts them, steps do
what they say, waits resume, and nothing runs twice, for ever, or across tenants."""

from __future__ import annotations

# ruff: noqa: F811 — fixtures imported from other test modules
import json
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.automation import AutomationEvent, AutomationRun
from apps.crm_api.models.lead import Lead, LeadStatus
from apps.crm_api.models.pipeline_stage import PipelineStage
from apps.crm_api.models.task import Task
from apps.crm_api.services import automation
from apps.crm_api.services import automation_steps as steps
from apps.crm_api.services.work import IST, today
from shared.config.settings import get_settings
from shared.db.models.workspace import Workspace
from tests.integration.test_access_levels import Company, co  # noqa: F401

pytestmark = [pytest.mark.integration, pytest.mark.live_db]
STORE, A = "/api/v1/automation-store", "/api/v1/automations"


def node(ident: str, kind: str, category: str = "action", **config: Any) -> dict[str, Any]:
    return {"id": ident, "type": kind, "title": kind, "category": category, "x": 0, "y": 0, "configured": True, "config": config}  # fmt: skip


def flow(*nodes: dict[str, Any], edges: list[tuple[str, ...]] | None = None, **kw: Any) -> dict[str, Any]:
    pairs = edges or [(a["id"], b["id"]) for a, b in zip(nodes, nodes[1:], strict=False)]
    return {
        "id": kw.pop("id", uuid.uuid4().hex), "name": kw.pop("name", "Flow"), "status": kw.pop("status", "Active"),
        "nodes": list(nodes), "updatedAt": "2026-01-01T00:00:00Z", "settings": kw,
        "edges": [{"id": f"{e[0]}-{e[1]}", "source": e[0], "target": e[1], "label": e[2] if len(e) > 2 else None} for e in edges or pairs],
    }  # fmt: skip


NEW_LEAD = node("t", "Lead Created", "trigger")


async def save(c: AsyncClient, co: Company, *flows: dict[str, Any], who: str = "admin", ok: int = 200) -> Any:
    version = (await c.get(STORE, headers=co.h(who))).json()["version"]
    r = await c.put(STORE, headers=co.h(who), json={"document": {"automations": list(flows)}, "version": version})
    assert r.status_code == ok, r.text
    return r.json()


async def lead(c: AsyncClient, co: Company, **kw: Any) -> str:
    body = {"first_name": "Ravi", "last_name": "Kumar", "email": "ravi@example.com", "source": "Website", "score": 80, **kw}
    # several sample leads share one address on purpose ("add anyway")
    r = await c.post("/api/v1/leads?allow_duplicate=true", headers=co.h("admin"), json=body)
    assert r.status_code == 201, r.text
    return str(r.json()["id"])


async def runs(c: AsyncClient, co: Company, a: dict[str, Any]) -> list[dict[str, Any]]:
    return (await c.get(f"{A}/{a['id']}/runs", headers=co.h("manager"))).json()


async def work(session: AsyncSession) -> int:
    await session.commit()  # the test client shares this session and leaves it open
    done = await automation.work()
    session.expire_all()
    return done


@pytest.fixture
async def ready(session: AsyncSession, co: Company) -> Company:
    """The company, saved, so the engine's own sessions see it."""
    await session.commit()
    return co


async def test_a_new_lead_starts_it_and_the_steps_really_happen(
    crm_client: AsyncClient, session: AsyncSession, ready: Company
) -> None:
    a = flow(
        NEW_LEAD,
        node("c", "Condition", "logic", conditions=[{"field": "Lead Score", "operator": "greater_than", "value": "70"}]),
        node("g", "Assign Lead", assignee="Emp"),
        node("k", "Create Task", taskTitle="Call {{lead.first_name}}", assignee="Record owner", dueInDays=2, priority="High"),
        node("n", "Stop Workflow", "logic"),
        edges=[("t", "c"), ("c", "g", "TRUE"), ("g", "k"), ("c", "n", "FALSE")],
    )  # fmt: skip
    await save(crm_client, ready, a)
    hot, cold = await lead(crm_client, ready), await lead(crm_client, ready, first_name="Low", score=10)
    assert await work(session) == 2

    low, high = await runs(crm_client, ready, a)
    assert [s["message"] for s in high["steps"]] == [
        "Started: Ravi Kumar", "Yes: Lead Score is 80", "Gave the lead to Emp",
        f"Created “Call Ravi” for Emp, due {today() + timedelta(days=2):%d %b}",
    ]  # fmt: skip
    assert (high["status"], high["steps"][3]["href"]) == ("Success", "/tasks")
    assert low["steps"][1]["branch"] == "FALSE" and low["steps"][2]["message"] == "Stopped here"
    (task,) = (await session.execute(select(Task).where(Task.workspace_id == ready.workspace_id))).scalars()
    assert (task.title, str(task.assigned_to), task.priority, str(task.lead_id)) == ("Call Ravi", ready.ids["emp"], "high", hot)
    owners = dict((await session.execute(select(Lead.id, Lead.owner_id).where(Lead.workspace_id == ready.workspace_id))).all())
    assert str(owners[uuid.UUID(hot)]) == ready.ids["emp"] and owners[uuid.UUID(cold)] is None
    got = (await crm_client.get(f"{A}/stats", headers=ready.h("manager"))).json()[a["id"]]
    assert (got["total"], got["success"], got["tasks"]) == (2, 2, 1)


async def test_a_test_run_changes_nothing(
    crm_client: AsyncClient, session: AsyncSession, ready: Company
) -> None:
    await lead(crm_client, ready)
    a = flow(
        NEW_LEAD, node("u", "Update Lead", status="Contacted"), node("k", "Create Task", taskTitle="Call {{lead.name}}"),
        node("w", "Wait / Delay", "logic", delayValue=2, delayUnit="days"),
        node("e", "Send Email", to="{{lead.email}}", subject="Hi {{lead.first_name}}", message="Hello"), status="Draft",
    )  # fmt: skip
    await save(crm_client, ready, a)
    r = await crm_client.post(f"{A}/{a['id']}/test", headers=ready.h("admin"))
    assert r.status_code == 200, r.text
    said = [s["message"] for s in r.json()["steps"]]
    assert said[1:] == [
        "Would change the lead’s status to Contacted", "Would create “Call Ravi Kumar”, not given to anyone",
        "Would wait 2 days", "Would email ravi@example.com: “Hi Ravi”",
    ]  # fmt: skip
    assert r.json()["steps"][-1]["output"] == "Hello"
    n = await session.execute(select(func.count()).select_from(Task).where(Task.workspace_id == ready.workspace_id))
    assert n.scalar_one() == 0
    status = await session.execute(select(Lead.status).where(Lead.workspace_id == ready.workspace_id))
    assert status.scalar_one() == LeadStatus.NEW
    assert (await crm_client.post(f"{A}/{a['id']}/test", headers=ready.h("manager"))).status_code == 403


async def test_a_wait_resumes_later_with_fresh_details(
    crm_client: AsyncClient, session: AsyncSession, ready: Company
) -> None:
    a = flow(
        NEW_LEAD, node("w", "Wait / Delay", "logic", delayValue=3, delayUnit="days"),
        node("f", "Filter", "logic", conditions=[{"field": "Lead Status", "operator": "equals", "value": "new"}]),
        node("k", "Create Task", taskTitle="Chase {{lead.first_name}}"),
    )  # fmt: skip
    await save(crm_client, ready, a)
    first, second = await lead(crm_client, ready), await lead(crm_client, ready, first_name="Asha")
    await work(session)
    assert {r["status"] for r in await runs(crm_client, ready, a)} == {"Waiting"}
    assert await work(session) == 0  # not yet
    r = await crm_client.patch(f"/api/v1/leads/{first}", headers=ready.h("admin"), json={"status": "CONTACTED"})
    assert r.status_code == 200
    past = datetime.now(UTC) - timedelta(minutes=1)
    await session.execute(update(AutomationRun).where(AutomationRun.automation_id == a["id"]).values(resume_at=past))
    await session.commit()
    assert await work(session) == 2
    titles = (await session.execute(select(Task.title).where(Task.workspace_id == ready.workspace_id))).scalars().all()
    assert titles == ["Chase Asha"], (first, second)


async def test_one_automation_can_start_another_but_never_loops(
    crm_client: AsyncClient, session: AsyncSession, ready: Company
) -> None:
    updated = node("t", "Lead Updated", "trigger")
    ping = flow(updated, node("u", "Update Lead", status="Contacted"), name="Ping")
    pong = flow(updated, node("u", "Update Lead", status="Qualified"), name="Pong")
    await save(crm_client, ready, ping, pong)
    ident = await lead(crm_client, ready)
    await crm_client.patch(f"/api/v1/leads/{ident}", headers=ready.h("admin"), json={"score": 5})
    assert 2 <= await work(session) <= 8
    assert await work(session) == 0
    left = await session.execute(select(func.count()).select_from(AutomationEvent).where(AutomationEvent.workspace_id == ready.workspace_id))
    assert left.scalar_one() == 0


async def test_deals_and_stage_moves(
    crm_client: AsyncClient, session: AsyncSession, ready: Company
) -> None:
    ws = ready.workspace_id
    first, won = PipelineStage(workspace_id=ws, name="Talking", order=1), PipelineStage(workspace_id=ws, name="Won", order=9, is_won=True)
    session.add_all([first, won])
    await session.commit()
    move = flow(node("t", "Deal Created", "trigger"), node("s", "Change Deal Stage", stage="won"))
    cheer = flow(node("t", "Deal Won", "trigger"), node("k", "Create Task", taskTitle="Onboard {{deal.name}} ({{deal.amount}})"))
    await save(crm_client, ready, move, cheer)
    body = {"name": "Big", "amount": "500", "stage_id": str(first.id)}
    assert (await crm_client.post("/api/v1/deals", headers=ready.h("admin"), json=body)).status_code == 201
    assert await work(session) == 2
    titles = (await session.execute(select(Task.title).where(Task.workspace_id == ws))).scalars().all()
    assert titles == ["Onboard Big (500.0)"]


@pytest.mark.parametrize(
    ("nodes", "why"),
    [
        ([NEW_LEAD], "Add a step after the trigger"),
        ([node("k", "Create Task", taskTitle="x")], "Add one trigger"),
        ([NEW_LEAD, node("k", "Create Task")], "isn't filled in"),
        ([NEW_LEAD, node("w", "Send WhatsApp")], "isn't available yet"),
        ([NEW_LEAD, node("s", "Change Deal Stage", stage="Won")], "works on a deal"),
        ([NEW_LEAD, node("e", "Send Email", to="a@b.co", subject="x", message="y")], "Email isn't set up"),
        ([node("t", "Scheduled Trigger", "trigger"), node("k", "Create Task", taskTitle="x")], "Choose when"),
    ],
)  # fmt: skip
async def test_what_cannot_run_cannot_be_activated(
    crm_client: AsyncClient, ready: Company, nodes: list[dict[str, Any]], why: str
) -> None:
    a = flow(*nodes)
    got = await save(crm_client, ready, a, ok=422)
    assert why in got["detail"]
    await save(crm_client, ready, {**a, "status": "Draft"})  # a draft may be unfinished
    found = (await crm_client.get(f"{A}/{a['id']}/check", headers=ready.h("manager"))).json()
    assert any(why in p["message"] for p in found["problems"])


async def test_the_plan_and_the_month_s_runs(
    crm_client: AsyncClient, session: AsyncSession, ready: Company
) -> None:
    ws = await session.get(Workspace, ready.workspace_id)
    assert ws is not None
    ws.plan, ws.entitlements = "orion_pro", {"plan": "orion_pro", "automation": True, "automation_runs": 1}
    await session.commit()
    a = flow(NEW_LEAD, node("k", "Create Task", taskTitle="Call"))
    await save(crm_client, ready, a)
    for _ in range(2):
        await lead(crm_client, ready)
    await work(session)
    over, fine = await runs(crm_client, ready, a)
    assert (fine["status"], over["status"]) == ("Success", "Cancelled") and "used up" in over["error"]
    ws.entitlements = {"plan": "orion_basic", "automation": False}
    await session.commit()
    await lead(crm_client, ready)
    await work(session)
    assert "ORION Pro" in (await runs(crm_client, ready, a))[0]["error"]


async def test_sending_outside_retries_then_stops_and_repeated_failure_pauses_it(
    crm_client: AsyncClient, session: AsyncSession, ready: Company, monkeypatch: pytest.MonkeyPatch
) -> None:
    calls: list[tuple[str, str, bytes | None]] = []

    async def post(method: str, url: str, headers: dict[str, str], body: bytes | None) -> tuple[int, str]:
        calls.append((method, url, body))
        return 503, "down"

    monkeypatch.setattr(steps, "_post", post)
    a = flow(
        NEW_LEAD, node("h", "HTTP Request", url="https://example.com/hook", body='{"who": "{{lead.first_name}}"}'),
        maxRetries=1, retryPolicy="immediate", failureThreshold=2,
    )  # fmt: skip
    await save(crm_client, ready, a)
    for name in ('Q"uote', "Two"):
        await lead(crm_client, ready, first_name=name)
        await work(session)
    assert json.loads(calls[0][2] or b"") == {"who": 'Q"uote'}  # can't break out of the JSON
    assert len(calls) == 4  # each tried twice
    assert [r["status"] for r in await runs(crm_client, ready, a)] == ["Failed", "Failed"]
    doc = (await crm_client.get(STORE, headers=ready.h("admin"))).json()["document"]
    assert doc["automations"][0]["status"] == "Error"
    await lead(crm_client, ready)
    assert await work(session) == 0


async def test_a_restart_midway_never_sends_twice(
    crm_client: AsyncClient, session: AsyncSession, ready: Company
) -> None:
    a = flow(NEW_LEAD, node("h", "HTTP Request", url="https://example.com/hook"))
    await save(crm_client, ready, a)
    run = automation.new_run(a, ready.workspace_id, "live")
    run.status, run.lease_until, run.next_node = "running", datetime.now(UTC) - timedelta(minutes=1), "h"
    run.steps = [{"nodeId": "h", "nodeTitle": "HTTP Request", "type": "HTTP Request", "status": "Running"}]
    session.add(run)
    await session.commit()
    await work(session)
    (got,) = await runs(crm_client, ready, a)
    assert got["status"] == "Failed" and "wasn't repeated" in got["error"]


async def test_email_goes_out_once_set_up(
    crm_client: AsyncClient, session: AsyncSession, ready: Company, monkeypatch: pytest.MonkeyPatch
) -> None:
    sent: list[tuple[str, str, str]] = []
    monkeypatch.setattr(get_settings(), "smtp_host", "mail.example.com")
    monkeypatch.setattr(get_settings(), "smtp_from", "crm@example.com")
    monkeypatch.setattr(steps, "_smtp", lambda *a: sent.append(a))
    a = flow(NEW_LEAD, node("e", "Send Email", to="{{lead.email}}", subject="Hi\n{{lead.first_name}}", message="Hello"))
    await save(crm_client, ready, a)
    await lead(crm_client, ready)
    await work(session)
    assert sent == [("ravi@example.com", "Hi Ravi", "Hello")]


async def test_private_addresses_are_refused(
    crm_client: AsyncClient, session: AsyncSession, ready: Company
) -> None:
    a = flow(NEW_LEAD, node("h", "HTTP Request", url="https://127.0.0.1/admin"), maxRetries=0)
    await save(crm_client, ready, a)
    await lead(crm_client, ready)
    await work(session)
    assert "isn't a public one" in (await runs(crm_client, ready, a))[0]["error"]


def test_schedule_slots() -> None:
    now = datetime(2026, 12, 16, 10, 25, tzinfo=IST)  # a Wednesday
    at = {s: automation.slot_of(s, now) for s in steps.SCHEDULES}
    assert [at[s].strftime("%d %H:%M") for s in steps.SCHEDULES if at[s]] == [
        "16 10:00", "16 08:00", "16 09:00", "16 09:00", "14 09:00", "11 17:00", "01 09:00",
    ]  # fmt: skip
    early = automation.slot_of("Every day at 9:00 AM", datetime(2026, 12, 16, 8, 0, tzinfo=IST))
    assert early is not None and early.day == 15


async def test_a_schedule_runs_once_per_slot_and_by_hand(
    crm_client: AsyncClient, session: AsyncSession, ready: Company
) -> None:
    a = flow(node("t", "Scheduled Trigger", "trigger", schedule="Every hour"), node("k", "Create Task", taskTitle="Standup"))
    await save(crm_client, ready, a)
    await session.commit()
    soon = datetime.now(UTC).replace(minute=30)
    assert await automation.start_scheduled(session, soon) == 1
    assert await automation.start_scheduled(session, soon) == 0
    r = await crm_client.post(f"{A}/{a['id']}/run", headers=ready.h("admin"), json={})
    assert r.status_code == 200 and r.json()["status"] == "Success", r.text
    by_record = flow(NEW_LEAD, node("k", "Create Task", taskTitle="x"))
    await save(crm_client, ready, by_record)
    r = await crm_client.post(f"{A}/{by_record['id']}/run", headers=ready.h("admin"), json={})
    assert r.status_code == 409


async def test_another_company_sees_and_starts_nothing(
    crm_client: AsyncClient, session: AsyncSession, ready: Company, other_workspace: Workspace
) -> None:
    await session.commit()
    other = other_workspace.id
    a = flow(NEW_LEAD, node("k", "Create Task", taskTitle="x"))
    await save(crm_client, ready, a)
    session.add(Lead(workspace_id=other, first_name="Else", last_name="Where"))
    await session.commit()
    await work(session)
    n = await session.execute(select(func.count()).select_from(AutomationRun).where(AutomationRun.workspace_id == other))
    assert n.scalar_one() == 0 and await runs(crm_client, ready, a) == []
    assert (await crm_client.get(f"{A}/{a['id']}/runs", headers=ready.h("emp"))).status_code == 403
