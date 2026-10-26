"""Phase 7's first two acceptance criteria at the real DB-backed boundary:
the semantic API (`databelt_api`) and CRM Analytics (`crm_api`) — two
separate FastAPI apps — both resolve "Revenue" through the same
`semantic_metrics` Postgres row, so redefining it changes what both
return.

The pure compiler/registry proof (no Postgres) is
`tests/unit/test_semantic_service.py`; this test proves the piece that
needs Postgres — the DB-backed `SemanticMetricService` resolution both
routers actually use in production.
"""

from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.semantic.registry import MetricDefinition
from apps.databelt_api.services.semantic_metric import SemanticMetricService
from apps.databelt_api.warehouse.base import ColumnDef
from shared.auth_rbac.permissions import sync_catalog
from shared.auth_rbac.repository import PermissionRepository, RoleRepository
from shared.auth_rbac.tokens import create_access_token
from shared.db.models.user import User
from shared.db.models.workspace import Workspace

pytestmark = pytest.mark.integration


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
async def analytics_user(session: AsyncSession, workspace: Workspace, user: User) -> User:
    codes = await sync_catalog(session)
    permission_repo = PermissionRepository(session)
    roles = RoleRepository(session, workspace.id)
    role = await roles.create(name="analytics-access", description="semantic + analytics")
    for code in codes:
        resource, _, action = code.partition(":")
        if resource not in ("semantic", "analytics"):
            continue
        permission = await permission_repo.get_by_code(resource=resource, action=action)
        assert permission is not None
        await roles.grant_permission(role_id=role.id, permission_id=permission.id)
    await roles.assign_to_user(user_id=user.id, role_id=role.id)
    return user


@pytest.fixture
def analytics_token(analytics_user: User) -> str:
    return create_access_token(user_id=analytics_user.id, workspace_id=analytics_user.workspace_id)


async def test_revenue_matches_hand_written_sql_through_the_real_semantic_api(
    session: AsyncSession, workspace: Workspace, belt_client: AsyncClient, analytics_token: str
) -> None:
    # Seed a Warehouse table the metric will read from — using the same
    # persistent-per-workspace DuckDB file `warehouse.factory.build_adapter`
    # would hand any caller for this workspace.
    from apps.databelt_api.warehouse.factory import build_adapter

    adapter = build_adapter(workspace.id)
    adapter.create_database("orion")
    adapter.create_schema("orion", "gold")
    adapter.create_table(
        "orion",
        "gold",
        "deals",
        [ColumnDef("id", "integer"), ColumnDef("amount", "float"), ColumnDef("stage", "string")],
    )
    adapter.load_records(
        "orion",
        "gold",
        "deals",
        [
            {"id": 1, "amount": 100.0, "stage": "WON"},
            {"id": 2, "amount": 250.5, "stage": "WON"},
            {"id": 3, "amount": 75.25, "stage": "LOST"},
        ],
    )
    adapter.close()  # one handle per file: the API opens it read-only next

    await SemanticMetricService(session, workspace.id).upsert(
        MetricDefinition(
            name="Revenue",
            description="Sum of won deal amounts",
            database="orion",
            schema="gold",
            table="deals",
            measure_column="amount",
            aggregation="SUM",
            filters=("stage = 'WON'",),
        ),
        actor_id=None,
    )
    await session.commit()

    response = await belt_client.post(
        "/api/v1/semantic/metrics/Revenue/query", json={}, headers=_auth(analytics_token)
    )
    assert response.status_code == 200
    body = response.json()
    assert body["rows"] == [[350.5]]

    adapter = build_adapter(workspace.id)
    hand_written = adapter.execute_query(
        "SELECT SUM(amount) FROM orion.gold.deals WHERE stage = 'WON'"
    )
    assert body["rows"][0][0] == hand_written.rows[0][0]


