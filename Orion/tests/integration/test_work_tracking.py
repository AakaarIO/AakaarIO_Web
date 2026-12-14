"""Tasks by level, sessions with saved reports, and performance, on PostgreSQL."""

from __future__ import annotations

# ruff: noqa: F811 — `co` is a fixture imported from the access tests
import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.task import Task, TaskStatus
from apps.crm_api.models.team import Team, TeamMember
from apps.crm_api.models.work_session import SessionReport, WorkSession
from apps.crm_api.services import tracker
from apps.crm_api.services.work import start_of, today
from shared.db.models.workspace import Workspace
from tests.integration.test_access_levels import Company, co  # noqa: F401

pytestmark = pytest.mark.integration
T, S, P = "/api/v1/tasks", "/api/v1/sessions", "/api/v1/performance"


@pytest.fixture
async def team(session: AsyncSession, workspace: Workspace, co: Company) -> str:
    """`lead` leads Product, with `emp` in it. `emp2` (manager2's) is in no team."""
    t = Team(workspace_id=workspace.id, name="Product")
    session.add(t)
    await session.flush()
    for who, role in (("lead", "lead"), ("emp", "member")):
        session.add(
            TeamMember(
                workspace_id=workspace.id, team_id=t.id, user_id=uuid.UUID(co.ids[who]), role=role
            )
        )
    await session.flush()
    return str(t.id)


async def _task(c: AsyncClient, co: Company, by: str, to: str | None, **over: object) -> dict:
    body = {"title": "Work", "assigned_to": co.ids[to] if to else None, **over}
    r = await c.post(T, headers=co.h(by), json=body)
    assert r.status_code == 201, r.text
    return r.json()


async def _patch(c: AsyncClient, co: Company, by: str, task: dict, **body: object):  # type: ignore[no-untyped-def]
    return await c.patch(f"{T}/{task['id']}", headers=co.h(by), json=body)


def _day(n: int) -> str:
    return (today() + timedelta(days=n)).isoformat()


# ── tasks ─────────────────────────────────────────────────────────────────
async def test_each_level_sees_its_own_work(
    crm_client: AsyncClient, co: Company, team: str
) -> None:
    for to in ("emp", "lead", "emp2", "manager", None):
        await _task(crm_client, co, "owner", to, title=f"for {to}")

    async def seen(who: str) -> set[str]:
        items = (await crm_client.get(T, headers=co.h(who))).json()["items"]
        return {t["title"].removeprefix("for ") for t in items}

    assert await seen("owner") == {"emp", "lead", "emp2", "manager", "None"}
    assert await seen("manager") == {"emp", "lead", "manager"}
    assert await seen("manager2") == {"emp2"}
    assert await seen("lead") == {"emp", "lead"}
    assert await seen("emp") == {"emp", "lead"}  # the team board
    assert await seen("emp2") == {"emp2"}
    # what you can't see reads as missing, not forbidden
    hidden = (await crm_client.get(T, headers=co.h("emp2"))).json()["items"][0]["id"]
    assert (await crm_client.get(f"{T}/{hidden}", headers=co.h("emp"))).status_code == 404
    assert (await crm_client.delete(f"{T}/{hidden}", headers=co.h("manager"))).status_code == 404


async def test_who_may_assign_to_whom(crm_client: AsyncClient, co: Company, team: str) -> None:
    for who, allowed in {
        "owner": {"owner", "emp2", "lead", "emp"},
        "manager": {"manager", "lead", "emp"},
        "lead": {"lead", "emp"},
        "emp": {"emp"},
    }.items():
        people = (await crm_client.get(f"{T}/assignable", headers=co.h(who))).json()
        assert allowed <= {k for k, v in co.ids.items() if v in {p["id"] for p in people}}
        for to in ("emp2", "lead", "emp"):
            r = await crm_client.post(
                T, headers=co.h(who), json={"title": "x", "assigned_to": co.ids[to]}
            )
            assert r.status_code == (201 if to in allowed else 403), (who, to)


