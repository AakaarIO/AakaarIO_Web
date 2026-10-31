"""Pipeline execution end to end, in Celery eager mode (no live worker
process needed — same rationale as Phase 4's ingestion trigger test).

Acceptance: a quality FAIL policy stops the pipeline before the Warehouse
load step; a breaking schema change blocks the affected pipeline run and
the error is visible on the Run, not just in worker logs.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.models.data_source import ConnectorType
from apps.databelt_api.quality.engine import QualityPolicy, QualityRuleType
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


@pytest.fixture
def csv_with_nulls(tmp_path: Path) -> Path:
    path = tmp_path / "customers.csv"
    path.write_text(
        "id,email\n1,a@x.com\n2,\n3,c@x.com\n", encoding="utf-8"  # row 2 has a missing email
    )
    return path


async def test_quality_fail_blocks_warehouse_load(
    csv_upload,
    session: AsyncSession,
    workspace: Workspace,
    belt_client: AsyncClient,
    full_access_token: str,
    csv_with_nulls: Path,
) -> None:
    source = await DataSourceService(session, workspace.id).create(
        name="Customers CSV",
        connector_type=ConnectorType.CSV,
        config={"file_path": csv_upload(workspace.id, csv_with_nulls)},
        credential=None,
        actor_id=None,
    )
    await session.commit()

    pipeline_service = PipelineService(session, workspace.id)
    pipeline = await pipeline_service.create(
        name="Customer load",
        description=None,
        nodes=[
            {"key": "extract", "node_type": "SOURCE", "config": {}},
            {
                "key": "quality",
                "node_type": "QUALITY_CHECK",
                "config": {"source_id": str(source.id)},
            },
            {"key": "load", "node_type": "WAREHOUSE_LOAD", "config": {}},
        ],
        edges=[
            {"from_key": "extract", "to_key": "quality"},
            {"from_key": "quality", "to_key": "load"},
        ],
        actor_id=None,
    )
    await session.commit()

    # Attach a FAIL-policy rule requiring the email column to be present.
    from apps.databelt_api.repositories.pipeline import DagNodeRepository
    from apps.databelt_api.repositories.quality_rule import QualityRuleRepository

    nodes = await DagNodeRepository(session, workspace.id).list_for_pipeline(pipeline.id)
    quality_node = next(n for n in nodes if n.key == "quality")
    await QualityRuleRepository(session, workspace.id).create(
        dag_node_id=quality_node.id,
        name="email required",
        rule_type=QualityRuleType.NULL,
        policy=QualityPolicy.FAIL,
        config={"column": "email"},
    )
    await session.commit()

    triggered = await belt_client.post(
        f"/api/v1/pipelines/{pipeline.id}/trigger", json={}, headers=_auth(full_access_token)
    )
    assert triggered.status_code == 202
    run_id = triggered.json()["id"]

    polled = await belt_client.get(f"/api/v1/runs/{run_id}", headers=_auth(full_access_token))
    body = polled.json()
    assert body["state"] == RunState.FAILED.value
    assert "quality" in body["output"]["failed"]
    assert "load" in body["output"]["skipped"]  # warehouse load never ran
    assert body["error"]  # visible on the Run, not just in worker logs


async def test_pipeline_with_no_quality_failure_succeeds_through_warehouse_load(
    csv_upload,
    session: AsyncSession,
    workspace: Workspace,
    belt_client: AsyncClient,
    full_access_token: str,
    tmp_path: Path,
) -> None:
    clean_csv = tmp_path / "clean.csv"
    clean_csv.write_text("id,email\n1,a@x.com\n2,b@x.com\n", encoding="utf-8")

    source = await DataSourceService(session, workspace.id).create(
        name="Clean customers",
        connector_type=ConnectorType.CSV,
        config={"file_path": csv_upload(workspace.id, clean_csv)},
        credential=None,
        actor_id=None,
    )
    await session.commit()

    pipeline_service = PipelineService(session, workspace.id)
    pipeline = await pipeline_service.create(
        name="Clean load",
        description=None,
        nodes=[
            {"key": "extract", "node_type": "SOURCE", "config": {}},
            {
                "key": "quality",
                "node_type": "QUALITY_CHECK",
                "config": {"source_id": str(source.id)},
            },
            # Phase 6 gave WAREHOUSE_LOAD real behaviour, so it needs a
            # dataset_key. Nothing has landed in Gold under this key, which the
            # node reports as zero rows loaded — a success, and all this test
            # needs: the point here is that a *passing* quality gate leaves the
            # downstream node runnable.
            {
                "key": "load",
                "node_type": "WAREHOUSE_LOAD",
                "config": {"dataset_key": "clean_customers"},
            },
        ],
        edges=[
            {"from_key": "extract", "to_key": "quality"},
            {"from_key": "quality", "to_key": "load"},
        ],
        actor_id=None,
    )
    await session.commit()

    from apps.databelt_api.repositories.pipeline import DagNodeRepository
    from apps.databelt_api.repositories.quality_rule import QualityRuleRepository

    nodes = await DagNodeRepository(session, workspace.id).list_for_pipeline(pipeline.id)
    quality_node = next(n for n in nodes if n.key == "quality")
    await QualityRuleRepository(session, workspace.id).create(
        dag_node_id=quality_node.id,
        name="email required",
        rule_type=QualityRuleType.NULL,
        policy=QualityPolicy.FAIL,
        config={"column": "email"},
    )
    await session.commit()

    triggered = await belt_client.post(
        f"/api/v1/pipelines/{pipeline.id}/trigger", json={}, headers=_auth(full_access_token)
    )
    run_id = triggered.json()["id"]

    polled = await belt_client.get(f"/api/v1/runs/{run_id}", headers=_auth(full_access_token))
    body = polled.json()
    assert body["state"] == RunState.SUCCESS.value
    assert set(body["output"]["executed"]) == {"extract", "quality", "load"}
    assert body["output"]["skipped"] == []


async def test_pipeline_trigger_requires_permission(
    session: AsyncSession, workspace: Workspace, belt_client: AsyncClient, token: str
) -> None:
    pipeline = await PipelineService(session, workspace.id).create(
        name="No access pipeline",
        description=None,
        nodes=[{"key": "a", "node_type": "TRANSFORM", "config": {}}],
        edges=[],
        actor_id=None,
    )
    await session.commit()

    response = await belt_client.post(
        f"/api/v1/pipelines/{pipeline.id}/trigger", json={}, headers=_auth(token)
    )
    assert response.status_code == 403
