"""Tasks belong to a team: only its members are given its work, and the team is
worked out when nobody picks one. Priority runs P0 (urgent) to P3 (low)."""

from __future__ import annotations

import pytest
from httpx import AsyncClient

from tests.integration.test_access_levels import Company, co  # noqa: F401

pytestmark = pytest.mark.integration
T = "/api/v1/tasks"


async def _team(crm: AsyncClient, c: Company, name: str, *who: str) -> str:
    r = await crm.post(
        "/api/v1/teams", headers=c.h("admin"),
        json={"name": name, "members": [{"user_id": c.ids[w]} for w in who]},
    )  # fmt: skip
    assert r.status_code == 201, r.text
    return str(r.json()["id"])


async def test_work_stays_inside_its_team(crm_client: AsyncClient, co: Company) -> None:
    desk = await _team(crm_client, co, "Desktop", "emp", "lead")
    web = await _team(crm_client, co, "Web", "emp2", "lead")
    h = co.h("admin")

    r = await crm_client.post(T, headers=h, json={"title": "Fix installer", "team_id": desk, "assigned_to": co.ids["emp"], "priority": "urgent"})
    assert r.status_code == 201, r.text
    body = r.json()
    assert (body["team_id"], body["team_name"], body["priority"]) == (desk, "Desktop", "urgent")
    task = body["id"]

    # Someone outside the team can't be given its work, now or later.
    r = await crm_client.post(T, headers=h, json={"title": "Nope", "team_id": desk, "assigned_to": co.ids["emp2"]})
    assert r.status_code == 422 and "Desktop team" in r.json()["detail"]
    r = await crm_client.patch(f"{T}/{task}", headers=h, json={"assigned_to": co.ids["emp2"]})
    assert r.status_code == 422
    # Moving it to the other team with someone there is fine.
    r = await crm_client.patch(f"{T}/{task}", headers=h, json={"team_id": web, "assigned_to": co.ids["emp2"]})
    assert r.status_code == 200 and r.json()["team_name"] == "Web"
    history = (await crm_client.get(f"{T}/{task}/events", headers=h)).json()
    assert any(e["kind"] == "team_id" and (e["before"], e["after"]) == ("Desktop", "Web") for e in history)

    # No team picked: the assignee's only team. In two teams: none is guessed.
    r = await crm_client.post(T, headers=h, json={"title": "Write notes", "assigned_to": co.ids["emp"]})
    assert r.json()["team_name"] == "Desktop"
    r = await crm_client.post(T, headers=h, json={"title": "Plan", "assigned_to": co.ids["lead"]})
    assert r.json()["team_id"] is None

    # The form's people list follows the team.
    r = await crm_client.get(f"{T}/assignable", headers=h, params={"team_id": desk})
    assert {p["id"] for p in r.json()} == {co.ids["emp"], co.ids["lead"]}
