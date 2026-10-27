"""Task CRUD and completion.

Acceptance: full CRUD including filters; completing a task is the
`task.completed` transition Phase 3's automation engine will hook.
"""

from __future__ import annotations

import pytest
from httpx import AsyncClient

pytestmark = pytest.mark.integration


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def test_task_full_crud(crm_client: AsyncClient, crm_token: str) -> None:
    created = await crm_client.post(
        "/api/v1/tasks",
        json={"title": "Follow up", "description": "Call the prospect"},
        headers=_auth(crm_token),
    )
    assert created.status_code == 201
    task_id = created.json()["id"]
    assert created.json()["status"] == "OPEN"

    updated = await crm_client.patch(
        f"/api/v1/tasks/{task_id}", json={"title": "Follow up urgently"}, headers=_auth(crm_token)
    )
    assert updated.status_code == 200
    assert updated.json()["title"] == "Follow up urgently"

    deleted = await crm_client.delete(f"/api/v1/tasks/{task_id}", headers=_auth(crm_token))
    assert deleted.status_code == 204


async def test_task_complete_transition(crm_client: AsyncClient, crm_token: str) -> None:
    created = await crm_client.post(
        "/api/v1/tasks", json={"title": "Ship it"}, headers=_auth(crm_token)
    )
    task_id = created.json()["id"]

    completed = await crm_client.post(f"/api/v1/tasks/{task_id}/complete", headers=_auth(crm_token))
    assert completed.status_code == 200
    body = completed.json()
    assert body["status"] == "COMPLETED"
    assert body["completed_at"] is not None


async def test_task_list_filters_by_status(crm_client: AsyncClient, crm_token: str) -> None:
    open_task = await crm_client.post(
        "/api/v1/tasks", json={"title": "Open one"}, headers=_auth(crm_token)
    )
    done_task = await crm_client.post(
        "/api/v1/tasks", json={"title": "Done one"}, headers=_auth(crm_token)
    )
    await crm_client.post(
        f"/api/v1/tasks/{done_task.json()['id']}/complete", headers=_auth(crm_token)
    )

    response = await crm_client.get(
        "/api/v1/tasks", params={"status": "OPEN"}, headers=_auth(crm_token)
    )
    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 1
    assert body["items"][0]["id"] == open_task.json()["id"]


async def test_task_write_requires_permission(crm_client: AsyncClient, token: str) -> None:
    response = await crm_client.post(
        "/api/v1/tasks", json={"title": "Should Fail"}, headers=_auth(token)
    )
    assert response.status_code == 403
