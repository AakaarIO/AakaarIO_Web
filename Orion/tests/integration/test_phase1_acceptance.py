"""Phase 1 acceptance criteria, one test per stated criterion.

Covers the criteria not already proven by the other integration modules:
health payloads, the register/login/refresh flow, the 403-vs-200 protected
route, the exactly-one-audit-row-per-login rule, and workspace-scoped config.
"""

from __future__ import annotations

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from shared.config.workspace import (
    REGISTRY,
    UnknownSettingError,
    WorkspaceConfigService,
)
from shared.db.models.audit import AuditLog
from shared.db.models.user import User
from shared.db.models.workspace import Workspace

pytestmark = pytest.mark.integration


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


# ── criterion: both /health endpoints identify service and port ───────────


async def test_health_identifies_crm_service_and_port(crm_client: AsyncClient) -> None:
    response = await crm_client.get("/health")
    assert response.status_code == 200

    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "crm-api"
    assert body["port"] == 8000


async def test_health_identifies_databelt_service_and_port(belt_client: AsyncClient) -> None:
    response = await belt_client.get("/health")
    assert response.status_code == 200

    body = response.json()
    assert body["status"] == "ok"
    assert body["service"] == "databelt-api"
    assert body["port"] == 8001


# ── criterion: register -> login -> JWT ───────────────────────────────────


async def test_register_then_login_returns_a_jwt(
    crm_client: AsyncClient, workspace: Workspace
) -> None:
    headers = {"X-Workspace-Id": str(workspace.id)}

    registered = await crm_client.post(
        "/api/v1/auth/register",
        json={
            "email": "grace@acme.example.com",
            "full_name": "Grace Hopper",
            "password": "a-long-enough-password",
        },
        headers=headers,
    )
    assert registered.status_code == 201
    assert registered.json()["email"] == "grace@acme.example.com"
    assert "hashed_password" not in registered.text

    logged_in = await crm_client.post(
        "/api/v1/auth/login",
        json={"email": "grace@acme.example.com", "password": "a-long-enough-password"},
        headers=headers,
    )
    assert logged_in.status_code == 200

    body = logged_in.json()
    assert body["token_type"] == "bearer"
    assert body["access_token"] and body["refresh_token"]

    me = await crm_client.get("/api/v1/auth/me", headers=_auth(body["access_token"]))
    assert me.status_code == 200
    assert me.json()["email"] == "grace@acme.example.com"


async def test_registering_the_same_email_twice_is_409(
    crm_client: AsyncClient, workspace: Workspace
) -> None:
    headers = {"X-Workspace-Id": str(workspace.id)}
    payload = {
        "email": "dup@acme.example.com",
        "full_name": "Dup User",
        "password": "a-long-enough-password",
    }
    assert (
        await crm_client.post("/api/v1/auth/register", json=payload, headers=headers)
    ).status_code == 201
    assert (
        await crm_client.post("/api/v1/auth/register", json=payload, headers=headers)
    ).status_code == 409


# ── criterion: refresh ────────────────────────────────────────────────────


async def test_refresh_returns_a_working_access_token(
    crm_client: AsyncClient, workspace: Workspace, user: User, user_password: str
) -> None:
    logged_in = await crm_client.post(
        "/api/v1/auth/login",
        json={"email": user.email, "password": user_password},
        headers={"X-Workspace-Id": str(workspace.id)},
    )
    refresh_token = logged_in.json()["refresh_token"]

    refreshed = await crm_client.post("/api/v1/auth/refresh", json={"refresh_token": refresh_token})
    assert refreshed.status_code == 200

    new_access = refreshed.json()["access_token"]
    me = await crm_client.get("/api/v1/auth/me", headers=_auth(new_access))
    assert me.status_code == 200


async def test_access_token_cannot_be_used_as_a_refresh_token(
    crm_client: AsyncClient, workspace: Workspace, user: User, user_password: str
) -> None:
    """Token types are not interchangeable."""
    logged_in = await crm_client.post(
        "/api/v1/auth/login",
        json={"email": user.email, "password": user_password},
        headers={"X-Workspace-Id": str(workspace.id)},
    )
    access_token = logged_in.json()["access_token"]

    refreshed = await crm_client.post("/api/v1/auth/refresh", json={"refresh_token": access_token})
    assert refreshed.status_code == 401


async def test_refresh_token_cannot_authenticate_directly(
    crm_client: AsyncClient, workspace: Workspace, user: User, user_password: str
) -> None:
    """A stolen refresh token must not be replayable against the API."""
    logged_in = await crm_client.post(
        "/api/v1/auth/login",
        json={"email": user.email, "password": user_password},
        headers={"X-Workspace-Id": str(workspace.id)},
    )
    refresh_token = logged_in.json()["refresh_token"]

    assert (
        await crm_client.get("/api/v1/auth/me", headers=_auth(refresh_token))
    ).status_code == 401


# ── criterion: protected route is 403 without, 200 with ───────────────────


