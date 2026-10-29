"""Phase 6's first acceptance criterion at the real DB-backed boundary: a
pipeline whose nodes are SOURCE (landing Bronze) -> TRANSFORM (Silver) ->
TRANSFORM (Gold) -> WAREHOUSE_LOAD, triggered through the real API in
Celery eager mode, and the loaded table then queried back through
`POST /api/v1/warehouse/query`.

The pure Bronze->Silver->Gold->Warehouse chain itself is already proven
without any infrastructure in `tests/unit/test_lakehouse_end_to_end.py`;
this test proves the DB-backed DAG-node dispatch that wires it to a real
pipeline run — the piece that needs Postgres and is therefore unverified in
this environment, same as every other integration test in this project.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.models.data_source import ConnectorType
from apps.databelt_api.services.data_source import DataSourceService
from apps.databelt_api.services.pipeline import PipelineService
from shared.auth_rbac.permissions import sync_catalog
from shared.auth_rbac.repository import PermissionRepository, RoleRepository
from shared.auth_rbac.tokens import create_access_token
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.runs.state_machine import RunState

# Drives a Celery task, which opens its own DB session — see the `live_db`
# note in tests/conftest.py.
pytestmark = [pytest.mark.integration, pytest.mark.live_db]


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
async def lakehouse_user(session: AsyncSession, workspace: Workspace, user: User) -> User:
    codes = await sync_catalog(session)
    permission_repo = PermissionRepository(session)
    roles = RoleRepository(session, workspace.id)
    role = await roles.create(
        name="lakehouse-access", description="pipelines + sources + warehouse"
    )
    for code in codes:
        resource, _, action = code.partition(":")
        if resource not in ("pipelines", "sources", "runs", "warehouse"):
            continue
        permission = await permission_repo.get_by_code(resource=resource, action=action)
        assert permission is not None
        await roles.grant_permission(role_id=role.id, permission_id=permission.id)
    await roles.assign_to_user(user_id=user.id, role_id=role.id)
    return user


@pytest.fixture
def lakehouse_token(lakehouse_user: User) -> str:
    return create_access_token(user_id=lakehouse_user.id, workspace_id=lakehouse_user.workspace_id)


async def test_csv_flows_through_bronze_silver_gold_into_a_queryable_warehouse_table(
    csv_upload,
    session: AsyncSession,
    workspace: Workspace,
    belt_client: AsyncClient,
    lakehouse_token: str,
    tmp_path: Path,
) -> None:
    csv_path = tmp_path / "orders.csv"
    csv_path.write_text("id,amount\n1,9.99\n2,125.00\n3,42.50\n", encoding="utf-8")
    source = await DataSourceService(session, workspace.id).create(
        name="Orders CSV",
        connector_type=ConnectorType.CSV,
        config={"file_path": csv_upload(workspace.id, csv_path)},
        credential=None,
        actor_id=None,
    )
    await session.commit()

    dataset_key = "orders"
    pipeline = await PipelineService(session, workspace.id).create(
        name="Orders lakehouse load",
        description=None,
        nodes=[
            {
                "key": "extract",
                "node_type": "SOURCE",
                "config": {
                    "source_id": str(source.id),
                    "dataset_key": dataset_key,
                    "land_bronze": True,
                },
            },
            {
                "key": "to_silver",
                "node_type": "TRANSFORM",
                "config": {
                    "dataset_key": dataset_key,
                    "engine": "sql",
                    "target_layer": "silver",
                    "sql": (
                        "SELECT CAST(id AS INTEGER) AS id, "
                        "CAST(amount AS DOUBLE) AS amount FROM input"
                    ),
                },
            },
            {
                "key": "to_gold",
                "node_type": "TRANSFORM",
                "config": {
                    "dataset_key": dataset_key,
                    "engine": "sql",
                    "target_layer": "gold",
                    "sql": "SELECT id, amount FROM input WHERE amount > 50",
                },
            },
            {
                "key": "load",
                "node_type": "WAREHOUSE_LOAD",
                "config": {
                    "dataset_key": dataset_key,
                    "database": "orion",
                    "schema": "gold",
                    "table": "orders",
                },
            },
        ],
        edges=[
            {"from_key": "extract", "to_key": "to_silver"},
            {"from_key": "to_silver", "to_key": "to_gold"},
            {"from_key": "to_gold", "to_key": "load"},
        ],
        actor_id=None,
    )
    await session.commit()

    triggered = await belt_client.post(
        f"/api/v1/pipelines/{pipeline.id}/trigger", json={}, headers=_auth(lakehouse_token)
    )
    assert triggered.status_code == 202
    run_id = triggered.json()["id"]

    polled = await belt_client.get(f"/api/v1/runs/{run_id}", headers=_auth(lakehouse_token))
    body = polled.json()
    assert body["state"] == RunState.SUCCESS.value
    assert set(body["output"]["executed"]) == {"extract", "to_silver", "to_gold", "load"}

    queried = await belt_client.post(
        "/api/v1/warehouse/query",
        json={"sql": """SELECT * FROM "orion".gold.orders ORDER BY id"""},
        headers=_auth(lakehouse_token),
    )
    assert queried.status_code == 200
    result = queried.json()
    assert result["row_count"] == 1
    assert result["columns"] == ["id", "amount"]
    assert result["rows"] == [[2, 125.0]]


async def test_warehouse_query_requires_permission(belt_client: AsyncClient, token: str) -> None:
    response = await belt_client.post(
        "/api/v1/warehouse/query", json={"sql": "SELECT 1"}, headers=_auth(token)
    )
    assert response.status_code == 403
