"""Team access: an Owner or Admin picks from a list what a team may do.

Checked through the routes people use, with each level of the test company
(tests/integration/test_access_levels.py): who may set it, what each item
really opens, leads only, one person in or out, needs, deny still winning,
GitHub kept for teams, and automations that are only one's own.
"""

from __future__ import annotations

# ruff: noqa: F811 — fixtures imported from other test modules
import uuid
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.services import automation
from shared.db.models.aegis import AccessPolicy
from tests.integration.test_access_levels import Company, co  # noqa: F401

pytestmark = pytest.mark.integration
TEAMS, STORE = "/api/v1/teams", "/api/v1/automation-store"


async def me(c: AsyncClient, co: Company, who: str) -> set[str]:
    r = await c.get("/api/v1/auth/me", headers=co.h(who))
    assert r.status_code == 200, r.text
    return set(r.json()["permissions"])


async def team(c: AsyncClient, co: Company, name: str = "Analysts", lead: str = "lead", *members: str) -> str:
    body = {"name": name, "members": [{"user_id": co.ids[lead], "role": "lead"}, *({"user_id": co.ids[m]} for m in members)]}
    r = await c.post(TEAMS, headers=co.h("admin"), json=body)
    assert r.status_code == 201, r.text
    return str(r.json()["id"])


async def give(c: AsyncClient, co: Company, team_id: str, *grants: Any, people: list[dict] | None = None, who: str = "admin", ok: int = 200) -> Any:
    body = {"grants": [g if isinstance(g, dict) else {"item": g} for g in grants], "people": people or []}
    r = await c.put(f"{TEAMS}/{team_id}/access", headers=co.h(who), json=body)
    assert r.status_code == ok, r.text
    return r.json()


async def test_only_owners_and_admins_set_it_and_only_from_the_list(crm_client: AsyncClient, co: Company) -> None:
    t = await team(crm_client, co, "Analysts", "lead", "emp")
    for who in ("manager", "lead", "emp"):
        assert (await crm_client.get(f"{TEAMS}/{t}/access", headers=co.h(who))).status_code == 403
        await give(crm_client, co, t, "databelt.view", who=who, ok=403)
    got = (await crm_client.get(f"{TEAMS}/{t}/access", headers=co.h("owner"))).json()
    ids = {i["id"] for i in got["items"]}
    assert {"databelt.view", "github.view", "github.report", "automations.own", "automations.act"} <= ids
    # nothing on the list manages people, security, connectors or the Vault
    assert not any(w in i for i in ids for w in ("aegis", "workspace", "vault", "integrations", "api_keys"))
    await give(crm_client, co, t, "workspace.admin", ok=422)
    await give(crm_client, co, t, "databelt.view", people=[{"user_id": co.ids["emp2"], "item": "databelt.view"}], ok=422)


async def test_each_item_opens_what_it_says_for_the_right_people(crm_client: AsyncClient, co: Company) -> None:
    t = await team(crm_client, co, "Analysts", "lead", "emp")
    assert "databelt:read" not in await me(crm_client, co, "emp")
    await give(crm_client, co, t, "databelt.warehouse", {"item": "analytics.view", "applies_to": "leads"})
    emp, lead, outsider = await me(crm_client, co, "emp"), await me(crm_client, co, "lead"), await me(crm_client, co, "emp2")
    # the warehouse needs the Data Belt itself: both come together
    assert {"databelt:read", "sources:read", "pipelines:read", "warehouse:read"} <= emp
    assert "pipelines:write" not in emp  # look, don't change
    assert "analytics:read" in lead and "analytics:read" not in emp  # leads only
    assert "databelt:read" not in outsider  # not in the team

    # One person out, one person in, without changing the rest
    await give(crm_client, co, t, "databelt.view", people=[
        {"user_id": co.ids["emp"], "item": "databelt.view", "effect": "exclude"},
        {"user_id": co.ids["emp"], "item": "automations.own"},
    ])  # fmt: skip
    emp, lead = await me(crm_client, co, "emp"), await me(crm_client, co, "lead")
    assert "databelt:read" not in emp and "automations:own" in emp
    assert "databelt:read" in lead and "automations:own" not in lead
    # an explicit deny on the person still wins over the team (the whole list is sent each time)
    await give(crm_client, co, t, "databelt.view", "automations.own")
    deny = await crm_client.post(
        "/api/v1/aegis/policies", headers=co.h("admin"),
        json={"effect": "deny", "permission": "automations:own", "user_id": co.ids["lead"], "reason": "Not this month"},
    )  # fmt: skip
    assert deny.status_code == 201, deny.text
    assert "automations:own" not in await me(crm_client, co, "lead")
    why = (await crm_client.get("/api/v1/aegis/explain", headers=co.h("admin"),
                                params={"permission": "databelt:read", "user_id": co.ids["lead"]})).json()  # fmt: skip
    assert why["allowed"] and why["reason"] == "Given to their team: Analysts"
    # Leaving the team ends it on the next request
    r = await crm_client.put(f"{TEAMS}/{t}/members", headers=co.h("admin"), json={"members": [{"user_id": co.ids["emp"]}]})
    assert r.status_code == 200, r.text
    assert "databelt:read" not in await me(crm_client, co, "lead")


