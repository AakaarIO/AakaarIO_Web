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