async def test_an_employee_hands_in_and_someone_above_approves(
    crm_client: AsyncClient,
    co: Company,
    team: str,
) -> None:
    task = await _task(crm_client, co, "lead", "emp", due_date=_day(1))
    assert (await _patch(crm_client, co, "emp", task, stage="in_progress")).json()[
        "stage"
    ] == "in_progress"
    done = (await _patch(crm_client, co, "emp", task, stage="done")).json()
    assert (done["stage"], done["status"]) == ("review", "OPEN")  # can't approve their own
    assert done["submitted_at"] and not done["completed_at"]
    # nor change the details of work they were given
    assert (await _patch(crm_client, co, "emp", task, due_date=_day(9))).status_code == 403
    assert (await crm_client.delete(f"{T}/{task['id']}", headers=co.h("emp"))).status_code == 403

    back = (await _patch(crm_client, co, "lead", task, stage="in_progress")).json()
    assert (back["sent_back"], back["submitted_at"]) == (1, None)
    await _patch(crm_client, co, "emp", task, stage="review")
    final = (await _patch(crm_client, co, "lead", task, stage="done")).json()
    assert (final["status"], final["timeliness"]) == ("COMPLETED", "early")
    assert (await _patch(crm_client, co, "emp", task, stage="todo")).status_code == 403  # approved
    assert (await crm_client.delete(f"{T}/{task['id']}", headers=co.h("lead"))).status_code == 403

    history = (await crm_client.get(f"{T}/{task['id']}/events", headers=co.h("emp"))).json()
    assert ("review", "done") in {
        (e["before"], e["after"]) for e in history if e["kind"] == "stage"
    }
    # a lead's own work needs someone above them
    own = await _task(crm_client, co, "lead", "lead")
    assert (await _patch(crm_client, co, "lead", own, stage="done")).json()["stage"] == "review"
    assert (await _patch(crm_client, co, "manager", own, stage="done")).json()["stage"] == "done"


async def test_a_bug_nobody_has_yet_reaches_the_reporters_lead_and_manager(
    crm_client: AsyncClient, co: Company, team: str
) -> None:
    bug = await _task(crm_client, co, "emp", None, title="Checkout button misaligned", kind="bug")

    async def sees(who: str) -> bool:
        items = (await crm_client.get(T, headers=co.h(who))).json()["items"]
        return bug["id"] in {t["id"] for t in items}

    assert await sees("lead") and await sees("manager") and await sees("owner")
    assert not await sees("manager2") and not await sees("emp2")  # another line
    # and whoever runs the reporter's work can hand it to someone
    r = await _patch(crm_client, co, "lead", bug, assigned_to=co.ids["emp"])
    assert r.status_code == 200 and r.json()["assigned_to"] == co.ids["emp"]
    r = await crm_client.get(f"{T}/{bug['id']}", headers=co.h("manager2"))
    assert r.status_code == 404


async def test_clearing_and_validating_fields(
    crm_client: AsyncClient, co: Company, team: str
) -> None:
    task = await _task(
        crm_client, co, "owner", "emp", due_date=_day(3), priority="high", kind="bug"
    )
    assert (task["priority"], task["kind"], task["original_due_date"]) == ("high", "bug", _day(3))
    cleared = (await _patch(crm_client, co, "owner", task, due_date=None, assigned_to=None)).json()
    assert (cleared["due_date"], cleared["assigned_to"]) == (None, None)
    assert cleared["original_due_date"] == _day(3)  # the first promise is kept
    for bad in ({"title": None}, {"stage": "finished"}, {"size": "XL"}):
        assert (await _patch(crm_client, co, "owner", task, **bad)).status_code == 422


async def test_integrations_that_only_set_status_stay_in_step(
    session: AsyncSession, workspace: Workspace
) -> None:
    task = Task(workspace_id=workspace.id, title="App down", due_date=today())
    session.add(task)
    await session.flush()
    assert task.stage == "todo" or task.stage is None
    task.status = TaskStatus.COMPLETED
    await session.flush()
    assert task.stage == "done" and task.submitted_at and task.completed_at
    task.status = TaskStatus.OPEN
    await session.flush()
    assert (task.stage, task.completed_at, task.submitted_at) == ("todo", None, None)


# ── sessions ──────────────────────────────────────────────────────────────
async def _session(c: AsyncClient, co: Company, by: str, **over: object):  # type: ignore[no-untyped-def]
    body = {"name": "Sprint 1", "starts_on": _day(0), "ends_on": _day(13), **over}
    return await c.post(S, headers=co.h(by), json=body)