async def test_protected_route_without_permission_then_with(
    belt_client: AsyncClient, unprivileged_token: str, privileged_token: str
) -> None:
    unprivileged = await belt_client.get("/api/v1/runs", headers=_auth(unprivileged_token))
    assert unprivileged.status_code == 403

    privileged = await belt_client.get("/api/v1/runs", headers=_auth(privileged_token))
    assert privileged.status_code == 200


# ── criterion: a login writes exactly one audit row ───────────────────────


async def test_login_writes_exactly_one_audit_row(
    crm_client: AsyncClient,
    session: AsyncSession,
    workspace: Workspace,
    user: User,
    user_password: str,
) -> None:
    async def login_audit_count() -> int:
        result = await session.execute(
            select(func.count())
            .select_from(AuditLog)
            .where(
                AuditLog.workspace_id == workspace.id,
                AuditLog.action == "user.authenticated",
            )
        )
        return int(result.scalar_one())

    assert await login_audit_count() == 0

    response = await crm_client.post(
        "/api/v1/auth/login",
        json={"email": user.email, "password": user_password},
        headers={"X-Workspace-Id": str(workspace.id)},
    )
    assert response.status_code == 200
    assert await login_audit_count() == 1


async def test_failed_login_writes_no_authentication_row(
    crm_client: AsyncClient, session: AsyncSession, workspace: Workspace, user: User
) -> None:
    await crm_client.post(
        "/api/v1/auth/login",
        json={"email": user.email, "password": "wrong-password-here"},
        headers={"X-Workspace-Id": str(workspace.id)},
    )
    result = await session.execute(
        select(func.count())
        .select_from(AuditLog)
        .where(
            AuditLog.workspace_id == workspace.id,
            AuditLog.action == "user.authenticated",
        )
    )
    assert int(result.scalar_one()) == 0


# ── deliverable: workspace-scoped settings resolution ─────────────────────


async def test_setting_falls_back_to_the_registered_default(
    session: AsyncSession, workspace: Workspace
) -> None:
    config = WorkspaceConfigService(session, workspace.id)
    assert await config.get("runs.max_retries") == REGISTRY["runs.max_retries"].default


async def test_workspace_override_wins_over_the_default(
    session: AsyncSession, workspace: Workspace
) -> None:
    config = WorkspaceConfigService(session, workspace.id)
    await config.set("runs.max_retries", 7)
    assert await config.get("runs.max_retries") == 7


async def test_overrides_do_not_leak_between_workspaces(
    session: AsyncSession, workspace: Workspace, other_workspace: Workspace
) -> None:
    await WorkspaceConfigService(session, workspace.id).set("runs.max_retries", 9)

    theirs = WorkspaceConfigService(session, other_workspace.id)
    assert await theirs.get("runs.max_retries") == REGISTRY["runs.max_retries"].default


async def test_setting_twice_updates_rather_than_duplicating(
    session: AsyncSession, workspace: Workspace
) -> None:
    config = WorkspaceConfigService(session, workspace.id)
    await config.set("runs.max_retries", 4)
    await config.set("runs.max_retries", 5)

    assert await config.get("runs.max_retries") == 5
    resolved = await config.resolve_all()
    assert resolved["runs.max_retries"] == 5


async def test_resolve_all_covers_every_registered_key(
    session: AsyncSession, workspace: Workspace
) -> None:
    resolved = await WorkspaceConfigService(session, workspace.id).resolve_all()
    assert set(resolved) == set(REGISTRY)


async def test_unknown_setting_is_rejected_on_read_and_write(
    session: AsyncSession, workspace: Workspace
) -> None:
    """A typo must fail loudly rather than resolve to None."""
    config = WorkspaceConfigService(session, workspace.id)
    with pytest.raises(UnknownSettingError):
        await config.get("nope.not.a.key")
    with pytest.raises(UnknownSettingError):
        await config.set("nope.not.a.key", 1)


async def test_setting_change_is_audited(
    session: AsyncSession, workspace: Workspace, user: User
) -> None:
    config = WorkspaceConfigService(session, workspace.id)
    await config.set("runs.max_retries", 6, actor_id=user.id)

    result = await session.execute(
        select(AuditLog).where(
            AuditLog.workspace_id == workspace.id,
            AuditLog.action == "workspace_setting.updated",
        )
    )
    entry = result.scalars().one()
    assert entry.after == {"key": "runs.max_retries", "value": 6}
    assert entry.actor_id == user.id


# ── deliverable: write_audit() helper ─────────────────────────────────────


async def test_write_audit_helper_records_a_row(
    session: AsyncSession, workspace: Workspace, user: User
) -> None:
    from shared.audit.service import write_audit

    entity_id = uuid.uuid4()
    entry = await write_audit(
        session,
        workspace_id=workspace.id,
        actor=user.id,
        action="thing.happened",
        entity_type="thing",
        entity_id=entity_id,
        before={"state": "old"},
        after={"state": "new", "password": "leaked"},
    )

    assert entry.action == "thing.happened"
    assert entry.entity_id == entity_id
    assert entry.actor_id == user.id
    assert entry.before == {"state": "old"}
    # The helper redacts on the same path as the service.
    assert entry.after is not None
    assert entry.after["password"] != "leaked"
