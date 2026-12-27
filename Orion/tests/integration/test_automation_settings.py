"""What an automation's own settings do when it runs: who is told when it
fails, switches itself off or recovers; how long a step may take; how many runs
go at once; how long history is kept; and whose clock a schedule follows.
"""

from __future__ import annotations

# ruff: noqa: F811 — fixtures imported from other test modules
import asyncio
import uuid
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.automation import AutomationRun
from apps.crm_api.models.people_ops import Notification
from apps.crm_api.services import automation
from apps.crm_api.services import automation_secrets as secrets
from apps.crm_api.services import automation_steps as steps
from apps.crm_api.services import notify as nt
from shared.db.models.audit import AuditLog
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.db.session import get_sessionmaker
from tests.integration.test_access_levels import Company, co  # noqa: F401
from tests.integration.test_automations import (  # noqa: F401
    flow,
    lead,
    node,
    ready,
    runs,
    save,
    work,
)

pytestmark = [pytest.mark.integration, pytest.mark.live_db]


@pytest.fixture(autouse=True)
async def _forget_the_company(co: Company, session: AsyncSession, monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[None]:
    async def later() -> None:
        return None

    monkeypatch.setattr(nt, "deliver_soon", later)
    yield
    await session.rollback()
    await session.close()
    async with get_sessionmaker()() as db:
        await db.execute(delete(Workspace).where(Workspace.id == co.workspace_id))
        await db.commit()


async def _told(session: AsyncSession, c: Company, who: str) -> list[str]:
    session.expire_all()
    rows = await session.execute(
        select(Notification)
        .where(Notification.user_id == uuid.UUID(c.ids[who]), Notification.category == "automation")
        .order_by(Notification.created_at)
    )
    return [n.title for n in rows.scalars()]


def broken(**settings: object) -> dict:
    """Gives every new lead to someone who doesn't exist: it fails at that step."""
    return flow(
        node("t", "Lead Created", "trigger"),
        node("a", "Assign Lead", assignee="Nobody By This Name"),
        name="Hand out leads", failureThreshold=2, **settings,
    )  # fmt: skip


async def test_people_are_told_when_it_fails_switches_off_and_recovers(
    crm_client: AsyncClient, session: AsyncSession, ready: Company
) -> None:
    c, co_ = crm_client, ready
    a = broken()
    await save(c, co_, a)  # an Admin saved it: it runs as them

    await lead(c, co_)
    await work(session)
    # Whoever saved it, and every Admin and Owner, hear of the failure. Nobody else.
    for who in ("admin", "admin2", "owner"):
        assert await _told(session, co_, who) == ["Automation failed: Hand out leads"], who
    for who in ("manager", "lead", "emp", "manager2"):
        assert await _told(session, co_, who) == [], who
    note = (
        await session.execute(select(Notification).where(Notification.user_id == uuid.UUID(co_.ids["owner"])))
    ).scalars().first()  # fmt: skip
    assert ["Step", "Assign Lead"] in note.facts and ["Automation", "Hand out leads"] in note.facts
    assert any(k == "Why" and "Nobody" in v for k, v in note.facts)
    assert note.link.endswith(f"/automations/{a['id']}/runs")

    # A second failure in a row reaches the threshold: it is switched off, and they are told that too.
    await lead(c, co_)
    await work(session)
    assert (await _told(session, co_, "owner"))[-2:] == [
        "Automation failed: Hand out leads", "Automation switched off: Hand out leads",
    ]  # fmt: skip
    store = (await c.get("/api/v1/automation-store", headers=co_.h("admin"))).json()["document"]
    assert next(x for x in store["automations"] if x["id"] == a["id"])["status"] == "Error"

    # Put right and switched back on: the next run says it is working again.
    fixed = {**a, "status": "Active", "nodes": [a["nodes"][0], node("a", "Assign Lead", assignee="Emp")]}
    await save(c, co_, fixed)
    await lead(c, co_)
    await work(session)
    assert (await _told(session, co_, "admin"))[-1] == "Automation is working again: Hand out leads"
    before = len(await _told(session, co_, "owner"))
    await lead(c, co_)
    await work(session)
    assert len(await _told(session, co_, "owner")) == before  # a plain success is not news

    # Emails for these can be switched off by each person, like any other kind.
    prefs = (await c.get("/api/v1/notifications/preferences", headers=co_.h("owner"))).json()
    assert prefs["email"]["automation"] is True and prefs["labels"]["automation"] == "Automations"
    r = await c.put("/api/v1/notifications/preferences", headers=co_.h("owner"), json={"email": {"automation": False}})
    assert r.status_code == 200 and r.json()["email"]["automation"] is False


async def test_the_notice_settings_are_obeyed(
    crm_client: AsyncClient, session: AsyncSession, ready: Company
) -> None:
    c, co_ = crm_client, ready
    quiet = broken(notifyOnFailure=False, notifyOnPause=False)
    await save(c, co_, quiet)
    for _ in range(2):
        await lead(c, co_)
        await work(session)
    assert await _told(session, co_, "owner") == []  # failed twice and switched off, in silence

    chatty = flow(
        node("t", "Lead Created", "trigger"),
        node("d", "Post to Dashboard", cardTitle="New lead", message="{{lead.name}}"),
        name="Announce leads", notifyOnSuccess=True,
    )  # fmt: skip
    await save(c, co_, chatty)
    await lead(c, co_)
    await work(session)
    assert await _told(session, co_, "owner") == ["Automation ran: Announce leads"]


async def test_a_step_that_hangs_is_stopped_and_tried_again(
    crm_client: AsyncClient, session: AsyncSession, ready: Company, monkeypatch: pytest.MonkeyPatch
) -> None:
    c, co_ = crm_client, ready

    async def hangs(ctx: steps.Ctx, cfg: dict) -> steps.Done:
        await asyncio.sleep(30)
        return steps.Done("never")

    monkeypatch.setitem(steps.ACTIONS, "Post to Dashboard", steps.Action(hangs, ()))
    monkeypatch.setattr(automation, "_timeout", lambda run, kind: 0.2)
    a = flow(node("t", "Lead Created", "trigger"), node("d", "Post to Dashboard", cardTitle="x", message="y"), name="Slow one")
    await save(c, co_, a)
    await lead(c, co_)
    began = datetime.now(UTC)
    await work(session)
    assert (datetime.now(UTC) - began).total_seconds() < 15
    (run,) = await runs(c, co_, a)
    assert run["status"] == "Waiting" and "took longer than" in run["steps"][-1]["message"]
    assert "Trying again" in run["steps"][-1]["message"]

    # The setting is read within sensible limits, and Nova's steps get longer.
    def limit(ms: object, kind: str = "Create Task") -> float:
        return automation._timeout.__wrapped__(ms, kind) if hasattr(automation._timeout, "__wrapped__") else 0

    monkeypatch.undo()
    fake = AutomationRun(graph={"settings": {"timeoutMs": 30_000}})
    assert automation._timeout(fake, "Create Task") == 30.0
    assert automation._timeout(fake, "Ask Your Data") == 150.0
    assert automation._timeout(AutomationRun(graph={"settings": {"timeoutMs": 1}}), "Create Task") == 5.0
    assert automation._timeout(AutomationRun(graph={"settings": {"timeoutMs": 9_999_999}}), "Create Task") == 300.0
    assert automation._timeout(AutomationRun(graph={"settings": {}}), "Create Task") == 60.0


async def test_only_so_many_runs_of_one_automation_go_at_once(session: AsyncSession, ready: Company) -> None:
    ws, now = ready.workspace_id, datetime.now(UTC)
    graph = {"name": "Busy", "nodes": [], "edges": [], "settings": {"concurrencyLimit": 1}}
    async with get_sessionmaker()() as db:
        db.add_all([
            AutomationRun(workspace_id=ws, automation_id="busy", mode="live", status="queued", graph=graph, steps=[], created_at=now + timedelta(seconds=i))
            for i in range(3)
        ] + [AutomationRun(workspace_id=ws, automation_id="other", mode="live", status="queued", graph={**graph, "name": "Other"}, steps=[], created_at=now + timedelta(seconds=9))])  # fmt: skip
        await db.commit()
    mine = AutomationRun.workspace_id == ws

    async def claim() -> str | None:
        async with get_sessionmaker()() as db:
            for _ in range(50):  # other tests' leftovers may be ahead in the line: take ours
                run = await automation._claim(db)
                if run is None or run.workspace_id == ws:
                    return run.automation_id if run else None
                run.status = "cancelled"
                await db.commit()
        return None

    assert await claim() == "busy"  # the first of them starts
    assert await claim() == "other"  # the second "busy" waits its turn; another automation doesn't
    assert await claim() is None
    async with get_sessionmaker()() as db:
        left = (await db.execute(select(func.count()).select_from(AutomationRun).where(mine, AutomationRun.status == "queued"))).scalar_one()
        assert left == 2
        going = (await db.execute(select(AutomationRun).where(mine, AutomationRun.automation_id == "busy", AutomationRun.status == "running"))).scalar_one()
        going.status, going.finished_at, going.lease_until = "success", datetime.now(UTC), None
        await db.commit()
    assert await claim() == "busy"  # the first one finished: the next takes its place


async def test_old_run_history_is_cleared_but_only_finished_runs(
    crm_client: AsyncClient, session: AsyncSession, ready: Company
) -> None:
    c, co_ = crm_client, ready
    ws, now = co_.workspace_id, datetime.now(UTC)
    short = flow(node("t", "Lead Created", "trigger"), node("s", "Stop Workflow", "logic"), name="Short memory", auditRetentionDays=30)
    usual = flow(node("t", "Lead Created", "trigger"), node("s", "Stop Workflow", "logic"), name="Usual")
    await save(c, co_, short, usual)
    await session.commit()  # the test client shares this session: the saved automations go in with it

    def old(automation_id: str, days: int, status: str = "success") -> AutomationRun:
        at = now - timedelta(days=days)
        return AutomationRun(workspace_id=ws, automation_id=automation_id, mode="live", status=status, graph={}, steps=[],
                             created_at=at, finished_at=None if status in automation.OPEN else at)  # fmt: skip

    async with get_sessionmaker()() as db:
        db.add_all([
            old(short["id"], 31), old(short["id"], 29),  # kept 30 days
            old(usual["id"], 91), old(usual["id"], 89),  # kept 90 days
            old("deleted-automation", 91), old("deleted-automation", 10),  # its automation is gone: 90 days
            old(usual["id"], 400, "waiting"),  # still going: never cleared
        ])  # fmt: skip
        await db.commit()
        await automation.purge(db)
        kept = (await db.execute(select(AutomationRun).where(AutomationRun.workspace_id == ws))).scalars().all()
    ages = sorted((r.automation_id == short["id"], (now - r.created_at).days) for r in kept)
    assert sorted((now - r.created_at).days for r in kept) == [10, 29, 89, 400], ages


def test_a_schedule_follows_the_company_s_own_clock() -> None:
    # 14:00 UTC is 09:00 in New York and 19:30 in India.
    now = datetime(2027, 1, 12, 14, 0, 30, tzinfo=UTC)
    ny = steps.schedule_slot("Every day at 9:00 AM", now, ZoneInfo("America/New_York"))
    india = steps.schedule_slot("Every day at 9:00 AM", now)
    assert ny is not None and ny.astimezone(UTC) == datetime(2027, 1, 12, 14, 0, tzinfo=UTC)
    assert india is not None and india.astimezone(UTC) == datetime(2027, 1, 12, 3, 30, tzinfo=UTC)
    assert automation.slot_of("Every day at 9:00 AM", now, ZoneInfo("America/New_York")) == ny


HOOK = "https://hooks.slack.com/services/T000/B000/not-a-real-one"


async def _stored(session: AsyncSession, c: Company) -> dict:
    session.expire_all()
    store = await automation.store_of(session, c.workspace_id)
    assert store is not None
    return {n["id"]: n["config"] for n in store.document["automations"][0]["nodes"]}


async def test_a_webhook_address_and_headers_are_encrypted_and_never_sent_back(
    crm_client: AsyncClient, session: AsyncSession, ready: Company
) -> None:
    c, co_ = crm_client, ready
    a = flow(
        node("t", "Scheduled Trigger", "trigger", schedule="Every day at 9:00 AM"),
        node("s", "Send Slack Notification", url=HOOK, message="Morning"),
        node("h", "HTTP Request", method="POST", url="https://api.example.com/x", headers='{"Authorization": "Bearer abc123"}'),
        name="Tell Slack", status="Draft",
    )  # fmt: skip
    r = await c.put("/api/v1/automation-store", headers=co_.h("admin"), json={"document": {"automations": [a]}, "version": 0})
    assert r.status_code == 200, r.text
    assert HOOK not in r.text and "abc123" not in r.text  # not even in the answer to the save

    # At rest: ciphertext, which opens to what was typed.
    kept = await _stored(session, co_)
    assert secrets.sealed(kept["s"]["url"]) and secrets.sealed(kept["h"]["headers"])
    assert secrets.reveal(kept["s"]["url"]) == HOOK and "abc123" in secrets.reveal(kept["h"]["headers"])
    assert kept["h"]["url"] == "https://api.example.com/x"  # an address is not a secret

    # Read back: a placeholder, for everyone.
    got = (await c.get("/api/v1/automation-store", headers=co_.h("owner"))).json()
    shown = {n["id"]: n["config"] for n in got["document"]["automations"][0]["nodes"]}
    assert shown["s"]["url"] == secrets.MASK and shown["h"]["headers"] == secrets.MASK
    assert HOOK not in str(got) and "abc123" not in str(got) and secrets.PREFIX not in str(got)

    # Saved again with the placeholder: the secret stays exactly as it was.
    doc = got["document"]
    doc["automations"][0]["name"] = "Tell Slack every morning"
    r = await c.put("/api/v1/automation-store", headers=co_.h("admin"), json={"document": doc, "version": got["version"]})
    assert r.status_code == 200, r.text
    again = await _stored(session, co_)
    assert again["s"]["url"] == kept["s"]["url"] and again["h"]["headers"] == kept["h"]["headers"]

    # The placeholder on a step that never had a secret gets nothing: it can't be
    # used to borrow another step's.
    got = (await c.get("/api/v1/automation-store", headers=co_.h("admin"))).json()
    doc = got["document"]
    doc["automations"].append(flow(node("t", "Lead Created", "trigger"), node("s", "Send Slack Notification", url=secrets.MASK, message="x"), status="Draft"))  # fmt: skip
    doc["automations"][0]["nodes"][1]["config"]["url"] = kept["h"]["headers"]  # someone else's ciphertext, pasted in
    r = await c.put("/api/v1/automation-store", headers=co_.h("admin"), json={"document": doc, "version": got["version"]})
    assert r.status_code == 200, r.text
    session.expire_all()
    store = await automation.store_of(session, co_.workspace_id)
    first, second = store.document["automations"]
    assert second["nodes"][1]["config"]["url"] == ""
    assert first["nodes"][1]["config"]["url"] == kept["s"]["url"]  # still its own

    # A new address replaces the old one; clearing it removes it.
    got = (await c.get("/api/v1/automation-store", headers=co_.h("admin"))).json()
    doc = got["document"]
    doc["automations"][0]["nodes"][1]["config"]["url"] = HOOK + "2"
    doc["automations"][0]["nodes"][2]["config"]["headers"] = ""
    r = await c.put("/api/v1/automation-store", headers=co_.h("admin"), json={"document": doc, "version": got["version"]})
    assert r.status_code == 200, r.text
    last = await _stored(session, co_)
    assert secrets.reveal(last["s"]["url"]) == HOOK + "2" and last["h"]["headers"] == ""


async def test_who_changed_which_automation_is_kept_on_the_server(
    crm_client: AsyncClient, session: AsyncSession, ready: Company
) -> None:
    c, co_ = crm_client, ready
    a = flow(node("t", "Scheduled Trigger", "trigger", schedule="Every day at 9:00 AM"), node("s", "Stop Workflow", "logic"), name="Daily", status="Draft")  # fmt: skip
    await save(c, co_, a)
    await save(c, co_, {**a, "status": "Active"}, who="admin2")
    await save(c, co_, {**a, "status": "Active", "name": "Daily stop"})
    await save(c, co_, {**a, "status": "Active", "name": "Daily stop"})  # nothing changed: nothing logged
    r = await c.post(f"/api/v1/automations/{a['id']}/run", headers=co_.h("admin"), json={})
    assert r.status_code == 200, r.text
    await save(c, co_, {**a, "status": "Paused", "name": "Daily stop"}, who="owner")
    await save(c, co_, who="owner")  # all of them removed

    session.expire_all()
    rows = (
        await session.execute(
            select(AuditLog)
            .where(AuditLog.workspace_id == co_.workspace_id, AuditLog.entity_type == "automation")
            .order_by(AuditLog.created_at)
        )
    ).scalars().all()  # fmt: skip
    assert [(x.action, str(x.actor_id)) for x in rows] == [
        ("automation.created", co_.ids["admin"]),
        ("automation.activated", co_.ids["admin2"]),
        ("automation.edited", co_.ids["admin"]),
        ("automation.run_by_hand", co_.ids["admin"]),
        ("automation.paused", co_.ids["owner"]),
        ("automation.deleted", co_.ids["owner"]),
    ]
    assert rows[2].before["name"] == "Daily" and rows[2].after["name"] == "Daily stop"
    assert rows[0].after["steps"] == ["Scheduled Trigger", "Stop Workflow"]


async def test_an_email_can_go_to_someone_here_by_name(
    crm_client: AsyncClient, session: AsyncSession, ready: Company
) -> None:
    c, co_ = crm_client, ready
    when = node("t", "Scheduled Trigger", "trigger", schedule="Every day at 9:00 AM")
    a = flow(when, node("e", "Send Email", to="Emp", subject="Weekly reminder", message="Update your tasks"), status="Draft")
    b = flow(when, node("e", "Send Email", to="Nobody By This Name", subject="x", message="y"), status="Draft")
    await save(c, co_, a, b)
    email = (await session.execute(select(User.email).where(User.id == uuid.UUID(co_.ids["emp"])))).scalar_one()
    r = await c.post(f"/api/v1/automations/{a['id']}/test", headers=co_.h("admin"))
    assert r.status_code == 200, r.text
    assert r.json()["steps"][-1]["message"] == f"Would email {email}: “Weekly reminder”"
    r = await c.post(f"/api/v1/automations/{b['id']}/test", headers=co_.h("admin"))
    assert r.json()["status"] == "Failed" and "Nobody here is called" in str(r.json()["steps"][-1])


async def test_one_email_step_can_send_to_several_people(
    crm_client: AsyncClient, session: AsyncSession, ready: Company
) -> None:
    c, co_ = crm_client, ready
    when = node("t", "Scheduled Trigger", "trigger", schedule="Every day at 9:00 AM")
    a = flow(when, node("e", "Send Email", to="Emp, ravi@example.com; emp , RAVI@example.com", subject="Hello", message="Hi"), status="Draft")
    b = flow(when, node("e", "Send Email", to="ravi@example.com, Nobody By This Name", subject="x", message="y"), status="Draft")
    many = ", ".join(f"p{i}@example.com" for i in range(21))
    d = flow(when, node("e", "Send Email", to=many, subject="x", message="y"), status="Draft")
    await save(c, co_, a, b, d)
    email = (await session.execute(select(User.email).where(User.id == uuid.UUID(co_.ids["emp"])))).scalar_one()
    r = await c.post(f"/api/v1/automations/{a['id']}/test", headers=co_.h("admin"))
    assert r.json()["steps"][-1]["message"] == f"Would email 2 people: {email}, ravi@example.com"  # each once
    r = await c.post(f"/api/v1/automations/{b['id']}/test", headers=co_.h("admin"))
    assert r.json()["status"] == "Failed" and "Nobody here is called" in str(r.json()["steps"][-1])
    r = await c.post(f"/api/v1/automations/{d['id']}/test", headers=co_.h("admin"))
    assert r.json()["status"] == "Failed" and "20 people at most" in str(r.json()["steps"][-1])


async def test_a_step_can_be_set_not_to_stop_the_run_and_a_failed_run_can_be_run_again(
    crm_client: AsyncClient, session: AsyncSession, ready: Company
) -> None:
    c, co_ = crm_client, ready
    wrong = node("a", "Assign Lead", assignee="Nobody By This Name")
    task = node("k", "Create Task", taskTitle="Call {{lead.name}}", dueInDays=1)
    goes_on = flow(node("t", "Lead Created", "trigger"), {**wrong, "config": {**wrong["config"], "onFail": "continue"}}, task, name="Goes on")
    stops = flow(node("t", "Lead Created", "trigger"), wrong, task, name="Stops", failureThreshold=5)
    await save(c, co_, goes_on, stops)
    await lead(c, co_)
    await work(session)

    by_name = {}
    for a in (goes_on, stops):
        (run,) = (await c.get(f"/api/v1/automations/{a['id']}/runs", headers=co_.h("admin"))).json()
        by_name[a["name"]] = run
    on, off = by_name["Goes on"], by_name["Stops"]
    assert on["status"] == "Success" and [s["status"] for s in on["steps"]] == ["Success", "Failed", "Success"]
    assert "carried on" in on["steps"][1]["message"]
    assert off["status"] == "Failed" and [s["status"] for s in off["steps"]] == ["Success", "Failed"]

    # Run again: only a real run that failed, by someone who may, and from the failed step.
    again = f"/api/v1/automations/{stops['id']}/runs/{off['id']}/retry"
    assert (await c.post(again, headers=co_.h("manager"))).status_code == 403
    r = await c.post(f"/api/v1/automations/{goes_on['id']}/runs/{on['id']}/retry", headers=co_.h("admin"))
    assert r.status_code == 409, r.text
    assert (await c.post(f"/api/v1/automations/{goes_on['id']}/runs/{off['id']}/retry", headers=co_.h("admin"))).status_code == 404
    r = await c.post(again, headers=co_.h("admin"))  # nothing was put right: it fails the same way
    assert r.status_code == 200 and r.json()["status"] == "Failed", r.text

    fixed = {**stops, "nodes": [stops["nodes"][0], node("a", "Assign Lead", assignee="Emp"), task]}
    await save(c, co_, goes_on, fixed)
    r = await c.post(again, headers=co_.h("admin"))
    assert r.status_code == 200, r.text
    got = r.json()
    assert got["status"] == "Success" and got["triggerRecord"].endswith("(again)")
    assert [s["nodeId"] for s in got["steps"]] == ["a", "k"]  # the trigger step is not repeated
    session.expire_all()
    acts = (await session.execute(
        select(AuditLog.action).where(AuditLog.workspace_id == co_.workspace_id, AuditLog.action == "automation.run_again")
    )).scalars().all()  # fmt: skip
    assert len(acts) == 2


async def test_a_run_waits_for_a_person_s_yes_and_stops_on_a_no_or_no_answer(
    crm_client: AsyncClient, session: AsyncSession, ready: Company
) -> None:
    c, co_ = crm_client, ready
    a = flow(
        node("t", "Lead Created", "trigger"),
        node("w", "Wait for Approval", "logic", assignee="Lead", message="Call {{lead.name}}?", approvalHours=24),
        node("k", "Create Task", taskTitle="Call {{lead.name}}", dueInDays=1), name="Ask first",
    )  # fmt: skip
    await save(c, co_, a)
    base = f"/api/v1/automations/{a['id']}"

    async def tasks() -> int:
        from apps.crm_api.models.task import Task

        return (await session.execute(select(func.count()).select_from(Task).where(Task.workspace_id == co_.workspace_id))).scalar_one()

    # Three leads: one will be approved, one rejected, one never answered.
    for _ in range(3):
        await lead(c, co_)
    await work(session)
    waiting = (await c.get(f"{base}/runs", headers=co_.h("admin"))).json()
    assert [r["status"] for r in waiting] == ["Waiting"] * 3 and await tasks() == 0
    assert waiting[0]["steps"][-1]["approval"] is True and "Waiting for" in waiting[0]["steps"][-1]["message"]
    asked = (await session.execute(
        select(Notification).where(Notification.workspace_id == co_.workspace_id, Notification.event == "automation.approval")
    )).scalars().all()  # fmt: skip
    assert {str(n.user_id) for n in asked} == {co_.ids["lead"]} and len(asked) == 3  # only the person named
    assert asked[0].body == "Call Ravi Kumar?" and asked[0].title == "Your approval is needed: Wait for Approval"

    yes, no, silent = (r["id"] for r in waiting)
    # Someone else at their level can't answer; the person asked can, and so can an Admin.
    assert asked[0].link == f"/approvals/{a['id']}/{asked[0].entity_id}"
    assert (await c.post(f"{base}/runs/{yes}/decision", headers=co_.h("manager"), json={"approve": True})).status_code == 404
    assert (await c.get(f"{base}/runs/{yes}/approval", headers=co_.h("emp"))).status_code == 404
    seen = (await c.get(f"{base}/runs/{yes}/approval", headers=co_.h("lead"))).json()  # no access to automations needed
    assert seen["question"] == "Call Ravi Kumar?" and seen["state"] == "pending" and seen["automation"] == "Ask first"
    r = await c.post(f"{base}/runs/{yes}/decision", headers=co_.h("lead"), json={"approve": True, "note": "Go ahead"})
    assert r.status_code == 200, r.text
    r = await c.post(f"{base}/runs/{no}/decision", headers=co_.h("admin"), json={"approve": False})
    assert r.status_code == 200, r.text
    assert (await c.post(f"{base}/runs/{no}/decision", headers=co_.h("admin"), json={"approve": True})).status_code == 409
    await work(session)
    got = {r["id"]: r for r in (await c.get(f"{base}/runs", headers=co_.h("admin"))).json()}
    assert got[yes]["status"] == "Success" and "Approved by" in got[yes]["steps"][-2]["message"] and "Go ahead" in got[yes]["steps"][-2]["message"]
    assert got[no]["status"] == "Cancelled" and "Rejected by" in got[no]["steps"][-1]["message"]
    assert got[silent]["status"] == "Waiting" and await tasks() == 1  # only the approved one went on
    seen = (await c.get(f"{base}/runs/{no}/approval", headers=co_.h("lead"))).json()
    assert seen["state"] == "rejected" and seen["by"]

    # No answer in time: cancelled, never carried out.
    await session.execute(update(AutomationRun).where(AutomationRun.id == uuid.UUID(silent)).values(resume_at=datetime.now(UTC) - timedelta(minutes=1)))
    await work(session)
    last = next(r for r in (await c.get(f"{base}/runs", headers=co_.h("admin"))).json() if r["id"] == silent)
    assert last["status"] == "Cancelled" and "within 24 hours" in last["steps"][-1]["message"] and await tasks() == 1

    # A test run never waits.
    r = await c.post(f"{base}/test", headers=co_.h("admin"))
    assert "Would wait for" in r.json()["steps"][1]["message"] and r.json()["status"] == "Success"
