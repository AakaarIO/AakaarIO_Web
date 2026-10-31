"""A breaking schema change blocks the affected pipeline run, with the
error visible on the Run (not just in worker logs) — the schema-registry
half of Phase 5's fourth acceptance criterion, exercised end to end
through two real ingestion runs of the same dataset with a column
dropped in between.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.models.data_source import ConnectorType
from apps.databelt_api.models.pipeline import Pipeline
from apps.databelt_api.services.data_source import DataSourceService
from apps.databelt_api.services.pipeline import PipelineService
from shared.auth_rbac.permissions import sync_catalog
from shared.auth_rbac.repository import PermissionRepository, RoleRepository
from shared.auth_rbac.tokens import create_access_token
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.runs.state_machine import RunState

# These drive a Celery task, which opens its own DB session — see the
# `live_db` note in tests/conftest.py.
pytestmark = [pytest.mark.integration, pytest.mark.live_db]


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
async def full_access_user(session: AsyncSession, workspace: Workspace, user: User) -> User:
    codes = await sync_catalog(session)
    permission_repo = PermissionRepository(session)
    roles = RoleRepository(session, workspace.id)
    role = await roles.create(name="full-access", description="pipelines + sources + runs")
    for code in codes:
        resource, _, action = code.partition(":")
        if resource not in ("pipelines", "sources", "runs"):
            continue
        permission = await permission_repo.get_by_code(resource=resource, action=action)
        assert permission is not None
        await roles.grant_permission(role_id=role.id, permission_id=permission.id)
    await roles.assign_to_user(user_id=user.id, role_id=role.id)
    return user


@pytest.fixture
def full_access_token(full_access_user: User) -> str:
    return create_access_token(
        user_id=full_access_user.id, workspace_id=full_access_user.workspace_id
    )


async def _create_single_source_pipeline(
    service: PipelineService, *, name: str, source_id: str, dataset_key: str
) -> Pipeline:
    return await service.create(
        name=name,
        description=None,
        nodes=[
            {
                "key": "extract",
                "node_type": "SOURCE",
                "config": {"source_id": source_id, "dataset_key": dataset_key},
            },
        ],
        edges=[],
        actor_id=None,
    )


async def test_breaking_schema_change_blocks_the_run_with_a_visible_error(
    csv_upload,
    session: AsyncSession,
    workspace: Workspace,
    belt_client: AsyncClient,
    full_access_token: str,
    tmp_path: Path,
) -> None:
    dataset_key = "customers-dataset"

    # First run: id, email, phone — registers version 1.
    first_csv = tmp_path / "v1.csv"
    first_csv.write_text("id,email,phone\n1,a@x.com,555-0100\n", encoding="utf-8")
    source_v1 = await DataSourceService(session, workspace.id).create(
        name="Customers v1",
        connector_type=ConnectorType.CSV,
        config={"file_path": csv_upload(workspace.id, first_csv)},
        credential=None,
        actor_id=None,
    )
    await session.commit()

    pipeline_v1 = await _create_single_source_pipeline(
        PipelineService(session, workspace.id),
        name="Schema-tracked load",
        source_id=str(source_v1.id),
        dataset_key=dataset_key,
    )
    await session.commit()

    first_run = await belt_client.post(
        f"/api/v1/pipelines/{pipeline_v1.id}/trigger", json={}, headers=_auth(full_access_token)
    )
    first_run_id = first_run.json()["id"]
    first_polled = await belt_client.get(
        f"/api/v1/runs/{first_run_id}", headers=_auth(full_access_token)
    )
    assert first_polled.json()["state"] == RunState.SUCCESS.value

    # Second run against the SAME dataset_key, but the phone column is gone
    # — a dropped column, the literal example the acceptance criterion names.
    second_csv = tmp_path / "v2.csv"
    second_csv.write_text("id,email\n2,b@x.com\n", encoding="utf-8")
    source_v2 = await DataSourceService(session, workspace.id).create(
        name="Customers v2 (breaking)",
        connector_type=ConnectorType.CSV,
        config={"file_path": csv_upload(workspace.id, second_csv)},
        credential=None,
        actor_id=None,
    )
    await session.commit()

    pipeline_v2 = await PipelineService(session, workspace.id).create(
        name="Schema-tracked load v2",
        description=None,
        nodes=[
            {
                "key": "extract",
                "node_type": "SOURCE",
                "config": {"source_id": str(source_v2.id), "dataset_key": dataset_key},
            }
        ],
        edges=[],
        actor_id=None,
    )
    await session.commit()

    second_run = await belt_client.post(
        f"/api/v1/pipelines/{pipeline_v2.id}/trigger", json={}, headers=_auth(full_access_token)
    )
    second_run_id = second_run.json()["id"]

    polled = await belt_client.get(
        f"/api/v1/runs/{second_run_id}", headers=_auth(full_access_token)
    )
    body = polled.json()

    # The actual acceptance criterion: blocked, and visible on the Run.
    assert body["state"] == RunState.FAILED.value
    assert body["error"]
    assert "extract" in body["output"]["failed"]


async def test_non_breaking_schema_change_does_not_block(
    csv_upload,
    session: AsyncSession,
    workspace: Workspace,
    belt_client: AsyncClient,
    full_access_token: str,
    tmp_path: Path,
) -> None:
    """Contrast case: adding a column must not be treated as breaking."""
    dataset_key = "orders-dataset"

    first_csv = tmp_path / "orders-v1.csv"
    first_csv.write_text("id,total\n1,9.99\n", encoding="utf-8")
    source_v1 = await DataSourceService(session, workspace.id).create(
        name="Orders v1",
        connector_type=ConnectorType.CSV,
        config={"file_path": csv_upload(workspace.id, first_csv)},
        credential=None,
        actor_id=None,
    )
    await session.commit()
    pipeline_v1 = await _create_single_source_pipeline(
        PipelineService(session, workspace.id),
        name="Orders load v1",
        source_id=str(source_v1.id),
        dataset_key=dataset_key,
    )
    await session.commit()
    await belt_client.post(
        f"/api/v1/pipelines/{pipeline_v1.id}/trigger", json={}, headers=_auth(full_access_token)
    )

    second_csv = tmp_path / "orders-v2.csv"
    second_csv.write_text("id,total,currency\n2,19.99,USD\n", encoding="utf-8")
    source_v2 = await DataSourceService(session, workspace.id).create(
        name="Orders v2",
        connector_type=ConnectorType.CSV,
        config={"file_path": csv_upload(workspace.id, second_csv)},
        credential=None,
        actor_id=None,
    )
    await session.commit()
    pipeline_v2 = await PipelineService(session, workspace.id).create(
        name="Orders load v2",
        description=None,
        nodes=[
            {
                "key": "extract",
                "node_type": "SOURCE",
                "config": {"source_id": str(source_v2.id), "dataset_key": dataset_key},
            }
        ],
        edges=[],
        actor_id=None,
    )
    await session.commit()

    triggered = await belt_client.post(
        f"/api/v1/pipelines/{pipeline_v2.id}/trigger", json={}, headers=_auth(full_access_token)
    )
    run_id = triggered.json()["id"]
    polled = await belt_client.get(f"/api/v1/runs/{run_id}", headers=_auth(full_access_token))
    assert polled.json()["state"] == RunState.SUCCESS.value
