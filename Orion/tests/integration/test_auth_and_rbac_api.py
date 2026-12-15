"""End-to-end auth and RBAC through both HTTP surfaces.

Acceptance: the Router -> RBAC dependency -> Service -> Repository -> DB path
works; unauthenticated and under-privileged callers are refused; tenancy comes
from the token and cannot be widened by the caller; and no password material
is ever serialised.
"""

from __future__ import annotations

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from shared.auth_rbac.tokens import create_access_token
from shared.db.models.audit import AuditLog
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.runs.service import RunService

pytestmark = pytest.mark.integration


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


# ── health ────────────────────────────────────────────────────────────────


async def test_health_needs_no_auth(crm_client: AsyncClient, belt_client: AsyncClient) -> None:
    for client in (crm_client, belt_client):
        response = await client.get("/health")
        assert response.status_code == 200
        assert response.json()["status"] == "ok"


# ── login ─────────────────────────────────────────────────────────────────


async def test_login_returns_a_usable_token(
    crm_client: AsyncClient, workspace: Workspace, user: User, user_password: str
) -> None:
    response = await crm_client.post(
        "/api/v1/auth/login",
        json={"email": user.email, "password": user_password},
        headers={"X-Workspace-Id": str(workspace.id)},
    )
    assert response.status_code == 200
    body = response.json()
    assert body["token_type"] == "bearer"
    assert body["access_token"]

    me = await crm_client.get("/api/v1/auth/me", headers=_auth(body["access_token"]))
    assert me.status_code == 200
    assert me.json()["email"] == user.email


async def test_login_with_wrong_password_is_401(
    crm_client: AsyncClient, workspace: Workspace, user: User
) -> None:
    response = await crm_client.post(
        "/api/v1/auth/login",
        json={"email": user.email, "password": "not-the-password"},
        headers={"X-Workspace-Id": str(workspace.id)},
    )
    assert response.status_code == 401


async def test_login_for_unknown_user_is_indistinguishable(
    crm_client: AsyncClient, workspace: Workspace, user: User
) -> None:
    """Responses must not let an attacker enumerate registered addresses."""
    unknown = await crm_client.post(
        "/api/v1/auth/login",
        json={"email": "nobody@acme.example.com", "password": "not-the-password"},
        headers={"X-Workspace-Id": str(workspace.id)},
    )
    wrong_password = await crm_client.post(
        "/api/v1/auth/login",
        json={"email": user.email, "password": "not-the-password"},
        headers={"X-Workspace-Id": str(workspace.id)},
    )
    assert unknown.status_code == wrong_password.status_code == 401
    assert unknown.json() == wrong_password.json()


async def test_login_is_scoped_to_the_named_workspace(
    crm_client: AsyncClient, other_workspace: Workspace, user: User, user_password: str
) -> None:
    """Correct credentials, wrong tenant — must not authenticate."""
    response = await crm_client.post(
        "/api/v1/auth/login",
        json={"email": user.email, "password": user_password},
        headers={"X-Workspace-Id": str(other_workspace.id)},
    )
    assert response.status_code == 401


@pytest.fixture
def fresh_login_limits(monkeypatch: pytest.MonkeyPatch) -> None:
    """These tests sign in several times: start from an empty per-IP count."""
    from shared.auth_rbac import rate_limit

    monkeypatch.setattr(rate_limit, "_shared", None)


async def test_login_without_a_workspace_id_finds_the_one_it_opens(
    crm_client: AsyncClient,
    session: AsyncSession,
    workspace: Workspace,
    other_workspace: Workspace,
    fresh_login_limits: None,
) -> None:
    """The sign-in form may leave Workspace ID empty: the credentials say which."""
    from shared.auth_rbac.service import AuthService

    email, password = f"solo-{uuid.uuid4().hex[:8]}@example.com", "correct-horse-battery"
    await AuthService(session, workspace.id).register_user(
        email=email, full_name="Solo", password=password
    )
    # The same address elsewhere, with another password, doesn't make it ambiguous.
    await AuthService(session, other_workspace.id).register_user(
        email=email, full_name="Solo", password="another-password-1"
    )

    ok = await crm_client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert ok.status_code == 200, ok.text
    me = await crm_client.get("/api/v1/auth/me", headers=_auth(ok.json()["access_token"]))
    assert me.json()["workspace_id"] == str(workspace.id)

    other = await crm_client.post(
        "/api/v1/auth/login", json={"email": email, "password": "another-password-1"}
    )
    me = await crm_client.get("/api/v1/auth/me", headers=_auth(other.json()["access_token"]))
    assert me.json()["workspace_id"] == str(other_workspace.id)


async def test_login_without_a_workspace_id_reveals_nothing_and_asks_when_ambiguous(
    crm_client: AsyncClient,
    session: AsyncSession,
    workspace: Workspace,
    other_workspace: Workspace,
    fresh_login_limits: None,
) -> None:
    from shared.auth_rbac.service import AuthService

    email, password = f"twice-{uuid.uuid4().hex[:8]}@example.com", "correct-horse-battery"
    for ws in (workspace, other_workspace):
        await AuthService(session, ws.id).register_user(
            email=email, full_name="Twice", password=password
        )
    nobody = f"nobody-{uuid.uuid4().hex[:8]}@example.com"
    unknown = await crm_client.post(
        "/api/v1/auth/login", json={"email": nobody, "password": "not-the-password"}
    )
    wrong = await crm_client.post(
        "/api/v1/auth/login", json={"email": email, "password": "not-the-password"}
    )
    assert unknown.status_code == wrong.status_code == 401
    assert unknown.json() == wrong.json()

    both = await crm_client.post("/api/v1/auth/login", json={"email": email, "password": password})
    assert both.status_code == 409
    assert "Workspace ID" in both.json()["detail"]
    named = await crm_client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
        headers={"X-Workspace-Id": str(other_workspace.id)},
    )
    assert named.status_code == 200


