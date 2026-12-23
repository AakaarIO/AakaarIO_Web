"""A team's session shows who is in the team, and its work goes only to them."""

from __future__ import annotations

from datetime import date, timedelta

import pytest
from httpx import AsyncClient

from tests.integration.test_access_levels import Company, co  # noqa: F401

pytestmark = pytest.mark.integration

S = "/api/v1/sessions"
T = "/api/v1/tasks"


async def _session(crm: AsyncClient, c: Company, team_id: str | None) -> str:
    r = await crm.post(
        S,
        headers=c.h("admin"),
        json={
            "name": "Installer sprint",
            "goal": None,
            "team_id": team_id,
            "starts_on": date.today().isoformat(),
            "ends_on": (date.today() + timedelta(days=6)).isoformat(),
        },
    )
    assert r.status_code == 201, r.text
    return str(r.json()["id"])


async def _team(crm: AsyncClient, c: Company) -> str:
    r = await crm.post(
        "/api/v1/teams",
        headers=c.h("admin"),
        json={
            "name": "Desktop",
            "members": [{"user_id": c.ids["emp"]}, {"user_id": c.ids["lead"], "role": "lead"}],
        },
    )
    assert r.status_code == 201, r.text
    return str(r.json()["id"])


async def test_a_team_session_lists_its_people_and_gives_work_only_to_them(
    crm_client: AsyncClient,
    co: Company,  # noqa: F811
) -> None:
    sid = await _session(crm_client, co, await _team(crm_client, co))
    h = co.h("admin")

    # only the team can be picked, though the Admin could assign anyone
    r = await crm_client.get(f"{T}/assignable", headers=h, params={"session_id": sid})
    assert r.status_code == 200, r.text
    assert {p["id"] for p in r.json()} == {co.ids["lead"], co.ids["emp"]}
    everyone = {p["id"] for p in (await crm_client.get(f"{T}/assignable", headers=h)).json()}
    assert co.ids["emp2"] in everyone

    # someone outside the team is refused, a member is fine
    r = await crm_client.post(
        T, headers=h, json={"title": "Sign", "assigned_to": co.ids["emp2"], "session_id": sid}
    )
    assert r.status_code == 422, r.text
    assert "Desktop team" in r.text
    r = await crm_client.post(
        T, headers=h, json={"title": "Sign", "assigned_to": co.ids["emp"], "session_id": sid}
    )
    assert r.status_code == 201, r.text
    task = r.json()["id"]
    r = await crm_client.patch(f"{T}/{task}", headers=h, json={"assigned_to": co.ids["emp2"]})
    assert r.status_code == 422, r.text

    # nor can an outsider's task be moved into the session
    r = await crm_client.post(T, headers=h, json={"title": "Notes", "assigned_to": co.ids["emp2"]})
    assert r.status_code == 201, r.text
    r = await crm_client.patch(f"{T}/{r.json()['id']}", headers=h, json={"session_id": sid})
    assert r.status_code == 422, r.text

    # the session shows its team, lead first, with what each person has
    r = await crm_client.get(f"{S}/{sid}", headers=co.h("emp"))
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["team"]["name"] == "Desktop"
    people = [(m["id"], m["role"], m["tasks"], m["done"]) for m in body["members"]]
    assert people == [(co.ids["lead"], "lead", 0, 0), (co.ids["emp"], "member", 1, 0)]
    # the list view stays light
    listed = (await crm_client.get(S, headers=h)).json()
    assert all("members" not in s for s in listed)


async def test_a_company_session_is_open_to_everyone(
    crm_client: AsyncClient,
    co: Company,  # noqa: F811
) -> None:
    sid = await _session(crm_client, co, None)
    h = co.h("admin")
    r = await crm_client.get(f"{T}/assignable", headers=h, params={"session_id": sid})
    assert co.ids["emp2"] in {p["id"] for p in r.json()}
    r = await crm_client.post(
        T, headers=h, json={"title": "Sign", "assigned_to": co.ids["emp2"], "session_id": sid}
    )
    assert r.status_code == 201, r.text
    members = (await crm_client.get(f"{S}/{sid}", headers=h)).json()["members"]
    assert {m["id"] for m in members} >= set(co.ids.values())
    assert all(m["role"] is None for m in members)

    nowhere = {"session_id": str(co.workspace_id)}
    r = await crm_client.get(f"{T}/assignable", headers=h, params=nowhere)
    assert r.status_code == 404


async def test_giving_a_session_to_a_team_closes_it_to_everyone_else(
    crm_client: AsyncClient,
    co: Company,  # noqa: F811
) -> None:
    sid = await _session(crm_client, co, None)
    team = await _team(crm_client, co)
    h = co.h("admin")
    # company-wide: anyone opens it
    assert (await crm_client.get(f"{S}/{sid}", headers=co.h("emp2"))).status_code == 200

    # open work with someone outside the team blocks the change
    r = await crm_client.post(
        T, headers=h, json={"title": "Ship", "assigned_to": co.ids["emp2"], "session_id": sid}
    )
    assert r.status_code == 201, r.text
    outsider_task = r.json()["id"]
    r = await crm_client.patch(f"{S}/{sid}", headers=h, json={"team_id": team})
    assert r.status_code == 409, r.text
    assert "1 open task is given to people outside the Desktop team" in r.text

    r = await crm_client.patch(
        f"{T}/{outsider_task}", headers=h, json={"assigned_to": co.ids["emp"]}
    )
    assert r.status_code == 200, r.text
    # only the person who made it, or an Admin, changes the team
    r = await crm_client.patch(f"{S}/{sid}", headers=co.h("lead"), json={"team_id": team})
    assert r.status_code == 403, r.text
    r = await crm_client.patch(f"{S}/{sid}", headers=h, json={"team_id": team})
    assert r.status_code == 200, r.text
    assert r.json()["team"]["name"] == "Desktop"

    # now only the team (and those above it) can open it
    assert (await crm_client.get(f"{S}/{sid}", headers=co.h("emp2"))).status_code == 404
    assert sid not in {s["id"] for s in (await crm_client.get(S, headers=co.h("emp2"))).json()}
    assert (await crm_client.get(f"{S}/{sid}", headers=co.h("manager2"))).status_code == 404
    for who in ("emp", "lead", "manager", "admin", "owner"):
        assert (await crm_client.get(f"{S}/{sid}", headers=co.h(who))).status_code == 200, who

    # and back to the whole company, which only an Admin may choose
    r = await crm_client.patch(f"{S}/{sid}", headers=h, json={"team_id": None})
    assert r.status_code == 200, r.text
    assert r.json()["team"] is None
    assert (await crm_client.get(f"{S}/{sid}", headers=co.h("emp2"))).status_code == 200
