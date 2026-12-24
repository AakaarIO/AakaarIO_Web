"""Nova doing things: it plans, the person presses Run, and each step runs as them.

The stand-in model (tests/integration/test_nova.py) asks for the planning tools;
what's checked is ORION's side: nothing changes while planning, steps run in
order and once, each with the person's own permissions, and a step that can't
be done stops the rest.
"""

from __future__ import annotations

# ruff: noqa: F811 — fixtures imported from other test modules
import uuid
from collections.abc import AsyncIterator

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.task import Task
from apps.crm_api.models.team import Team, TeamMember
from shared.db.models.workspace import Workspace
from shared.db.session import get_sessionmaker
from tests.integration.test_access_levels import Company, co  # noqa: F401
from tests.integration.test_nova import FakeModel, ask, call, co_, model, say  # noqa: F401

pytestmark = [pytest.mark.integration, pytest.mark.live_db]
N = "/api/v1/nova"


@pytest.fixture(autouse=True)
async def _forget_the_company(co: Company, session: AsyncSession) -> AsyncIterator[None]:
    """These tests commit for real (live_db). Their GitHub connection uses the
    stand-in installation every GitHub test shares, and their sessions are real
    ones, so the company goes when the test ends: later tests must not hear it."""
    yield
    await session.rollback()
    await session.close()
    async with get_sessionmaker()() as db:
        await db.execute(delete(Workspace).where(Workspace.id == co.workspace_id))
        await db.commit()


def plan_of(events: list[dict]) -> tuple[str, dict]:
    done = events[-1]
    assert done.get("done"), events
    return done["id"], done["plan"]


async def _count(session: AsyncSession, model_: type, *where: object) -> int:
    q = select(func.count()).select_from(model_).where(*where)
    return (await session.execute(q)).scalar_one()


async def test_a_team_and_its_tasks_are_planned_then_run_step_by_step(
    crm_client: AsyncClient, session: AsyncSession, co_: Company, model: FakeModel
) -> None:
    model.script = [
        [call("people_and_teams")],
        [
            call("create_team", name="SDE team", members=["Emp", "Emp2"], leads=["Emp"]),
            call("create_task", title="Test task", assignee="Emp"),
            call("create_task", title="Test task", assignee="Emp2", priority="high"),
        ],
        say("The plan makes the SDE team with Emp and Emp2 and gives each a test task. Press Run."),
    ]
    got = await ask(crm_client, co_, "admin", "create an SDE team of 2 and give everyone a test task")
    assert {"people_and_teams", "create_team", "create_task"} <= model.offered
    people = model.results(1)[0]["people"]
    assert {p["name"] for p in people} >= {"Emp", "Emp2"} and all("you_can_give_work" in p for p in people)
    message, plan = plan_of(got)
    assert plan["state"] == "proposed"
    assert [s["action"] for s in plan["steps"]] == ["create_team", "create_task", "create_task"]
    assert "**SDE team**" in plan["steps"][0]["summary"] and "Emp leading" in plan["steps"][0]["summary"]
    assert all(r["note"].startswith("Not done yet") for r in model.results())

    # Planning changed nothing.
    ws = co_.workspace_id
    assert await _count(session, Team, Team.workspace_id == ws) == 0
    assert await _count(session, Task, Task.workspace_id == ws, Task.title == "Test task") == 0

    # Out of order, by someone else, or past the end: refused.
    h = co_.h("admin")
    assert (await crm_client.post(f"{N}/messages/{message}/steps/1", headers=h)).status_code == 409
    assert (await crm_client.post(f"{N}/messages/{message}/steps/0", headers=co_.h("owner"))).status_code == 404
    assert (await crm_client.post(f"{N}/messages/{message}/steps/9", headers=h)).status_code == 404

    hrefs = []
    for i in range(3):
        r = await crm_client.post(f"{N}/messages/{message}/steps/{i}", headers=h)
        assert r.status_code == 200, r.text
        body = r.json()
        assert body["step"]["state"] == "done", body
        hrefs.append(body["step"]["href"])
    assert body["state"] == "done"
    team = (await session.execute(select(Team).where(Team.workspace_id == ws))).scalar_one()
    assert hrefs[0] == f"/team?view=teams&id={team.id}" and hrefs[1].startswith("/tasks?task=")
    roles = dict(
        (await session.execute(select(TeamMember.user_id, TeamMember.role).where(TeamMember.team_id == team.id))).tuples().all()
    )  # fmt: skip
    assert roles == {uuid.UUID(co_.ids["emp"]): "lead", uuid.UUID(co_.ids["emp2"]): "member"}
    made = (await session.execute(select(Task).where(Task.workspace_id == ws, Task.title == "Test task"))).scalars().all()
    assert {(str(t.assigned_to), t.priority) for t in made} == {(co_.ids["emp"], "medium"), (co_.ids["emp2"], "high")}

    # Pressed again (a dropped connection): nothing is made twice.
    r = await crm_client.post(f"{N}/messages/{message}/steps/2", headers=h)
    assert r.status_code == 200 and r.json()["step"]["state"] == "done"
    assert await _count(session, Task, Task.workspace_id == ws, Task.title == "Test task") == 2
    # The chat remembers how it went.
    chat = (await crm_client.get(f"{N}/chats/{got[0]['chat_id']}", headers=h)).json()
    assert chat["messages"][-1]["plan"]["state"] == "done"