async def test_who_creates_and_sees_sessions(
    crm_client: AsyncClient, co: Company, team: str
) -> None:
    assert (await _session(crm_client, co, "emp", team_id=team)).status_code == 403
    assert (await _session(crm_client, co, "lead", team_id=team)).status_code == 403
    assert (
        await _session(crm_client, co, "manager2", team_id=team)
    ).status_code == 403  # not theirs
    assert (await _session(crm_client, co, "manager")).status_code == 422  # company-wide
    r = await _session(crm_client, co, "manager", team_id=team)
    assert r.status_code == 201 and r.json()["days"] == 14 and r.json()["state"] == "active"
    assert (await _session(crm_client, co, "owner", ends_on=_day(-1))).status_code == 422
    assert (await _session(crm_client, co, "owner", ends_on=_day(200))).status_code == 422

    async def count(who: str) -> int:
        return len((await crm_client.get(S, headers=co.h(who))).json())

    assert [await count(w) for w in ("owner", "manager", "lead", "emp", "manager2", "emp2")] == [
        1, 1, 1, 1, 0, 0,
    ]  # fmt: skip
    url = f"{S}/{r.json()['id']}"
    assert (await crm_client.patch(url, headers=co.h("emp"), json={"name": "x"})).status_code == 403
    assert (await crm_client.get(url, headers=co.h("emp2"))).status_code == 404


async def test_planning_work_and_per_person_figures(
    crm_client: AsyncClient,
    co: Company,
    team: str,
) -> None:
    sid = (await _session(crm_client, co, "manager", team_id=team)).json()["id"]
    a = await _task(crm_client, co, "lead", "emp", session_id=sid, title="A")
    await _task(crm_client, co, "lead", "lead", session_id=sid, title="B")
    r = await crm_client.post(T, headers=co.h("emp"), json={"title": "C", "session_id": sid})
    assert r.status_code == 403  # an employee doesn't plan sessions
    await _patch(crm_client, co, "lead", a, stage="done")

    boss = (await crm_client.get(f"{S}/{sid}", headers=co.h("manager"))).json()["progress"]
    assert (boss["total"], boss["done"], boss["percent"]) == (2, 1, 50)
    assert {(p["name"], p["done"], p["total"]) for p in boss["people"]} == {
        ("Emp", 1, 1),
        ("Lead", 0, 1),
    }
    staff = (await crm_client.get(f"{S}/{sid}", headers=co.h("emp"))).json()["progress"]
    assert staff["percent"] == 50 and "people" not in staff


async def test_reports_are_saved_once_with_the_figures_of_the_day(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,
    team: str,
) -> None:
    """A two-week session that started ten days ago: week 1 is history, week 2 is running."""
    start = today() - timedelta(days=10)
    sid = (
        await _session(
            crm_client, co, "manager", team_id=team, starts_on=_day(-10), ends_on=_day(3)
        )
    ).json()["id"]
    planned = start_of(start) + timedelta(hours=9)

    async def finished(title: str, day: int | None, *, added: datetime = planned) -> str:
        t = await _task(
            crm_client, co, "lead", "emp", session_id=sid, title=title, due_date=_day(-9)
        )
        values: dict[str, object] = {"session_added_at": added}
        if day is not None:
            at = start_of(start) + timedelta(days=day, hours=12)
            values |= {
                "stage": "done",
                "status": "COMPLETED",
                "submitted_at": at,
                "completed_at": at,
            }
        await session.execute(update(Task).where(Task.id == uuid.UUID(t["id"])).values(**values))
        return t["id"]

    await finished("day 2", 1)
    late_one = await finished("day 5", 4)
    await finished("never", None)
    await finished("added in week 2", None, added=planned + timedelta(days=8))
    session.expire_all()

    got = (await crm_client.get(f"{S}/{sid}", headers=co.h("manager"))).json()
    by = {(r["kind"], r["week"]): r for r in got["reports"]}
    assert set(by) == {("mid_week", 1), ("week", 1), ("mid_week", 2)}
    assert got["next_report"] == {"kind": "week", "week": 2, "as_of": _day(3)}
    mid, week = by["mid_week", 1], by["week", 1]
    assert (mid["as_of"], week["as_of"]) == (_day(-8), _day(-4))
    assert (mid["done"], mid["total"], mid["late"]) == (1, 3, 2)
    assert (week["done"], week["total"], week["percent"]) == (2, 3, 67)
    assert {t["title"] for t in week["finished"]} == {"day 2", "day 5"}
    assert week["health"] == "at_risk" and "1 overdue" in week["summary"]
    assert got["progress"]["total"] == 4 and got["progress"]["added_later"] == 1

    # reopening later changes today's figures, never the saved report
    await _patch(crm_client, co, "manager", {"id": late_one}, stage="todo")
    again = (await crm_client.get(f"{S}/{sid}", headers=co.h("manager"))).json()
    assert again["progress"]["done"] == 1
    assert {(r["kind"], r["week"]): r["done"] for r in again["reports"]}["week", 1] == 2
    row = (await session.execute(select(WorkSession))).scalars().one()
    assert await tracker.save_due_reports(session, row) == 0
    assert await tracker.save_all_due(session) == 0


