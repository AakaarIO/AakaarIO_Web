"""Starting passwords: flagged on /me, changed once, other sessions end."""

from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from shared.auth_rbac.service import AuthService
from shared.auth_rbac.tokens import create_access_token
from shared.db.models.workspace import Workspace

pytestmark = pytest.mark.integration


async def test_starting_password_must_be_changed(
    crm_client: AsyncClient, session: AsyncSession, workspace: Workspace
) -> None:
    user = await AuthService(session, workspace.id).register_user(
        email="new@acme.example.com", full_name="New", password="starting-pass-1"
    )
    user.must_change_password = True
    await session.flush()
    old = {
        "Authorization": f"Bearer {create_access_token(user_id=user.id, workspace_id=workspace.id)}"
    }

    me = await crm_client.get("/api/v1/auth/me", headers=old)
    assert me.json()["must_change_password"] is True

    url = "/api/v1/auth/change-password"
    wrong = {"current_password": "nope-nope-1", "new_password": "a-better-password"}
    assert (await crm_client.post(url, json=wrong, headers=old)).status_code == 403
    same = {"current_password": "starting-pass-1", "new_password": "starting-pass-1"}
    assert (await crm_client.post(url, json=same, headers=old)).status_code == 422
    short = {"current_password": "starting-pass-1", "new_password": "short"}
    assert (await crm_client.post(url, json=short, headers=old)).status_code == 422

    ok = {"current_password": "starting-pass-1", "new_password": "a-better-password"}
    r = await crm_client.post(url, json=ok, headers=old)
    assert r.status_code == 200
    new = {"Authorization": f"Bearer {r.json()['access_token']}"}

    assert (await crm_client.get("/api/v1/auth/me", headers=old)).status_code == 401
    me = await crm_client.get("/api/v1/auth/me", headers=new)
    assert me.json()["must_change_password"] is False
    login = await crm_client.post(
        "/api/v1/auth/login",
        json={"email": "new@acme.example.com", "password": "a-better-password"},
        headers={"X-Workspace-Id": str(workspace.id)},
    )
    assert login.status_code == 200