async def test_each_step_is_checked_against_what_the_person_may_do(
    crm_client: AsyncClient, co_: Company, model: FakeModel
) -> None:
    # An Employee isn't offered teams, and can't give work to others.
    model.script = [[call("create_task", title="Do my work", assignee="Manager")], say("I can't do that.")]
    got = await ask(crm_client, co_, "emp", "create a task for manager")
    assert "create_team" not in model.offered and "create_session" not in model.offered
    assert "can't give work" in model.results()[0]["error"]
    assert "plan" not in got[-1]

    # A Manager can plan a session for an existing team, not a company-wide one.
    model.script = [
        [call("create_session", name="Sprint", starts_on="2027-01-04", ends_on="2027-01-15")],
        say("Only Admins make company-wide sessions."),
    ]
    await ask(crm_client, co_, "manager", "start a sprint session")
    assert "Only Admins" in model.results()[0]["error"]


async def test_a_step_that_cant_be_done_stops_the_rest(
    crm_client: AsyncClient, session: AsyncSession, co_: Company, model: FakeModel
) -> None:
    model.script = [
        [
            call("create_team", name="Ops", members=["Emp"]),
            call("create_session", name="Ops week", starts_on="2027-01-04", ends_on="2027-01-08", team="Ops"),
            call("create_task", title="Check backups", assignee="Emp", session="Ops week"),
        ],
        say("Ready."),
    ]
    got = await ask(crm_client, co_, "admin", "make an Ops team with a session and a task")
    message, plan = plan_of(got)
    assert plan["steps"][1]["args"]["team_ref"] == "Ops" and plan["steps"][2]["args"]["session_ref"] == "Ops week"
    # Someone makes a team with that name before Run is pressed.
    session.add(Team(workspace_id=co_.workspace_id, name="Ops"))
    await session.commit()
    r = await crm_client.post(f"{N}/messages/{message}/steps/0", headers=co_.h("admin"))
    assert r.json()["step"]["state"] == "failed" and r.json()["state"] == "failed"
    chat = (await crm_client.get(f"{N}/chats/{got[0]['chat_id']}", headers=co_.h("admin"))).json()
    assert [s["state"] for s in chat["messages"][-1]["plan"]["steps"]] == ["failed", "skipped", "skipped"]
    r = await crm_client.post(f"{N}/messages/{message}/steps/1", headers=co_.h("admin"))
    assert r.status_code == 409


async def test_a_team_made_earlier_in_the_plan_is_used_by_later_steps(
    crm_client: AsyncClient, session: AsyncSession, co_: Company, model: FakeModel
) -> None:
    model.script = [
        [
            call("create_team", name="Ops", members=["Emp"]),
            call("create_session", name="Ops week", starts_on="2027-01-04", ends_on="2027-01-08", team="Ops"),
            call("create_task", title="Check backups", assignee="Emp", session="Ops week"),
            call("schedule_meeting", title="Ops kickoff", day="2027-01-04", at="10:00", invitees=["Emp"]),
        ],
        say("Ready."),
    ]
    message, _ = plan_of(await ask(crm_client, co_, "admin", "set up ops"))
    for i in range(4):
        r = await crm_client.post(f"{N}/messages/{message}/steps/{i}", headers=co_.h("admin"))
        assert r.json()["step"]["state"] == "done", r.json()
    task = (await session.execute(select(Task).where(Task.title == "Check backups"))).scalar_one()
    assert task.session_id is not None and str(task.assigned_to) == co_.ids["emp"]
    assert r.json()["step"]["href"] == "/calendar?day=2027-01-04"


async def test_a_newer_plan_replaces_one_not_run_and_a_plan_can_be_cancelled(
    crm_client: AsyncClient, co_: Company, model: FakeModel
) -> None:
    model.script = [[call("create_task", title="First", assignee="me")], say("Ready.")]
    got = await ask(crm_client, co_, "manager", "create a task First")
    first, _ = plan_of(got)
    model.script = [[call("create_task", title="Second", assignee="me")], say("Ready.")]
    second, _ = plan_of(await ask(crm_client, co_, "manager", "no, create Second", chat_id=got[0]["chat_id"]))
    h = co_.h("manager")
    assert (await crm_client.post(f"{N}/messages/{first}/steps/0", headers=h)).status_code == 409
    r = await crm_client.post(f"{N}/messages/{second}/cancel", headers=h)
    assert r.json()["state"] == "cancelled"
    assert (await crm_client.post(f"{N}/messages/{second}/steps/0", headers=h)).status_code == 409
