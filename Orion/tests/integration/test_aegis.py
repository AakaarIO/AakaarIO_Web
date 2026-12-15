"""ORION AEGIS end to end: departments, explicit deny, JIT grants, agents.

Each test tries the boundary from the wrong side too: self-service changes,
granting more than you hold, agents above their owner, other workspaces.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.team import Team, TeamMember
from shared.auth_rbac import levels
from shared.auth_rbac.service import AuthService
from shared.auth_rbac.tokens import create_access_token
from shared.db.models.aegis import AccessPolicy
from shared.db.models.user import User
from shared.db.models.workspace import Workspace

pytestmark = pytest.mark.integration
API = "/api/v1/aegis"
PEOPLE = {
    "owner": levels.OWNER,
    "admin": levels.ADMIN,
    "manager": levels.MANAGER,
    "lead": levels.TEAM_LEAD,
    "emp": levels.EMPLOYEE,
}


class Org:
    def __init__(self, ws: uuid.UUID, ids: dict[str, str]) -> None:
        self.ws, self.ids = ws, ids

    def h(self, who: str) -> dict[str, str]:
        tok = create_access_token(user_id=uuid.UUID(self.ids[who]), workspace_id=self.ws)
        return {"Authorization": f"Bearer {tok}"}


async def _people(session: AsyncSession, ws: Workspace) -> dict[str, User]:
    made = {}
    for who, level in PEOPLE.items():
        user = await AuthService(session, ws.id).register_user(
            email=f"{who}@{ws.slug}.example.com", full_name=who.title(), password="correct-horse-1"
        )
        await levels.apply_level(session, user, level)
        made[who] = user
    await session.flush()
    return made


@pytest.fixture
async def org(session: AsyncSession, workspace: Workspace) -> Org:
    made = await _people(session, workspace)
    return Org(workspace.id, {k: str(u.id) for k, u in made.items()})


async def test_levels_reach_aegis_read_and_write(crm_client: AsyncClient, org: Org) -> None:
    for who, code in {"owner": 200, "admin": 200, "manager": 200, "lead": 403, "emp": 403}.items():
        r = await crm_client.get(f"{API}/overview", headers=org.h(who))
        assert r.status_code == code, who
    r = await crm_client.post(
        f"{API}/departments", json={"name": "Sales"}, headers=org.h("manager")
    )
    assert r.status_code == 403
    r = await crm_client.get(f"{API}/matrix", headers=org.h("manager"))
    row = next(x for x in r.json()["rows"] if x["permission"] == "aegis:write")
    assert row["levels"] == {
        "Owner": True,
        "Admin": True,
        "Manager": False,
        "Team Lead": False,
        "Employee": False,
    }


async def test_department_scope_widens_manager_reach(
    crm_client: AsyncClient, session: AsyncSession, org: Org, workspace: Workspace
) -> None:
    r = await crm_client.post(
        f"{API}/departments", json={"name": "Engineering"}, headers=org.h("owner")
    )
    dept = r.json()["id"]
    # only Manager level or above can manage a department
    r = await crm_client.put(
        f"{API}/departments/{dept}/managers",
        json={"user_ids": [org.ids["lead"]]},
        headers=org.h("owner"),
    )
    assert r.status_code == 422
    r = await crm_client.put(
        f"{API}/departments/{dept}/managers",
        json={"user_ids": [org.ids["manager"]]},
        headers=org.h("owner"),
    )
    assert r.status_code == 200

    team = Team(workspace_id=workspace.id, name="Platform")
    session.add(team)
    await session.flush()
    session.add(
        TeamMember(workspace_id=workspace.id, team_id=team.id, user_id=uuid.UUID(org.ids["emp"]))
    )
    await session.flush()

    people = await crm_client.get("/api/v1/access/people", headers=org.h("manager"))
    assert org.ids["emp"] not in {p["id"] for p in people.json()}

    r = await crm_client.put(
        f"{API}/teams/{team.id}/department", json={"department_id": dept}, headers=org.h("manager")
    )
    assert r.status_code == 403  # a manager can't pull in an unassigned team
    r = await crm_client.put(
        f"{API}/teams/{team.id}/department", json={"department_id": dept}, headers=org.h("admin")
    )
    assert r.status_code == 200

    people = await crm_client.get("/api/v1/access/people", headers=org.h("manager"))
    assert org.ids["emp"] in {p["id"] for p in people.json()}
    ov = (await crm_client.get(f"{API}/overview", headers=org.h("manager"))).json()
    assert ov["departments"][0]["teams"][0]["name"] == "Platform"


async def test_explicit_deny_wins_and_is_bounded(crm_client: AsyncClient, org: Org) -> None:
    assert (await crm_client.get("/api/v1/leads", headers=org.h("emp"))).status_code == 200
    body = {
        "effect": "deny",
        "permission": "leads:*",
        "user_id": org.ids["emp"],
        "reason": "offboarding",
    }
    # nobody below Admin, and nobody on themselves or someone at or above them
    assert (
        await crm_client.post(f"{API}/policies", json=body, headers=org.h("manager"))
    ).status_code == 403
    self_body = {**body, "user_id": org.ids["admin"]}
    assert (
        await crm_client.post(f"{API}/policies", json=self_body, headers=org.h("admin"))
    ).status_code == 403
    up_body = {**body, "user_id": org.ids["owner"]}
    assert (
        await crm_client.post(f"{API}/policies", json=up_body, headers=org.h("admin"))
    ).status_code == 403

    r = await crm_client.post(f"{API}/policies", json=body, headers=org.h("admin"))
    assert r.status_code == 201
    policy = r.json()["id"]
    assert (await crm_client.get("/api/v1/leads", headers=org.h("emp"))).status_code == 403
    why = await crm_client.get(
        f"{API}/explain",
        params={"permission": "leads:read", "user_id": org.ids["emp"]},
        headers=org.h("admin"),
    )
    assert why.json()["allowed"] is False and "deny" in why.json()["reason"]

    await crm_client.post(f"{API}/policies/{policy}/revoke", headers=org.h("admin"))
    assert (await crm_client.get("/api/v1/leads", headers=org.h("emp"))).status_code == 200


async def test_jit_grant_must_expire_and_be_held_by_granter(
    crm_client: AsyncClient, session: AsyncSession, org: Org
) -> None:
    base = {
        "effect": "allow",
        "permission": "pipelines:read",
        "user_id": org.ids["emp"],
        "reason": "incident",
    }
    assert (
        await crm_client.post(f"{API}/policies", json=base, headers=org.h("admin"))
    ).status_code == 422

    r = await crm_client.post(f"{API}/policies", json={**base, "hours": 2}, headers=org.h("admin"))
    assert r.status_code == 201
    why = await crm_client.get(
        f"{API}/explain",
        params={"permission": "pipelines:read", "user_id": org.ids["emp"]},
        headers=org.h("admin"),
    )
    assert why.json()["allowed"] is True

    # expiry ends it, with no new token
    await session.execute(
        update(AccessPolicy)
        .where(AccessPolicy.id == uuid.UUID(r.json()["id"]))
        .values(expires_at=datetime.now(UTC) - timedelta(minutes=1))
    )
    why = await crm_client.get(
        f"{API}/explain",
        params={"permission": "pipelines:read", "user_id": org.ids["emp"]},
        headers=org.h("admin"),
    )
    assert why.json()["allowed"] is False

    unknown = {**base, "permission": "nope:read", "hours": 1}
    assert (
        await crm_client.post(f"{API}/policies", json=unknown, headers=org.h("admin"))
    ).status_code == 422


async def test_agents_never_exceed_their_owner(
    crm_client: AsyncClient, session: AsyncSession, org: Org
) -> None:
    r = await crm_client.post(
        f"{API}/agents",
        json={
            "name": "nova-writer",
            "capabilities": ["read", "generate"],
            "permissions": ["workspace:admin"],
        },
        headers=org.h("admin"),
    )
    assert r.status_code == 403
    r = await crm_client.post(
        f"{API}/agents",
        json={"name": "nova-writer", "capabilities": ["read", "fly"], "permissions": []},
        headers=org.h("admin"),
    )
    assert r.status_code == 422
    r = await crm_client.post(
        f"{API}/agents",
        json={
            "name": "nova-writer",
            "capabilities": ["read", "generate"],
            "permissions": ["leads:read", "deals:read"],
        },
        headers=org.h("admin"),
    )
    assert r.status_code == 201
    agent = r.json()
    assert agent["effective_permissions"] == ["deals:read", "leads:read"]

    # a deny on the agent narrows it; the owner losing access stops it entirely
    await crm_client.post(
        f"{API}/policies",
        json={
            "effect": "deny",
            "permission": "deals:read",
            "agent_id": agent["id"],
            "reason": "scope",
        },
        headers=org.h("owner"),
    )
    listed = (await crm_client.get(f"{API}/agents", headers=org.h("admin"))).json()
    assert listed[0]["effective_permissions"] == ["leads:read"]

    await session.execute(
        update(User).where(User.id == uuid.UUID(org.ids["admin"])).values(is_active=False)
    )
    listed = (await crm_client.get(f"{API}/agents", headers=org.h("owner"))).json()
    assert listed[0]["effective_permissions"] == []

    assert (
        await crm_client.post(f"{API}/agents/{agent['id']}/revoke", headers=org.h("manager"))
    ).status_code == 403
    r = await crm_client.post(f"{API}/agents/{agent['id']}/revoke", headers=org.h("owner"))
    assert r.json()["is_active"] is False


async def test_nothing_crosses_workspaces(
    crm_client: AsyncClient, session: AsyncSession, org: Org, other_workspace: Workspace
) -> None:
    other = await _people(session, other_workspace)
    spy = Org(other_workspace.id, {k: str(u.id) for k, u in other.items()})
    dept = (
        await crm_client.post(
            f"{API}/departments", json={"name": "Finance"}, headers=org.h("owner")
        )
    ).json()["id"]
    assert (
        await crm_client.patch(
            f"{API}/departments/{dept}", json={"name": "x"}, headers=spy.h("owner")
        )
    ).status_code == 404
    body = {"effect": "deny", "permission": "*", "user_id": org.ids["emp"], "reason": "attack"}
    assert (
        await crm_client.post(f"{API}/policies", json=body, headers=spy.h("owner"))
    ).status_code == 404
    assert (await crm_client.get(f"{API}/overview", headers=spy.h("owner"))).json()[
        "departments"
    ] == []
