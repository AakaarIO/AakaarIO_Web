"""The access hierarchy, end to end against PostgreSQL.

Every level is tried against every protected action, then the ways around it:
reaching another manager's people, promoting yourself, removing the last
Owner, using someone else's invitation, and crossing workspaces.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from shared.auth_rbac import levels
from shared.auth_rbac.service import AuthService
from shared.auth_rbac.tokens import create_access_token
from shared.db.models.invite import WorkspaceInvite
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from tests.integration.test_aakaario_integration import _handoff, sso_keys  # noqa: F401

pytestmark = pytest.mark.integration
API = "/api/v1/access"

# who: (level, reports to)
COMPANY = {
    "owner": (levels.OWNER, None),
    "admin": (levels.ADMIN, "owner"),
    "admin2": (levels.ADMIN, "owner"),
    "manager": (levels.MANAGER, "admin"),
    "manager2": (levels.MANAGER, "admin"),
    "lead": (levels.TEAM_LEAD, "manager"),
    "emp": (levels.EMPLOYEE, "lead"),  # two steps below `manager`
    "emp2": (levels.EMPLOYEE, "manager2"),
}


async def _person(session: AsyncSession, ws: Workspace, who: str, level: int) -> User:
    user = await AuthService(session, ws.id).register_user(
        email=f"{who}@{ws.slug}.example.com", full_name=who.title(), password="correct-horse-1"
    )
    await levels.apply_level(session, user, level)
    return user


class Company:
    def __init__(self, ids: dict[str, str], workspace_id: uuid.UUID, domain: str) -> None:
        self.ids, self.workspace_id, self.domain = ids, workspace_id, domain

    def h(self, who: str) -> dict[str, str]:
        token = create_access_token(
            user_id=uuid.UUID(self.ids[who]), workspace_id=self.workspace_id
        )
        return {"Authorization": f"Bearer {token}"}


@pytest.fixture
async def co(session: AsyncSession, workspace: Workspace) -> Company:
    made: dict[str, User] = {}
    for who, (level, boss) in COMPANY.items():
        made[who] = await _person(session, workspace, who, level)
        made[who].manager_id = made[boss].id if boss else None
    await session.flush()
    return Company({k: str(u.id) for k, u in made.items()}, workspace.id, workspace.slug)


# ── every level against every action ──────────────────────────────────────
@pytest.mark.parametrize("who", ["owner", "admin", "manager", "lead", "emp"])
async def test_each_level_reaches_only_its_own_endpoints(
    crm_client: AsyncClient, co: Company, who: str
) -> None:
    level = COMPANY[who][0]
    h = co.h(who)
    needs = {
        ("GET", "/overview"): 1,
        ("GET", "/people"): 3,
        ("GET", "/invites"): 3,
        ("GET", "/audit"): 4,
    }
    for (method, path), minimum in needs.items():
        r = await crm_client.request(method, API + path, headers=h)
        assert r.status_code == (200 if level >= minimum else 403), (who, path, r.text)

    for path in ("deactivate", "reactivate"):
        r = await crm_client.post(f"{API}/people/{co.ids['emp2']}/{path}", headers=h)
        assert r.status_code == (200 if level >= 4 else 403), (who, path)
    r = await crm_client.patch(f"{API}/people/{co.ids['emp2']}", headers=h, json={"level": 2})
    assert r.status_code == (200 if level >= 4 else 403), who


@pytest.mark.parametrize(
    ("who", "can_invite"),
    [
        ("owner", {1, 2, 3, 4, 5}),
        ("admin", {1, 2, 3}),
        ("manager", {1}),
        ("lead", set()),
        ("emp", set()),
    ],
)
async def test_nobody_invites_at_or_above_their_level_except_an_owner(
    crm_client: AsyncClient, co: Company, who: str, can_invite: set[int]
) -> None:
    for level in range(1, 6):
        r = await crm_client.post(
            f"{API}/invites",
            headers=co.h(who),
            json={"email": f"new{level}@example.com", "level": level},
        )
        assert r.status_code == (201 if level in can_invite else 403), (who, level, r.text)


async def test_the_panel_shows_each_level_its_own_sections(
    crm_client: AsyncClient, co: Company
) -> None:
    async def keys(who: str) -> set[str]:
        return set((await crm_client.get(f"{API}/overview", headers=co.h(who))).json())

    base = {"level", "level_name", "workspace", "tasks", "my_tasks", "grantable"}
    assert await keys("emp") == base
    assert await keys("lead") == base
    assert await keys("manager") == base | {"pending_invites", "by_level"}
    admin = base | {"pending_invites", "by_level", "seats", "teams", "recent_changes"}
    assert await keys("admin") == admin and await keys("owner") == admin

    me = (await crm_client.get("/api/v1/auth/me", headers=co.h("manager"))).json()
    assert (me["level"], me["level_name"], me["workspace_name"]) == (3, "Manager", "Acme Corp")
    assert "workspace:admin" not in me["permissions"] and "audit:read" not in me["permissions"]


# ── reach ─────────────────────────────────────────────────────────────────
async def test_a_manager_sees_their_line_and_nobody_elses(
    crm_client: AsyncClient, co: Company
) -> None:
    async def seen(who: str) -> set[str]:
        rows = (await crm_client.get(f"{API}/people", headers=co.h(who))).json()
        return {r["email"].split("@")[0] for r in rows}

    assert await seen("manager") == {"manager", "lead", "emp"}  # at any depth
    assert await seen("manager2") == {"manager2", "emp2"}
    assert await seen("admin") == set(COMPANY)

    # leading a team with other people in it does not widen a manager's reach
    r = await crm_client.post(
        "/api/v1/teams",
        headers=co.h("owner"),
        json={
            "name": "Mixed",
            "members": [
                {"user_id": co.ids["manager"], "role": "lead"},
                {"user_id": co.ids["emp2"]},
            ],
        },
    )
    assert r.status_code == 201, r.text
    assert await seen("manager") == {"manager", "lead", "emp"}

    # nor can they place a new hire under another manager
    r = await crm_client.post(
        f"{API}/invites",
        headers=co.h("manager"),
        json={"email": "x@example.com", "level": 1, "manager_id": co.ids["manager2"]},
    )
    assert r.status_code == 422


async def test_task_counts_follow_reach(crm_client: AsyncClient, co: Company) -> None:
    late = (datetime.now(UTC) - timedelta(days=3)).date().isoformat()
    for who, n in (("emp", 2), ("emp2", 1)):
        for i in range(n):
            r = await crm_client.post(
                "/api/v1/tasks",
                headers=co.h("owner"),
                json={"title": f"{who} {i}", "assigned_to": co.ids[who], "due_date": late},
            )
            assert r.status_code == 201, r.text

    async def overdue(who: str) -> int:
        r = await crm_client.get(f"{API}/overview", headers=co.h(who))
        return r.json()["tasks"]["overdue"]

    assert [await overdue(w) for w in ("owner", "manager", "manager2", "lead", "emp")] == [
        3, 2, 1, 0, 2,
    ]  # fmt: skip
    emp = (await crm_client.get(f"{API}/overview", headers=co.h("emp"))).json()
    assert len(emp["my_tasks"]) == 2


# ── promotion rules ───────────────────────────────────────────────────────
async def test_nobody_promotes_themselves_or_changes_a_peer(
    crm_client: AsyncClient, co: Company
) -> None:
    async def change(who: str, target: str, body: dict) -> int:
        r = await crm_client.patch(f"{API}/people/{co.ids[target]}", headers=co.h(who), json=body)
        return r.status_code

    assert await change("admin", "admin", {"level": 5}) == 403  # yourself
    assert await change("admin", "admin2", {"level": 1}) == 403  # a peer
    assert await change("admin", "owner", {"level": 1}) == 403  # above you
    assert await change("admin", "emp", {"level": 4}) == 403  # up to your own level
    assert await change("admin", "emp", {"level": 3}) == 200
    assert await change("owner", "emp", {"level": 4}) == 200
    assert await change("owner", "emp", {"level": 9}) == 422
    r = await crm_client.post(f"{API}/people/{co.ids['admin2']}/deactivate", headers=co.h("admin"))
    assert r.status_code == 403


async def test_level_and_permissions_change_together(
    crm_client: AsyncClient, belt_client: AsyncClient, co: Company
) -> None:
    def url(who: str) -> str:
        return f"{API}/people/{co.ids[who]}"

    assert (await crm_client.get(f"{API}/audit", headers=co.h("admin2"))).status_code == 200
    r = await crm_client.patch(url("admin2"), headers=co.h("owner"), json={"level": 1})
    assert r.status_code == 200 and r.json()["level_name"] == "Employee"
    # their existing session loses admin rights at once, in both services
    assert (await crm_client.get(f"{API}/audit", headers=co.h("admin2"))).status_code == 403
    r = await belt_client.get("/api/v1/workspace/audit", headers=co.h("admin2"))
    assert r.status_code == 403
    assert (await crm_client.get("/api/v1/tasks", headers=co.h("admin2"))).status_code == 200


async def test_the_older_roles_screen_cannot_bypass_the_hierarchy(
    belt_client: AsyncClient, co: Company
) -> None:
    roles = (await belt_client.get("/api/v1/workspace/roles", headers=co.h("admin"))).json()
    by_name = {r["name"]: r["id"] for r in roles}

    async def put(who: str, target: str, names: list[str]) -> int:
        r = await belt_client.put(
            f"/api/v1/workspace/members/{co.ids[target]}/roles",
            headers=co.h(who),
            json={"role_ids": [by_name[n] for n in names]},
        )
        return r.status_code

    assert await put("admin", "owner", []) == 403
    assert await put("admin", "admin2", []) == 403
    assert await put("admin", "emp", ["admin"]) == 409  # no admin rights without the level
    assert await put("owner", "admin", []) == 409  # nor the level without the rights
    r = await belt_client.patch("/api/v1/workspace", headers=co.h("admin"), json={"name": "Taken"})
    assert r.status_code == 403


async def test_reporting_lines_always_point_upwards(crm_client: AsyncClient, co: Company) -> None:
    async def patch(who: str, body: dict) -> tuple[int, dict]:
        r = await crm_client.patch(f"{API}/people/{co.ids[who]}", headers=co.h("owner"), json=body)
        return r.status_code, r.json()

    assert (await patch("manager", {"manager_id": co.ids["emp"]}))[0] == 422  # would be a loop
    assert (await patch("manager", {"manager_id": co.ids["manager2"]}))[0] == 422  # same level
    assert (await patch("manager", {"manager_id": co.ids["manager"]}))[0] == 422  # themselves
    # demoting a manager hands a report who is no longer below them to their own boss
    status, _ = await patch("manager", {"level": 2})
    assert status == 200
    rows = (await crm_client.get(f"{API}/people", headers=co.h("owner"))).json()
    boss = {r["email"].split("@")[0]: r["manager_id"] for r in rows}
    assert boss["lead"] == co.ids["admin"]
    assert boss["emp"] == co.ids["lead"]


async def test_a_promotion_to_the_bosss_level_keeps_them_in_the_line(
    crm_client: AsyncClient, co: Company
) -> None:
    """emp reports to lead. Made a Team Lead too, they move up to lead's
    manager instead of reporting to nobody, so that manager still sees them,
    also after being made an Employee again."""

    async def change(level: int) -> None:
        r = await crm_client.patch(
            f"{API}/people/{co.ids['emp']}", headers=co.h("owner"), json={"level": level}
        )
        assert r.status_code == 200, r.text

    async def emp_boss() -> str | None:
        rows = (await crm_client.get(f"{API}/people", headers=co.h("owner"))).json()
        return next(r["manager_id"] for r in rows if r["id"] == co.ids["emp"])

    await change(2)
    assert await emp_boss() == co.ids["manager"]
    await change(1)
    assert await emp_boss() == co.ids["manager"]
    seen = (await crm_client.get(f"{API}/people", headers=co.h("manager"))).json()
    assert co.ids["emp"] in {r["id"] for r in seen}


# ── owners and deactivation ───────────────────────────────────────────────
async def test_there_is_always_an_owner(crm_client: AsyncClient, co: Company) -> None:
    url, h = f"{API}/people/{co.ids['owner']}", co.h("owner")
    assert (await crm_client.patch(url, headers=h, json={"level": 4})).status_code == 409
    assert (await crm_client.post(f"{url}/deactivate", headers=h)).status_code == 409
    r = await crm_client.patch(f"{API}/people/{co.ids['admin']}", headers=h, json={"level": 5})
    assert r.status_code == 200
    assert (await crm_client.patch(url, headers=h, json={"level": 4})).status_code == 200


async def test_deactivating_ends_every_session(crm_client: AsyncClient, co: Company) -> None:
    emp = co.h("emp")
    assert (await crm_client.get(f"{API}/overview", headers=emp)).status_code == 200
    url = f"{API}/people/{co.ids['emp']}"
    assert (await crm_client.post(f"{url}/deactivate", headers=co.h("admin"))).status_code == 200
    assert (await crm_client.get(f"{API}/overview", headers=emp)).status_code == 401
    assert (await crm_client.post(f"{url}/reactivate", headers=co.h("admin"))).status_code == 200
    assert (await crm_client.get(f"{API}/overview", headers=emp)).status_code == 401  # old session


async def test_another_workspace_is_out_of_reach(
    crm_client: AsyncClient, session: AsyncSession, co: Company, other_workspace: Workspace
) -> None:
    spy = await _person(session, other_workspace, "spy", levels.OWNER)
    token = create_access_token(user_id=spy.id, workspace_id=other_workspace.id)
    h = {"Authorization": f"Bearer {token}"}
    target = co.ids["emp"]
    r = await crm_client.patch(f"{API}/people/{target}", headers=h, json={"level": 5})
    assert r.status_code == 404
    r = await crm_client.post(f"{API}/people/{target}/deactivate", headers=h)
    assert r.status_code == 404
    assert len((await crm_client.get(f"{API}/people", headers=h)).json()) == 1
    r = await crm_client.patch(
        f"{API}/people/{spy.id}", headers=h, json={"manager_id": co.ids["owner"]}
    )
    assert r.status_code == 422


# ── invitations ───────────────────────────────────────────────────────────
async def _invite(c: AsyncClient, co: Company, who: str = "manager", **over: object) -> dict:
    body = {"email": "Nia@Example.com", "level": 1, **over}
    r = await c.post(f"{API}/invites", headers=co.h(who), json=body)
    assert r.status_code == 201, r.text
    return r.json()


async def _join(
    c: AsyncClient,
    key: Ed25519PrivateKey,
    email: str,
    invite: str | None = None,
    uid: str | None = None,
    plan: str = "member",
):  # type: ignore[no-untyped-def]
    token = _handoff(key, uid=uid or str(uuid.uuid4()), email=email, plan=plan)
    return await c.post("/api/v1/auth/sso/aakaario", json={"token": token, "invite": invite})


async def test_an_invited_employee_joins_the_company_without_their_own_plan(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,
    sso_keys: Ed25519PrivateKey,  # noqa: F811
) -> None:
    uid = str(uuid.uuid4())
    # no plan, no invitation: refused, as before
    assert (await _join(crm_client, sso_keys, "nia@example.com", uid=uid)).status_code == 402

    link = (await _invite(crm_client, co))["token"]
    stored = (await session.execute(select(WorkspaceInvite))).scalars().one()
    assert link not in stored.token_hash  # only a hash is kept
    seen = await crm_client.post(f"{API}/invites/preview", json={"token": link})
    assert seen.json()["workspace"] == "Acme Corp" and seen.json()["level_name"] == "Employee"

    r = await _join(crm_client, sso_keys, "nia@example.com", link, uid)
    assert r.status_code == 200, r.text
    h = {"Authorization": f"Bearer {r.json()['access_token']}"}
    me = (await crm_client.get("/api/v1/auth/me", headers=h)).json()
    assert me["workspace_id"] == str(co.workspace_id) and me["level"] == 1

    # they land in the line of the manager who invited them
    rows = (await crm_client.get(f"{API}/people", headers=co.h("manager"))).json()
    nia = next(p for p in rows if p["email"] == "nia@example.com")
    assert nia["manager_id"] == co.ids["manager"]

    # signing in again needs no link; the link itself is spent
    again = await _join(crm_client, sso_keys, "nia@example.com", uid=uid)
    assert again.status_code == 200 and again.json()["workspace_id"] == str(co.workspace_id)
    assert (await _join(crm_client, sso_keys, "nia@example.com", link)).status_code == 409


async def test_a_link_only_works_for_the_invited_address(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,
    sso_keys: Ed25519PrivateKey,  # noqa: F811
) -> None:
    invite = await _invite(crm_client, co)
    r = await _join(crm_client, sso_keys, "mallory@example.com", invite["token"])
    assert r.status_code == 409
    # renewing kills the old link
    url = f"{API}/invites/{invite['id']}"
    fresh = (await crm_client.post(f"{url}/renew", headers=co.h("manager"))).json()["token"]
    assert (
        await _join(crm_client, sso_keys, "nia@example.com", invite["token"])
    ).status_code == 409
    # an expired link is dead
    await session.execute(
        update(WorkspaceInvite).values(expires_at=datetime.now(UTC) - timedelta(minutes=1))
    )
    assert (await _join(crm_client, sso_keys, "nia@example.com", fresh)).status_code == 409
    assert (
        await crm_client.post(f"{API}/invites/preview", json={"token": fresh})
    ).status_code == 404


async def test_an_invitation_dies_with_its_senders_access(
    crm_client: AsyncClient,
    co: Company,
    sso_keys: Ed25519PrivateKey,  # noqa: F811
) -> None:
    link = (await _invite(crm_client, co, "admin", level=3))["token"]
    r = await crm_client.patch(
        f"{API}/people/{co.ids['admin']}", headers=co.h("owner"), json={"level": 3}
    )
    assert r.status_code == 200
    assert (await _join(crm_client, sso_keys, "nia@example.com", link)).status_code == 409


async def test_managers_only_touch_their_own_invitations(
    crm_client: AsyncClient, co: Company
) -> None:
    invite = await _invite(crm_client, co, "manager")
    dup = await crm_client.post(
        f"{API}/invites", headers=co.h("admin"), json={"email": "nia@example.com", "level": 1}
    )
    assert dup.status_code == 409
    url = f"{API}/invites/{invite['id']}"
    assert (await crm_client.get(f"{API}/invites", headers=co.h("manager2"))).json() == []
    assert (await crm_client.delete(url, headers=co.h("manager2"))).status_code == 404
    listed = (await crm_client.get(f"{API}/invites", headers=co.h("admin"))).json()
    assert len(listed) == 1 and "token" not in listed[0]
    assert (await crm_client.delete(url, headers=co.h("admin"))).status_code == 204


async def test_seats_are_enforced_when_joining(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,
    workspace: Workspace,
    sso_keys: Ed25519PrivateKey,  # noqa: F811
) -> None:
    link = (await _invite(crm_client, co))["token"]
    workspace.plan, workspace.entitlements = "orion_basic", {"max_users": len(COMPANY)}
    await session.flush()
    assert (await _join(crm_client, sso_keys, "nia@example.com", link)).status_code == 409
    r = await crm_client.post(
        f"{API}/invites", headers=co.h("owner"), json={"email": "z@example.com", "level": 1}
    )
    assert r.status_code == 402


async def test_plan_holder_owns_their_workspace_and_can_switch_to_the_company(
    crm_client: AsyncClient,
    co: Company,
    sso_keys: Ed25519PrivateKey,  # noqa: F811
) -> None:
    uid = str(uuid.uuid4())
    own = (await _join(crm_client, sso_keys, "nia@example.com", uid=uid, plan="premium")).json()
    h = {"Authorization": f"Bearer {own['access_token']}"}
    me = (await crm_client.get("/api/v1/auth/me", headers=h)).json()
    assert me["level"] == 5 and me["workspace_id"] != str(co.workspace_id)
    # the account that holds the plan can't be demoted, even with a second owner
    r = await crm_client.patch(f"{API}/people/{me['user_id']}", headers=h, json={"level": 1})
    assert r.status_code == 409

    target = {"workspace_id": str(co.workspace_id)}
    r = await crm_client.post("/api/v1/auth/switch", headers=h, json=target)
    assert r.status_code == 404  # not a member yet
    link = (await _invite(crm_client, co))["token"]
    r = await _join(crm_client, sso_keys, "nia@example.com", link, uid, "premium")
    assert r.status_code == 200
    mine = (await crm_client.get("/api/v1/auth/workspaces", headers=h)).json()
    assert {(w["level_name"], w["current"]) for w in mine} == {("Owner", True), ("Employee", False)}
    pair = (await crm_client.post("/api/v1/auth/switch", headers=h, json=target)).json()
    h2 = {"Authorization": f"Bearer {pair['access_token']}"}
    assert (await crm_client.get("/api/v1/auth/me", headers=h2)).json()["level"] == 1


# ── removing someone for good ─────────────────────────────────────────────
async def test_removing_someone_takes_them_out_of_the_company_for_good(
    crm_client: AsyncClient, co: Company, session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    from apps.crm_api.models.task import Task
    from apps.crm_api.models.team import Team, TeamMember
    from shared.notifications import account_mail, templates

    goodbyes: list[dict[str, object]] = []

    async def fake_farewell(**kw: object) -> bool:
        goodbyes.append(kw)
        return True

    monkeypatch.setattr(account_mail, "send_farewell", fake_farewell)

    lead, emp = uuid.UUID(co.ids["lead"]), uuid.UUID(co.ids["emp"])
    team = Team(workspace_id=co.workspace_id, name="Removal")
    session.add(team)
    await session.flush()
    session.add(TeamMember(workspace_id=co.workspace_id, team_id=team.id, user_id=lead))
    task = Task(workspace_id=co.workspace_id, title="Left behind", assigned_to=lead)
    session.add(task)
    await session.flush()
    task_id = task.id

    url = f"{API}/people/{co.ids['lead']}"
    # Only Admins and Owners, never yourself, never across companies' levels.
    assert (await crm_client.delete(url, headers=co.h("manager"))).status_code == 403
    assert (await crm_client.delete(url, headers=co.h("lead"))).status_code == 403
    mine = f"{API}/people/{co.ids['admin']}"
    assert (await crm_client.delete(mine, headers=co.h("admin"))).status_code == 409
    peer = f"{API}/people/{co.ids['admin2']}"
    assert (await crm_client.delete(peer, headers=co.h("admin"))).status_code == 403

    was = co.h("lead")
    assert (await crm_client.get(f"{API}/overview", headers=was)).status_code == 200
    r = await crm_client.delete(url, headers=co.h("admin"))
    assert r.status_code == 200, r.text
    assert r.json() == {"removed": True, "name": "Lead", "unassigned_tasks": 1}

    # One goodbye, to them, and only for the removal that went through.
    assert len(goodbyes) == 1
    assert goodbyes[0]["to"] == f"lead@{co.domain}.example.com" and goodbyes[0]["name"] == "Lead"
    mail = templates.farewell(
        name="Lead <b>", workspace="Acme & Co", closed_at=goodbyes[0]["closed_at"]  # type: ignore[arg-type]
    )
    assert "Acme & Co" in mail.subject and "Goodbye for now, Lead." in mail.text
    assert "every success" in mail.text and "Acme &amp; Co" in mail.html

    # Gone from the list, signed out, and a second try finds nobody.
    seen = (await crm_client.get(f"{API}/people", headers=co.h("owner"))).json()
    assert co.ids["lead"] not in {p["id"] for p in seen}
    assert (await crm_client.get(f"{API}/overview", headers=was)).status_code == 401
    assert (await crm_client.delete(url, headers=co.h("admin"))).status_code == 404

    session.expire_all()
    # Their report moved up the line; their task stays, with nobody on it.
    assert (await session.get(User, emp)).manager_id == uuid.UUID(co.ids["manager"])
    assert (await session.get(Task, task_id)).assigned_to is None
    left = await session.execute(select(TeamMember).where(TeamMember.user_id == lead))
    assert left.first() is None

    log = (await crm_client.get(f"{API}/audit", headers=co.h("owner"))).json()
    rows = log["items"] if isinstance(log, dict) else log
    assert any(x["action"] == "access.removed" and x["before"]["name"] == "Lead" for x in rows)


async def test_the_last_owner_cannot_be_removed(crm_client: AsyncClient, co: Company) -> None:
    h = co.h("owner")
    r = await crm_client.patch(f"{API}/people/{co.ids['admin']}", headers=h, json={"level": 5})
    assert r.status_code == 200
    # Two owners: one may remove the other, and then nobody can remove the last.
    assert (
        await crm_client.delete(f"{API}/people/{co.ids['admin']}", headers=h)
    ).status_code == 200
    last = await crm_client.delete(f"{API}/people/{co.ids['owner']}", headers=h)
    assert last.status_code == 409
