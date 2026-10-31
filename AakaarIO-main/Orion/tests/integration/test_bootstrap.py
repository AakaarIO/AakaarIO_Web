"""`shared.bootstrap` creates a workspace + admin once and is a no-op after."""

from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from shared.auth_rbac.permissions import CATALOG
from shared.auth_rbac.repository import RoleRepository
from shared.bootstrap import bootstrap

pytestmark = pytest.mark.integration


async def test_bootstrap_is_idempotent_and_grants_everything(
    session: AsyncSession, belt_client: AsyncClient
) -> None:
    kwargs = {
        "workspace_name": "Bootstrap Co",
        "email": "root@bootstrap.test",
        "full_name": "Root",
        "password": "correct-horse-battery",
    }
    first = await bootstrap(session, **kwargs)
    assert first.created_workspace and first.created_user
    assert first.permissions == len(CATALOG)

    second = await bootstrap(session, **kwargs)
    assert not second.created_workspace and not second.created_user
    assert second.workspace_id == first.workspace_id
    assert second.user_id == first.user_id

    codes = await RoleRepository(session, first.workspace_id).permission_codes_for_user(
        first.user_id
    )
    assert codes == frozenset(spec.code for spec in CATALOG)

    # The admin can log in and immediately use the Data Belt API.
    from shared.auth_rbac.tokens import create_access_token

    token = create_access_token(user_id=first.user_id, workspace_id=first.workspace_id)
    response = await belt_client.get(
        "/api/v1/sources", headers={"Authorization": f"Bearer {token}"}
    )
    assert response.status_code == 200
