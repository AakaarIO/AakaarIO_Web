"""Automations that read the company's data and report on the dashboard: "Ask Your
Data" answers with the access of the Admin who saved the workflow (never one the
browser names), "Post to Dashboard" shows the answer only to the people it is
meant for, and schedules run at any time or day."""

from __future__ import annotations

# ruff: noqa: F811 — fixtures imported from other test modules
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.automation import AutomationCard
from apps.crm_api.models.people_ops import AttendanceRecord, LeaveRequest
from apps.crm_api.services import automation, nova, nova_tools
from apps.crm_api.services import automation_steps as steps
from apps.crm_api.services.work import IST, today
from shared.auth_rbac.service import AuthService, Principal
from shared.integrations import gemini
from tests.integration.test_access_levels import Company, co  # noqa: F401
from tests.integration.test_automations import STORE, A, flow, node, ready, save  # noqa: F401

pytestmark = [pytest.mark.integration, pytest.mark.live_db]
QUESTION = "What is overdue, and who is on leave today?"


@pytest.fixture
def asked(monkeypatch: pytest.MonkeyPatch) -> list[Principal]:
    """Nova answers from a script: no model is called. Records whose access it used."""
    seen: list[Principal] = []

    async def report(p: Principal, question: str) -> str:
        seen.append(p)
        assert question == QUESTION
        return "**3 tasks are overdue.** Emp is on leave today."

    monkeypatch.setattr(gemini, "configured", lambda: True)
    monkeypatch.setattr(nova, "report", report)
    return seen


def briefing(**kw: Any) -> dict[str, Any]:
    return flow(
        node("t", "Scheduled Trigger", "trigger", schedule="Every weekday at 9:00 AM"),
        node("q", "Ask Your Data", question=QUESTION),
        node("d", "Post to Dashboard", cardTitle="Briefing for {{today}}", message="{{data.answer}}",
             audience=kw.pop("audience", "Managers and above")),
        **kw,
    )  # fmt: skip


def test_schedules_at_any_time_or_day() -> None:
    now = datetime(2026, 12, 23, 10, 7, tzinfo=IST)  # a Wednesday
    due = {
        "Every 15 minutes": "23 10:00", "Every 30 minutes": "23 10:00", "Every 3 hours": "23 09:00",
        "Every day at 18:30": "22 18:30", "Every day at 6:45 am": "23 06:45",
        "Every weekday at 9:00 AM": "23 09:00", "Every Mon, Thu at 6:30 PM": "21 18:30",
        "Every saturday and sunday at 10:00": "20 10:00", "Every month on day 15 at 09:00": "15 09:00",
    }  # fmt: skip
    assert {s: f"{steps.schedule_slot(s, now):%d %H:%M}" for s in due} == due
    for nonsense in (
        "Every Funday at 9:00",
        "Every 13 hours",
        "Every day at 25:00",
        "Every month on day 31 at 9:00",
        "Sometimes",
    ):
        assert steps.schedule_slot(nonsense, now) is None, nonsense
    weekend = datetime(2026, 12, 27, 12, 0, tzinfo=IST)  # Sunday: the weekday run was Friday
    assert f"{steps.schedule_slot('Every weekday at 9:00 AM', weekend):%a %d}" == "Fri 25"
    bad = steps.problems([node("t", "Scheduled Trigger", "trigger", schedule="Every Funday at 9:00"),
                          node("k", "Create Task", taskTitle="x")], [{"source": "t", "target": "k"}])  # fmt: skip
    assert bad[0]["message"] == "Choose when it runs"