async def test_password_material_is_never_serialised(
    crm_client: AsyncClient, workspace: Workspace, user: User, user_password: str
) -> None:
    """global_rule 6, at the HTTP boundary."""
    login = await crm_client.post(
        "/api/v1/auth/login",
        json={"email": user.email, "password": user_password},
        headers={"X-Workspace-Id": str(workspace.id)},
    )
    me = await crm_client.get("/api/v1/auth/me", headers=_auth(login.json()["access_token"]))

    for body in (login.text, me.text):
        assert user_password not in body
        assert "hashed_password" not in body
        assert "$2b$" not in body


async def test_registration_is_audited_without_the_password(
    session: AsyncSession, workspace: Workspace, user: User, user_password: str
) -> None:
    result = await session.execute(
        select(AuditLog).where(
            AuditLog.workspace_id == workspace.id,
            AuditLog.action == "user.registered",
        )
    )
    entry = result.scalars().one()
    assert entry.entity_id == user.id
    assert entry.after is not None
    assert entry.after["email"] == user.email
    assert user_password not in repr(entry.after)
    assert "hashed_password" not in entry.after


# ── authentication guards ─────────────────────────────────────────────────


async def test_protected_route_rejects_missing_token(belt_client: AsyncClient) -> None:
    response = await belt_client.get("/api/v1/runs")
    assert response.status_code == 401
    assert response.headers.get("WWW-Authenticate") == "Bearer"


async def test_protected_route_rejects_garbage_token(belt_client: AsyncClient) -> None:
    assert (await belt_client.get("/api/v1/runs", headers=_auth("not.a.token"))).status_code == 401


async def test_token_for_a_deleted_user_is_rejected(belt_client: AsyncClient) -> None:
    """Signature is valid but the subject does not exist — still 401."""
    orphan = create_access_token(user_id=uuid.uuid4(), workspace_id=uuid.uuid4())
    assert (await belt_client.get("/api/v1/runs", headers=_auth(orphan))).status_code == 401


# ── authorisation guards ──────────────────────────────────────────────────


async def test_authenticated_but_unprivileged_caller_is_403(
    belt_client: AsyncClient, token: str
) -> None:
    """`user` holds no roles, so runs:read is missing."""
    response = await belt_client.get("/api/v1/runs", headers=_auth(token))
    assert response.status_code == 403
    assert "runs:read" in response.json()["detail"]


async def test_caller_with_permission_is_allowed(
    belt_client: AsyncClient, privileged_token: str
) -> None:
    response = await belt_client.get("/api/v1/runs", headers=_auth(privileged_token))
    assert response.status_code == 200
    assert response.json() == {"items": [], "total": 0}


async def test_me_lists_the_granted_permissions(
    crm_client: AsyncClient, privileged_token: str
) -> None:
    response = await crm_client.get("/api/v1/auth/me", headers=_auth(privileged_token))
    assert response.status_code == 200
    assert "runs:read" in response.json()["permissions"]


# ── tenancy through the API ───────────────────────────────────────────────


async def test_runs_list_shows_only_the_tokens_workspace(
    belt_client: AsyncClient,
    session: AsyncSession,
    workspace: Workspace,
    other_workspace: Workspace,
    privileged_token: str,
) -> None:
    await RunService(session, workspace.id).create(run_type="mine")
    await RunService(session, other_workspace.id).create(run_type="theirs")

    response = await belt_client.get("/api/v1/runs", headers=_auth(privileged_token))
    assert response.status_code == 200

    body = response.json()
    assert [item["run_type"] for item in body["items"]] == ["mine"]
    # The read schema does not echo tenancy back to the caller.
    assert "workspace_id" not in body["items"][0]


async def test_fetching_another_workspaces_run_is_404_not_403(
    belt_client: AsyncClient,
    session: AsyncSession,
    other_workspace: Workspace,
    privileged_token: str,
) -> None:
    """403 would confirm the id exists; 404 reveals nothing."""
    theirs = await RunService(session, other_workspace.id).create(run_type="theirs")

    response = await belt_client.get(f"/api/v1/runs/{theirs.id}", headers=_auth(privileged_token))
    assert response.status_code == 404


async def test_run_detail_is_readable_within_the_workspace(
    belt_client: AsyncClient,
    session: AsyncSession,
    workspace: Workspace,
    privileged_token: str,
) -> None:
    run = await RunService(session, workspace.id).create(run_type="ingestion")

    response = await belt_client.get(f"/api/v1/runs/{run.id}", headers=_auth(privileged_token))
    assert response.status_code == 200

    body = response.json()
    assert body["id"] == str(run.id)
    assert body["state"] == "QUEUED"
    assert body["attempt"] == 1