async def test_closing_keeps_the_result_and_carries_work_over(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,
    team: str,
) -> None:
    one = (await _session(crm_client, co, "manager", team_id=team)).json()["id"]
    two = (await _session(crm_client, co, "manager", team_id=team, name="Sprint 2")).json()["id"]
    a = await _task(crm_client, co, "lead", "emp", session_id=one, title="A")
    b = await _task(crm_client, co, "lead", "emp", session_id=one, title="B")
    await _patch(crm_client, co, "lead", a, stage="done")
    url = f"{S}/{one}/close"
    assert (await crm_client.post(url, headers=co.h("lead"), json={})).status_code == 403
    r = await crm_client.post(url, headers=co.h("manager"), json={"carry_to": two})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["state"] == "closed" and body["progress"]["percent"] == 50
    assert [x["kind"] for x in body["reports"]] == ["week", "final"]
    moved = (await crm_client.get(f"{T}/{b['id']}", headers=co.h("emp"))).json()
    assert moved["session_id"] == two
    # still 50% of two tasks, though one has moved on
    assert (await crm_client.get(f"{S}/{one}", headers=co.h("manager"))).json()["progress"][
        "total"
    ] == 2
    assert (await crm_client.post(url, headers=co.h("manager"), json={})).status_code == 409
    assert (await _patch(crm_client, co, "lead", b, session_id=one)).status_code == 422
    finals = (
        await session.execute(select(SessionReport).where(SessionReport.kind == "final"))
    ).scalars()
    assert len(list(finals)) == 1


def test_weeks_and_checkpoints() -> None:
    def points(days: int) -> list[tuple[str, int, int]]:
        s = WorkSession(
            starts_on=date(2026, 12, 14), ends_on=date(2026, 12, 14) + timedelta(days=days - 1)
        )
        return [(c.kind, c.week, (c.as_of - s.starts_on).days + 1) for c in tracker.checkpoints(s)]

    assert points(7) == [("mid_week", 1, 3), ("week", 1, 7), ("final", 0, 7)]
    assert points(14)[2:] == [("mid_week", 2, 10), ("week", 2, 14), ("final", 0, 14)]
    assert points(2) == [("week", 1, 2), ("final", 0, 2)]  # too short for a mid-week check
    assert tracker.working_days(date(2026, 12, 14), date(2026, 12, 20)) == 6  # Sunday is off


async def test_month_view(crm_client: AsyncClient, co: Company, team: str) -> None:
    t = await _task(crm_client, co, "lead", "emp", due_date=_day(0))
    await _patch(crm_client, co, "lead", t, stage="done")
    month = today().isoformat()[:7]
    got = (await crm_client.get(f"{S}/month?month={month}", headers=co.h("emp"))).json()
    assert (
        sum(w["done"] for w in got["weeks"]) == 1 and sum(w["on_time"] for w in got["weeks"]) == 1
    )
    assert got["weeks"][0]["starts_on"].endswith("-01")
    other = (await crm_client.get(f"{S}/month?month={month}", headers=co.h("manager2"))).json()
    assert sum(w["done"] for w in other["weeks"]) == 0
    assert (
        await crm_client.get(f"{S}/month?month=2026-13", headers=co.h("emp"))
    ).status_code == 422


# ── performance ───────────────────────────────────────────────────────────
async def test_who_sees_whose_performance(crm_client: AsyncClient, co: Company) -> None:
    async def seen(who: str) -> set[str] | int:
        r = await crm_client.get(P, headers=co.h(who))
        return (
            {p["name"].lower() for p in r.json()["people"]}
            if r.status_code == 200
            else r.status_code
        )

    everyone = set(co.ids)
    assert await seen("owner") == everyone
    assert await seen("admin") == everyone - {"owner"}
    assert await seen("manager") == {"manager", "lead", "emp"}
    assert (await seen("lead"), await seen("emp")) == (403, 403)

    async def profile(who: str, of: str) -> int:
        return (await crm_client.get(f"{P}/{co.ids[of]}", headers=co.h(who))).status_code

    assert await profile("manager", "emp") == 200
    assert await profile("manager", "emp2") == 404
    assert await profile("admin", "owner") == 404
    assert await profile("lead", "emp") == 403
    assert (await crm_client.get(f"{P}/me", headers=co.h("emp"))).status_code == 200
    log = (await crm_client.get("/api/v1/access/audit", headers=co.h("owner"))).json()["items"]
    viewed = [x for x in log if x["action"] == "performance.viewed"]
    assert [(v["actor"], v["about"]) for v in viewed] == [("Manager", "Emp")]


