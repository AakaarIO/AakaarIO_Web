"""Webhook subscription CRUD at the real HTTP boundary — the delivery
mechanism itself (retry/backoff/DLQ) is proven infra-free in
`tests/unit/test_webhook_delivery.py`.
"""

from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from shared.auth_rbac.permissions import sync_catalog
from shared.auth_rbac.repository import PermissionRepository, RoleRepository
from shared.auth_rbac.tokens import create_access_token
from shared.db.models.user import User
from shared.db.models.workspace import Workspace

pytestmark = pytest.mark.integration


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
async def webhooks_user(session: AsyncSession, workspace: Workspace, user: User) -> User:
    codes = await sync_catalog(session)
    permission_repo = PermissionRepository(session)
    roles = RoleRepository(session, workspace.id)
    role = await roles.create(name="webhooks-access", description="webhooks read+write")
    for code in codes:
        resource, _, action = code.partition(":")
        if resource != "webhooks":
            continue
        permission = await permission_repo.get_by_code(resource=resource, action=action)
        assert permission is not None
        await roles.grant_permission(role_id=role.id, permission_id=permission.id)
    await roles.assign_to_user(user_id=user.id, role_id=role.id)
    return user


@pytest.fixture
def webhooks_token(webhooks_user: User) -> str:
    return create_access_token(user_id=webhooks_user.id, workspace_id=webhooks_user.workspace_id)


async def test_create_and_list_subscription(belt_client: AsyncClient, webhooks_token: str) -> None:
    created = await belt_client.post(
        "/api/v1/webhooks",
        json={"url": "https://example.com/hook", "event_types": ["deal.won"]},
        headers=_auth(webhooks_token),
    )
    assert created.status_code == 201
    body = created.json()
    assert body["url"] == "https://example.com/hook"
    # Shown exactly once, at creation, so the receiver can verify signatures...
    assert len(body["secret"]) >= 32

    listed = await belt_client.get("/api/v1/webhooks", headers=_auth(webhooks_token))
    assert listed.status_code == 200
    assert any(sub["id"] == body["id"] for sub in listed.json())
    # ...and never returned by a read.
    assert all("secret" not in sub for sub in listed.json())


async def test_webhooks_write_requires_permission(belt_client: AsyncClient, token: str) -> None:
    response = await belt_client.post(
        "/api/v1/webhooks", json={"url": "https://example.com/hook"}, headers=_auth(token)
    )
    assert response.status_code == 403