async def test_it_answers_from_the_data_and_posts_to_the_dashboard(
    crm_client: AsyncClient, session: AsyncSession, ready: Company, asked: list[Principal]
) -> None:
    a = briefing()
    a["runAs"] = ready.ids["emp"]  # the browser can't choose whose access it uses
    saved = await save(crm_client, ready, a)
    assert saved["document"]["automations"][0]["runAs"] == ready.ids["admin"]

    r = await crm_client.post(f"{A}/{a['id']}/run", headers=ready.h("admin"), json={})
    assert r.status_code == 200, r.text
    run = r.json()
    assert run["status"] == "Success", run
    said = [s["message"] for s in run["steps"]]
    assert (
        said[1]
        == "Answered from the company's data, with Admin's access. Use it as {{data.answer}}"
    )
    assert (
        said[2]
        == f"Posted “Briefing for {today().isoformat()}” to the dashboard for managers and above"
    )
    assert run["steps"][2]["href"] == "/dashboard"
    assert [str(p.user_id) for p in asked] == [ready.ids["admin"]]

    # the card reaches Managers and above, and nobody below
    for who, sees in (("owner", 1), ("admin", 1), ("manager", 1), ("lead", 0), ("emp", 0)):
        cards = (await crm_client.get(f"{A}/cards", headers=ready.h(who))).json()
        assert len(cards) == sees, who
    (card,) = (await crm_client.get(f"{A}/cards", headers=ready.h("manager"))).json()
    assert (card["automationName"], card["body"], card["audience"]) == (
        "Flow", "**3 tasks are overdue.** Emp is on leave today.", "Managers and above",
    )  # fmt: skip

    # each run adds a card; the dashboard shows the newest, the history keeps the rest
    await crm_client.post(f"{A}/{a['id']}/run", headers=ready.h("admin"), json={})
    assert len((await crm_client.get(f"{A}/cards", headers=ready.h("manager"))).json()) == 1
    assert (
        len((await crm_client.get(f"{A}/cards/{a['id']}", headers=ready.h("manager"))).json()) == 2
    )

    # only an Admin takes them off the dashboard
    assert (
        await crm_client.delete(f"{A}/cards/{a['id']}", headers=ready.h("manager"))
    ).status_code == 403
    assert (
        await crm_client.delete(f"{A}/cards/{a['id']}", headers=ready.h("admin"))
    ).status_code == 204
    assert (await crm_client.get(f"{A}/cards", headers=ready.h("owner"))).json() == []


async def test_whose_access_follows_who_last_changed_it(
    crm_client: AsyncClient, session: AsyncSession, ready: Company, asked: list[Principal]
) -> None:
    a = briefing(audience="Everyone")
    await save(crm_client, ready, a, who="admin")
    # saved again unchanged by someone else: it keeps the Admin's access
    kept = await save(crm_client, ready, a, who="owner")
    assert kept["document"]["automations"][0]["runAs"] == ready.ids["admin"]
    # changed by the Owner: it now uses the Owner's
    a["nodes"][1]["config"]["question"] = QUESTION + " "
    changed = await save(crm_client, ready, {**a, "nodes": [*a["nodes"]]}, who="owner")
    assert changed["document"]["automations"][0]["runAs"] == ready.ids["owner"]

    # a test answers with the tester's access, and posts nothing
    a["nodes"][1]["config"]["question"] = QUESTION
    await save(crm_client, ready, a, who="admin")
    r = await crm_client.post(f"{A}/{a['id']}/test", headers=ready.h("admin2"))
    assert r.status_code == 200, r.text
    assert [s["message"] for s in r.json()["steps"]][2] == (
        f"Would post “Briefing for {today().isoformat()}” to the dashboard for everyone"
    )
    assert str(asked[-1].user_id) == ready.ids["admin2"]
    n = await session.execute(
        select(func.count())
        .select_from(AutomationCard)
        .where(AutomationCard.workspace_id == ready.workspace_id)
    )
    assert n.scalar_one() == 0


