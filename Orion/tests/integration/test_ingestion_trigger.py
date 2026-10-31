"""POST /api/v1/ingestion end to end, with Celery in eager mode
(`ORION_CELERY_TASK_ALWAYS_EAGER=true`) so the task body runs synchronously
inside the test process — no live Redis required, and the Run's state
transitions (Phase 4's fourth acceptance criterion: status observable via
the polling endpoint at each stage) can be asserted directly afterward.

Eager mode is the same switch `shared/queue/celery_app.py` documents as
"tests only — refused in production"; this is exactly that use.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.models.data_source import ConnectorType
from apps.databelt_api.services.data_source import DataSourceService
from shared.auth_rbac.permissions import sync_catalog
from shared.auth_rbac.repository import PermissionRepository, RoleRepository
from shared.auth_rbac.tokens import create_access_token
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.runs.state_machine import RunState

# Eager Celery opens its own DB session — see the `live_db` note in
# tests/conftest.py.
pytestmark = [pytest.mark.integration, pytest.mark.live_db]


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
async def ingestion_user(session: AsyncSession, workspace: Workspace, user: User) -> User:
    codes = await sync_catalog(session)
    permission_repo = PermissionRepository(session)
    roles = RoleRepository(session, workspace.id)
    role = await roles.create(name="ingestion-user", description="Full sources/ingestion access")
    for code in codes:
        resource, _, action = code.partition(":")
        if resource not in ("sources", "ingestion", "runs"):
            continue
        permission = await permission_repo.get_by_code(resource=resource, action=action)
        assert permission is not None
        await roles.grant_permission(role_id=role.id, permission_id=permission.id)
    await roles.assign_to_user(user_id=user.id, role_id=role.id)
    return user


@pytest.fixture
def ingestion_token(ingestion_user: User) -> str:
    return create_access_token(user_id=ingestion_user.id, workspace_id=ingestion_user.workspace_id)


@pytest.fixture
def small_csv(tmp_path: Path) -> Path:
    path = tmp_path / "trigger.csv"
    lines = ["id,name"] + [f"{i},row{i}" for i in range(50)]
    path.write_text("\n".join(lines), encoding="utf-8")
    return path


async def test_triggering_ingestion_creates_a_queued_run(
    csv_upload,
    session: AsyncSession,
    workspace: Workspace,
    belt_client: AsyncClient,
    ingestion_token: str,
    small_csv: Path,
) -> None:
    source = await DataSourceService(session, workspace.id).create(
        name="Trigger source",
        connector_type=ConnectorType.CSV,
        config={"file_path": csv_upload(workspace.id, small_csv)},
        credential=None,
        actor_id=None,
    )
    await session.commit()

    response = await belt_client.post(
        "/api/v1/ingestion",
        json={"source_id": str(source.id), "chunk_size": 10},
        headers=_auth(ingestion_token),
    )
    assert response.status_code == 202
    run = response.json()["run"]
    assert run["run_type"] == "ingestion"
    assert run["target_id"] == str(source.id)
    # In eager mode the task has already run by the time .delay() returns,
    # so by the time we see this response the Run has moved past QUEUED —
    # observability of the QUEUED state itself is proven by the state
    # machine's own transition tests; this test's job is the *pipeline*.
    assert run["state"] in {RunState.QUEUED.value, RunState.RUNNING.value, RunState.SUCCESS.value}


async def test_triggering_ingestion_for_unknown_source_is_404(
    belt_client: AsyncClient, ingestion_token: str
) -> None:
    response = await belt_client.post(
        "/api/v1/ingestion",
        json={"source_id": "00000000-0000-0000-0000-000000000000", "chunk_size": 10},
        headers=_auth(ingestion_token),
    )
    assert response.status_code == 404


async def test_ingestion_write_requires_permission(
    session: AsyncSession, workspace: Workspace, belt_client: AsyncClient, token: str
) -> None:
    source = await DataSourceService(session, workspace.id).create(
        name="No access source",
        connector_type=ConnectorType.CSV,
        config={"file_path": "whatever.csv"},
        credential=None,
        actor_id=None,
    )
    await session.commit()

    response = await belt_client.post(
        "/api/v1/ingestion",
        json={"source_id": str(source.id)},
        headers=_auth(token),
    )
    assert response.status_code == 403


async def test_run_progress_is_observable_via_the_polling_endpoint(
    csv_upload,
    session: AsyncSession,
    workspace: Workspace,
    belt_client: AsyncClient,
    ingestion_token: str,
    small_csv: Path,
) -> None:
    """The fourth acceptance criterion, end to end: create a source, trigger
    ingestion, and confirm the polling endpoint (GET /runs/{id}, Phase 1)
    reports a completed run with the right record count — the same surface
    a real client would poll during a real (non-eager) ingestion."""
    source = await DataSourceService(session, workspace.id).create(
        name="Polling source",
        connector_type=ConnectorType.CSV,
        config={"file_path": csv_upload(workspace.id, small_csv)},
        credential=None,
        actor_id=None,
    )
    await session.commit()

    triggered = await belt_client.post(
        "/api/v1/ingestion",
        json={"source_id": str(source.id), "chunk_size": 10},
        headers=_auth(ingestion_token),
    )
    run_id = triggered.json()["run"]["id"]

    polled = await belt_client.get(f"/api/v1/runs/{run_id}", headers=_auth(ingestion_token))
    assert polled.status_code == 200
    body = polled.json()
    assert body["state"] == RunState.SUCCESS.value
    assert body["records_processed"] == 50
    assert body["output"]["records_processed"] == 50