async def test_the_company_can_keep_github_for_teams_given_it(crm_client: AsyncClient, co: Company) -> None:
    t = await team(crm_client, co, "Builders", "lead", "emp")
    assert {"github:read", "github:report"} <= await me(crm_client, co, "emp2")  # as before, by default
    r = await crm_client.put(f"{TEAMS}/access/settings", headers=co.h("admin"), json={"github_by_team": True})
    assert r.status_code == 200, r.text
    assert "github:read" not in await me(crm_client, co, "emp")
    assert (await crm_client.get("/api/v1/github/repos", headers=co.h("emp"))).status_code == 403
    assert "github:read" not in await me(crm_client, co, "manager2")  # every level below Admin
    assert "github:read" in await me(crm_client, co, "admin")  # Admins keep it
    # reporting needs the page: giving it gives the page too
    await give(crm_client, co, t, "github.report")
    assert {"github:read", "github:report"} <= await me(crm_client, co, "emp")
    assert (await crm_client.get("/api/v1/github/repos", headers=co.h("emp"))).status_code == 200
    assert "github:read" not in await me(crm_client, co, "emp2")  # not in the team
    # without it, a task can't be sent to GitHub either
    r = await crm_client.post("/api/v1/tasks", headers=co.h("emp2"), json={"title": "Bug", "github_repo_id": 1})
    assert r.status_code == 403


def flow(ident: str, *kinds: str, owner: str | None = None, name: str = "Flow") -> dict[str, Any]:
    nodes = [{"id": "t", "type": "Scheduled Trigger", "title": "Scheduled Trigger", "category": "trigger",
              "config": {"schedule": "Every day at 9:00 AM"}, "x": 0, "y": 0, "configured": True}]  # fmt: skip
    for i, k in enumerate(kinds):
        cfg = {"taskTitle": "Follow up"} if k == "Create Task" else {"cardTitle": "Report", "message": "Hi"}
        nodes.append({"id": f"s{i}", "type": k, "title": k, "category": "action", "config": cfg, "x": 0, "y": 0, "configured": True})
    edges = [{"id": f"{a['id']}-{b['id']}", "source": a["id"], "target": b["id"], "label": None} for a, b in zip(nodes, nodes[1:], strict=False)]
    return {"id": ident, "name": name, "status": "Draft", "nodes": nodes, "edges": edges, "settings": {},
            "updatedAt": "2026-01-01T00:00:00Z", **({"ownerId": owner} if owner else {})}  # fmt: skip


async def save(c: AsyncClient, co: Company, who: str, *flows: dict[str, Any], ok: int = 200) -> Any:
    got = await c.get(STORE, headers=co.h(who))
    assert got.status_code == 200, got.text
    body = {"document": {"automations": list(flows)}, "version": got.json()["version"]}
    r = await c.put(STORE, headers=co.h(who), json=body)
    assert r.status_code == ok, r.text
    return r.json()


