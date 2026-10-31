"""The streaming router's RBAC gating — the routing/wiring/permission
layer around `workers.cdc_worker.tasks`/`workers.streaming_worker.tasks`,
which are themselves proven (offline, real broker) in
`tests/unit/test_streaming_pipeline.py`.
"""

from __future__ import annotations

import pytest
from httpx import AsyncClient

pytestmark = pytest.mark.integration


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def test_cdc_poll_requires_permission(belt_client: AsyncClient, token: str) -> None:
    response = await belt_client.post(
        "/api/v1/streaming/cdc/poll",
        json={"table_name": "cdc_test_customers", "key_column": "id"},
        headers=_auth(token),
    )
    assert response.status_code == 403


async def test_dlq_replay_requires_permission(belt_client: AsyncClient, token: str) -> None:
    response = await belt_client.post(
        "/api/v1/streaming/dlq/replay",
        json={"dlq_topic": "orders.dlq", "original_topic": "orders"},
        headers=_auth(token),
    )
    assert response.status_code == 403


async def test_dlq_replay_is_limited_to_this_workspaces_topics(belt_client: AsyncClient, session, workspace, user, other_workspace) -> None:
    """SEC-005: replay took any topic name — another workspace's DLQ included."""
    from apps.databelt_api.services.cdc import cdc_topic
    from shared.auth_rbac.permissions import sync_catalog
    from shared.auth_rbac.repository import PermissionRepository, RoleRepository
    from shared.auth_rbac.tokens import create_access_token

    await sync_catalog(session)
    roles = RoleRepository(session, workspace.id)
    role = await roles.create(name="streamer", description="")
    p = await PermissionRepository(session).get_by_code(resource="streaming", action="write")
    await roles.grant_permission(role_id=role.id, permission_id=p.id)
    await roles.assign_to_user(user_id=user.id, role_id=role.id)
    tok = create_access_token(user_id=user.id, workspace_id=workspace.id)
    theirs = cdc_topic(other_workspace.id, "orders")
    r = await belt_client.post("/api/v1/streaming/dlq/replay", json={"dlq_topic": theirs + ".dlq", "original_topic": theirs},
                               headers={"Authorization": f"Bearer {tok}"})
    assert r.status_code == 403, r.text
    mine = cdc_topic(workspace.id, "orders")
    r = await belt_client.post("/api/v1/streaming/dlq/replay", json={"dlq_topic": mine + ".dlq", "original_topic": theirs},
                               headers={"Authorization": f"Bearer {tok}"})
    assert r.status_code == 403  # can't replay your DLQ into someone else's topic either
    r = await belt_client.post("/api/v1/streaming/dlq/replay", json={"dlq_topic": mine + ".dlq", "original_topic": mine},
                               headers={"Authorization": f"Bearer {tok}"})
    assert r.status_code == 200, r.text