async def test_redefining_a_metric_changes_both_apps_results(
    session: AsyncSession,
    workspace: Workspace,
    belt_client: AsyncClient,
    crm_client: AsyncClient,
    analytics_token: str,
) -> None:
    from apps.databelt_api.warehouse.factory import build_adapter

    adapter = build_adapter(workspace.id)
    adapter.create_database("orion")
    adapter.create_schema("orion", "gold")
    adapter.create_table(
        "orion",
        "gold",
        "deals",
        [ColumnDef("id", "integer"), ColumnDef("amount", "float"), ColumnDef("stage", "string")],
    )
    adapter.load_records(
        "orion",
        "gold",
        "deals",
        [
            {"id": 1, "amount": 100.0, "stage": "WON"},
            {"id": 2, "amount": 250.5, "stage": "WON"},
            {"id": 3, "amount": 75.25, "stage": "LOST"},
        ],
    )
    adapter.close()  # one handle per file: the API opens it read-only next

    metric_service = SemanticMetricService(session, workspace.id)
    await metric_service.upsert(
        MetricDefinition(
            name="Revenue",
            description="Sum of won deal amounts",
            database="orion",
            schema="gold",
            table="deals",
            measure_column="amount",
            aggregation="SUM",
            filters=("stage = 'WON'",),
        ),
        actor_id=None,
    )
    await session.commit()

    semantic_before = await belt_client.post(
        "/api/v1/semantic/metrics/Revenue/query", json={}, headers=_auth(analytics_token)
    )
    analytics_before = await crm_client.post(
        "/api/v1/analytics/metrics/Revenue/query", json={}, headers=_auth(analytics_token)
    )
    assert semantic_before.json()["rows"] == analytics_before.json()["rows"] == [[350.5]]

    # Redefine: now every deal, regardless of stage.
    await metric_service.upsert(
        MetricDefinition(
            name="Revenue",
            description="Sum of ALL deal amounts (redefined)",
            database="orion",
            schema="gold",
            table="deals",
            measure_column="amount",
            aggregation="SUM",
            filters=(),
        ),
        actor_id=None,
    )
    await session.commit()

    semantic_after = await belt_client.post(
        "/api/v1/semantic/metrics/Revenue/query", json={}, headers=_auth(analytics_token)
    )
    analytics_after = await crm_client.post(
        "/api/v1/analytics/metrics/Revenue/query", json={}, headers=_auth(analytics_token)
    )
    assert semantic_after.json()["rows"] == analytics_after.json()["rows"] == [[425.75]]
    assert semantic_after.json()["rows"] != semantic_before.json()["rows"]


async def test_semantic_query_requires_permission(belt_client: AsyncClient, token: str) -> None:
    response = await belt_client.post(
        "/api/v1/semantic/metrics/Revenue/query", json={}, headers=_auth(token)
    )
    assert response.status_code == 403


async def test_unknown_metric_is_404(belt_client: AsyncClient, analytics_token: str) -> None:
    response = await belt_client.post(
        "/api/v1/semantic/metrics/DoesNotExist/query", json={}, headers=_auth(analytics_token)
    )
    assert response.status_code == 404


async def test_caller_filters_cannot_inject_sql(
    session: AsyncSession, workspace: Workspace, belt_client: AsyncClient, analytics_token: str
) -> None:
    """SEC-002: `filters` were raw SQL fragments appended to the metric's
    WHERE clause and run on the unsandboxed connection — any semantic:read
    caller could run DDL or read server files. Filters are now structured
    ({column, op, value}) on the metric's own dimensions, and metric queries
    run on the read-only sandbox."""
    from apps.databelt_api.warehouse.factory import build_adapter

    adapter = build_adapter(workspace.id)
    adapter.create_database("orion")
    adapter.create_schema("orion", "gold")
    adapter.create_table("orion", "gold", "deals", [ColumnDef("id", "integer"), ColumnDef("amount", "float"), ColumnDef("stage", "string")])
    adapter.load_records("orion", "gold", "deals", [{"id": 1, "amount": 100.0, "stage": "WON"}, {"id": 2, "amount": 5.0, "stage": "LOST"}])
    adapter.close()
    await SemanticMetricService(session, workspace.id).upsert(
        MetricDefinition(name="Revenue", description="Won", database="orion", schema="gold", table="deals",
                         measure_column="amount", aggregation="SUM", dimensions=("stage",)),
        actor_id=None,
    )
    await session.commit()

    attack = "1=1); CREATE TABLE orion.gold.pwned AS SELECT 1 AS x; SELECT (1"
    r = await belt_client.post("/api/v1/semantic/metrics/Revenue/query", json={"filters": [attack]}, headers=_auth(analytics_token))
    assert r.status_code in (400, 422), r.text
    check = build_adapter(workspace.id)
    try:
        names = {t[0] for t in check.execute_query("SELECT table_name FROM information_schema.tables").rows}
    finally:
        check.close()
    assert "pwned" not in names

    ok = await belt_client.post("/api/v1/semantic/metrics/Revenue/query",
                                json={"dimensions": ["stage"], "filters": [{"column": "stage", "op": "=", "value": "WON'; DROP TABLE x; --"}]},
                                headers=_auth(analytics_token))
    assert ok.status_code == 200 and ok.json()["rows"] == [], ok.text  # a value is a value, never SQL
    won = await belt_client.post("/api/v1/semantic/metrics/Revenue/query",
                                 json={"filters": [{"column": "stage", "op": "=", "value": "WON"}]}, headers=_auth(analytics_token))
    assert won.json()["rows"] == [[100.0]]
    bad_col = await belt_client.post("/api/v1/semantic/metrics/Revenue/query",
                                     json={"filters": [{"column": "amount", "op": "=", "value": 1}]}, headers=_auth(analytics_token))
    assert bad_col.status_code == 400  # only the metric's declared dimensions can be filtered