async def test_own_automations_are_only_their_own_and_change_steps_need_the_power(
    crm_client: AsyncClient, session: AsyncSession, co: Company
) -> None:
    t = await team(crm_client, co, "Analysts", "lead", "emp")
    # An Admin's automation, there before.
    await save(crm_client, co, "admin", flow("a-admin", "Create Task", name="Admin's"))
    assert (await crm_client.get(STORE, headers=co.h("emp"))).status_code == 403  # nothing given yet

    await give(crm_client, co, t, "automations.own")
    seen = (await crm_client.get(STORE, headers=co.h("emp"))).json()["document"]
    assert seen["automations"] == []  # the Admin's isn't shown
    saved = await save(crm_client, co, "emp", flow("a-emp", "Post to Dashboard", owner=co.ids["admin"], name="Mine"))
    (mine,) = saved["document"]["automations"]
    assert mine["ownerId"] == co.ids["emp"]  # the server decides who owns it, not the browser
    whole = (await crm_client.get(STORE, headers=co.h("admin"))).json()["document"]["automations"]
    assert {a["id"] for a in whole} == {"a-admin", "a-emp"}  # the Admin's is still there, untouched

    # They can't change, run or even find someone else's.
    await save(crm_client, co, "emp", flow("a-admin", "Post to Dashboard"), ok=403)
    assert (await crm_client.post("/api/v1/automations/a-admin/test", headers=co.h("emp"))).status_code == 404
    assert (await crm_client.get("/api/v1/automations/a-admin/runs", headers=co.h("emp"))).status_code == 404
    assert (await crm_client.post("/api/v1/automations/a-emp/test", headers=co.h("emp"))).status_code == 200

    # Steps that change things need the extra power, given to one person here.
    blocked = await save(crm_client, co, "emp", flow("a-emp", "Create Task"), ok=403)
    assert "changes things" in blocked["detail"]
    await give(crm_client, co, t, "automations.own", people=[{"user_id": co.ids["emp"], "item": "automations.act"}])
    await save(crm_client, co, "emp", flow("a-emp", "Create Task"))
    emp = uuid.UUID(co.ids["emp"])
    assert await automation.may_change(session, co.workspace_id, emp)
    # Taken away later: a run stops at that step instead of changing anything.
    session.add(AccessPolicy(workspace_id=co.workspace_id, effect="deny", permission="automations:act",
                             user_id=emp, reason="Paused", created_by=uuid.UUID(co.ids["admin"])))  # fmt: skip
    await session.flush()
    assert not await automation.may_change(session, co.workspace_id, emp)
    assert await automation.may_change(session, co.workspace_id, None)  # API keys: as before
    # and only Admins make automations outside AI tools can start
    mcp = flow("a-mcp", "Post to Dashboard")
    mcp["nodes"][0] |= {"type": "MCP Server Trigger", "config": {"mcpTool": "report"}}
    await save(crm_client, co, "emp", mcp, ok=403)


async def test_one_person_can_be_given_or_blocked_items_without_a_team(crm_client: AsyncClient, co: Company) -> None:
    url = f"/api/v1/access/people/{co.ids['emp2']}/items"
    assert (await crm_client.get(url, headers=co.h("manager2"))).status_code == 403  # Owners and Admins only
    r = await crm_client.put(url, headers=co.h("admin"), json={"give": ["databelt.warehouse"]})
    assert r.status_code == 200, r.text
    items = {i["id"]: i for i in r.json()["items"]}
    # what it needs comes with it, and where each comes from is shown
    assert items["databelt.view"]["has"] and items["databelt.warehouse"]["given"]
    assert items["github.view"]["from_level"] and not items["github.view"]["given"]
    assert {"databelt:read", "warehouse:read"} <= await me(crm_client, co, "emp2")
    why = (await crm_client.get("/api/v1/aegis/explain", headers=co.h("admin"),
                                params={"permission": "warehouse:read", "user_id": co.ids["emp2"]})).json()  # fmt: skip
    assert why["reason"] == "Given to them directly"

    # Blocking an item takes it away whatever a team gives
    t = await team(crm_client, co, "Ops", "lead", "emp2")
    await give(crm_client, co, t, "automations.own", "analytics.view")
    assert {"automations:own", "analytics:read"} <= await me(crm_client, co, "emp2")
    r = await crm_client.put(url, headers=co.h("admin"), json={"give": ["databelt.warehouse"], "block": ["automations.own"]})
    items = {i["id"]: i for i in r.json()["items"]}
    assert items["automations.own"]["teams"] == ["Ops"] and items["automations.own"]["blocked"] and not items["automations.own"]["has"]
    held = await me(crm_client, co, "emp2")
    assert "automations:own" not in held and "analytics:read" in held  # only that one
    assert (await crm_client.put(url, headers=co.h("admin"), json={"give": ["github.view"], "block": ["github.view"]})).status_code == 422