async def test_numbers_cannot_be_dressed_up(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,
    team: str,
) -> None:
    async def make(title: str, due: int | None, size: str = "M") -> dict:
        return await _task(
            crm_client, co, "lead", "emp", title=title, size=size,
            due_date=None if due is None else _day(due),
        )  # fmt: skip

    async def finish(t: dict) -> None:
        await _patch(crm_client, co, "emp", t, stage="done")
        assert (await _patch(crm_client, co, "lead", t, stage="done")).json()["stage"] == "done"

    early, on_time, late, undated = (
        await make("early", 2, "L"),
        await make("on time", 0),
        await make("late", -3),
        await make("undated", None),
    )
    # extending the deadline after the fact doesn't turn late into on time
    await _patch(crm_client, co, "lead", late, due_date=_day(5))
    for t in (early, on_time, late, undated):
        await finish(t)
    reopened = await make("reopened", 1)
    await finish(reopened)
    await _patch(crm_client, co, "lead", reopened, stage="in_progress")
    await make("overdue", -1)
    # handed in on time, approved late: not the employee's fault
    waited = await make("waited", -2)
    await session.execute(
        update(Task)
        .where(Task.id == uuid.UUID(waited["id"]))
        .values(
            stage="review", submitted_at=start_of(today() - timedelta(days=2)) + timedelta(hours=10)
        )
    )
    session.expire_all()
    await _patch(crm_client, co, "lead", waited, stage="done")

    got = (await crm_client.get(f"{P}/me", headers=co.h("emp"))).json()
    assert (got["early"], got["on_time"], got["late"], got["no_due_date"]) == (1, 2, 1, 1)
    assert (got["done"], got["points"], got["on_time_percent"]) == (5, 11, 75)
    assert (got["average_delay_days"], got["extensions"], got["overdue"]) == (3, 1, 1)
    assert got["sent_back"] == 1 and got["open"] == 2
    assert sum(w["done"] for w in got["trend"]) == 5 and len(got["trend"]) == 8
    assert next(r for r in got["recent"] if r["title"] == "late")["extended"] is True
    row = next(
        p
        for p in (await crm_client.get(P, headers=co.h("manager"))).json()["people"]
        if p["name"] == "Emp"
    )
    assert {k: row[k] for k in ("done", "late", "overdue")} == {"done": 5, "late": 1, "overdue": 1}
    idle = (await crm_client.get(f"{P}/me", headers=co.h("emp2"))).json()
    assert idle["on_time_percent"] is None  # nothing to judge isn't 0%


async def test_a_team_shows_its_manager_and_what_the_caller_may_open(
    crm_client: AsyncClient, co: Company, team: str
) -> None:
    async def view(who: str) -> dict:
        rows = (await crm_client.get("/api/v1/teams", headers=co.h(who))).json()
        return next(t for t in rows if t["id"] == team)

    got = await view("owner")
    # emp reports to lead, who reports to the manager
    assert [m["id"] for m in got["managers"]] == [co.ids["manager"]]
    assert {m["name"]: m["level_name"] for m in got["members"]} == {
        "Lead": "Team Lead",
        "Emp": "Employee",
    }

    async def opens(who: str) -> tuple[bool, set[str]]:
        t = await view(who)
        return t["can_see_work"], {m["name"] for m in t["members"] if m["performance"]}

    assert await opens("admin") == (True, {"Lead", "Emp"})
    assert await opens("manager") == (True, {"Lead", "Emp"})
    assert await opens("manager2") == (False, set())
    assert await opens("lead") == (True, {"Lead"})  # their own only
    assert await opens("emp") == (True, {"Emp"})
    assert await opens("emp2") == (False, set())


def test_day_boundary_is_indian_time() -> None:
    assert start_of(date(2026, 12, 14)) == datetime(2026, 12, 13, 18, 30, tzinfo=UTC)