async def test_it_stops_when_the_person_behind_it_has_left(
    crm_client: AsyncClient, session: AsyncSession, ready: Company, asked: list[Principal]
) -> None:
    a = briefing(maxRetries=0)
    await save(crm_client, ready, a)
    admin = await AuthService(session, ready.workspace_id).load_principal(
        uuid.UUID(ready.ids["admin"])
    )
    assert admin is not None
    from shared.db.models.user import User

    gone = await session.get(User, admin.user_id)
    assert gone is not None
    gone.is_active = False
    await session.commit()
    r = await crm_client.post(f"{A}/{a['id']}/run", headers=ready.h("owner"), json={})
    assert r.status_code == 200, r.text
    assert "no longer has an account here" in str(r.json()["error"])
    assert asked == []


async def test_nova_sees_attendance_and_leave_as_the_pages_do(
    session: AsyncSession, ready: Company
) -> None:
    ws, day = ready.workspace_id, today(IST)
    session.add_all([
        AttendanceRecord(workspace_id=ws, user_id=uuid.UUID(ready.ids["lead"]), day=day,
                         in_at=datetime.now(UTC) - timedelta(hours=1), in_place="Office"),
        LeaveRequest(workspace_id=ws, user_id=uuid.UUID(ready.ids["emp"]), kind="sick",
                     starts_on=day, ends_on=day + timedelta(days=1), status="approved"),
        LeaveRequest(workspace_id=ws, user_id=uuid.UUID(ready.ids["emp2"]), kind="casual",
                     starts_on=day, ends_on=day, status="pending"),
    ])  # fmt: skip
    await session.commit()

    async def look(who: str) -> nova_tools.Ctx:
        p = await AuthService(session, ws).load_principal(uuid.UUID(ready.ids[who]))
        assert p is not None
        return await nova_tools.context(session, p, None)

    seen = await nova_tools.attendance(await look("admin"))
    status = {r["name"]: r["status"] for r in seen["people"]}
    assert (status["Lead"], status["Emp"], status["Emp2"]) == (
        "present",
        "on leave",
        "not punched in",
    )
    # a Manager sees the people they look after, and themselves
    mine = {r["name"] for r in (await nova_tools.attendance(await look("manager")))["people"]}
    assert mine == {"Manager", "Lead", "Emp"}
    # an Employee only themselves
    assert [r["name"] for r in (await nova_tools.attendance(await look("emp")))["people"]] == [
        "Emp"
    ]

    week = await nova_tools.attendance(await look("admin"), day.isoformat(), 2)
    totals = {r["name"]: (r["days_present"], r["days_on_leave"]) for r in week["people"]}
    assert (totals["Lead"], totals["Emp"]) == ((1, 0), (0, 2))

    away = await nova_tools.leave(await look("admin"))
    assert [(r["name"], r["kind"]) for r in away["leave"]] == [("Emp", "sick")]
    pending = await nova_tools.leave(await look("admin"), status="pending")
    assert [r["name"] for r in pending["leave"]] == ["Emp2"]
    assert (await nova_tools.leave(await look("manager2"), status="any"))["leave"] == [
        {"name": "Emp2", "kind": "casual", "status": "pending", "from": day.isoformat(),
         "to": day.isoformat(), "half_day": False},
    ]  # fmt: skip
    assert {"attendance", "leave"} <= {
        t.name for t in nova_tools.offered((await look("emp")).p, None)
    }


async def test_the_catalog_and_recipes_offer_them(crm_client: AsyncClient, ready: Company) -> None:
    got = (await crm_client.get(f"{A}/catalog", headers=ready.h("manager"))).json()
    assert {"Ask Your Data", "Post to Dashboard"} <= set(got["actions"])
    assert got["audiences"] == list(steps.AUDIENCES)
    recipes = {
        r["id"]: r
        for r in (await crm_client.get(f"{A}/recipes", headers=ready.h("manager"))).json()
    }
    kinds = [n["type"] for n in recipes["daily-briefing"]["nodes"]]
    assert kinds == ["Scheduled Trigger", "Ask Your Data", "Post to Dashboard"]
    assert any(n["what"] == "Nova" for n in recipes["daily-briefing"]["needs"])
    assert automation.slot_of("Every weekday at 9:00 AM", datetime.now(UTC)) is not None
