"""Phase 9's API-key acceptance criterion, at the real HTTP boundary: a
READ-scoped key gets 403 on a write request; an ADMIN-scoped key succeeds.
`shared.auth_rbac.api_key_dependencies`'s scope-hierarchy logic itself is
proven infra-free in `tests/unit/test_api_key_scope.py`; this proves the
real create-a-key -> authenticate-with-it -> enforce-its-scope path, which
needs Postgres.
"""

from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from shared.auth_rbac.api_key_service import ApiKeyService
from shared.db.models.api_key import ApiKeyScope
from shared.db.models.workspace import Workspace

pytestmark = pytest.mark.integration


async def _create_key(session: AsyncSession, workspace: Workspace, scope: ApiKeyScope) -> str:
    created = await ApiKeyService(session, workspace.id).create(
        name=f"{scope.value} key", scope=scope, actor_id=None
    )
    await session.commit()
    return created.plaintext_key


async def test_read_scoped_key_gets_403_on_write_request(
    session: AsyncSession, workspace: Workspace, belt_client: AsyncClient
) -> None:
    key = await _create_key(session, workspace, ApiKeyScope.READ)
    response = await belt_client.post(
        "/api/v1/external/echo", json={"a": 1}, headers={"X-API-Key": key}
    )
    assert response.status_code == 403


async def test_admin_scoped_key_succeeds_on_write_request(
    session: AsyncSession, workspace: Workspace, belt_client: AsyncClient
) -> None:
    key = await _create_key(session, workspace, ApiKeyScope.ADMIN)
    response = await belt_client.post(
        "/api/v1/external/echo", json={"a": 1}, headers={"X-API-Key": key}
    )
    assert response.status_code == 200
    assert response.json() == {"echoed": {"a": 1}}


async def test_read_scoped_key_succeeds_on_read_request(
    session: AsyncSession, workspace: Workspace, belt_client: AsyncClient
) -> None:
    key = await _create_key(session, workspace, ApiKeyScope.READ)
    response = await belt_client.get("/api/v1/external/ping", headers={"X-API-Key": key})
    assert response.status_code == 200


async def test_invalid_key_is_401(belt_client: AsyncClient) -> None:
    response = await belt_client.get(
        "/api/v1/external/ping", headers={"X-API-Key": "not-a-real-key"}
    )
    assert response.status_code == 401


async def test_revoked_key_is_401(
    session: AsyncSession, workspace: Workspace, belt_client: AsyncClient
) -> None:
    created = await ApiKeyService(session, workspace.id).create(
        name="revoke-me", scope=ApiKeyScope.ADMIN, actor_id=None
    )
    await session.commit()
    await ApiKeyService(session, workspace.id).revoke(created.row.id, actor_id=None)
    await session.commit()

    response = await belt_client.get(
        "/api/v1/external/ping", headers={"X-API-Key": created.plaintext_key}
    )
    assert response.status_code == 401
