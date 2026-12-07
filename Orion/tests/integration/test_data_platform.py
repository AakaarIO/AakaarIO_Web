"""The Data Belt platform slice, end to end through the real API + Postgres +
Delta + DuckDB:

    register schema → ingest (validated, idempotent) → promote bronze→silver→gold
    → publish to the warehouse → query it → catalog, history and lineage

plus the governance rules (compatibility policy, no self-approval), tenant
isolation and permission checks. Nothing is mocked: rows land in real Delta
tables under a temp lakehouse root and are read back through DuckDB.
"""

from __future__ import annotations

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from shared.auth_rbac.permissions import sync_catalog
from shared.auth_rbac.repository import PermissionRepository, RoleRepository
from shared.auth_rbac.service import AuthService
from shared.auth_rbac.tokens import create_access_token
from shared.config.settings import get_settings
from shared.db.models.user import User
from shared.db.models.workspace import Workspace

pytestmark = pytest.mark.integration
DATA = ("sources", "pipelines", "ingestion", "warehouse")

COLUMNS = [
    {"name": "order_id", "data_type": "integer", "nullable": False},
    {"name": "email", "data_type": "string", "nullable": True},
    {"name": "country", "data_type": "string", "nullable": True},
    {"name": "amount", "data_type": "float", "nullable": True},
    {"name": "updated_at", "data_type": "datetime", "nullable": True},
]
CONTRACT = {"required": ["email"], "constraints": {"amount": {"min": 0}, "email": {"pattern": "@"}}}


@pytest.fixture(autouse=True)
def _lakehouse_root(tmp_path, monkeypatch):
    monkeypatch.setenv("ORION_LAKEHOUSE_BASE_URI", tmp_path.as_posix())
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


async def _grant(session: AsyncSession, ws: Workspace, user: User, name: str) -> str:
    codes = await sync_catalog(session)
    perms, roles = PermissionRepository(session), RoleRepository(session, ws.id)
    role = await roles.create(name=name, description="data platform")
    for code in codes:
        resource, _, action = code.partition(":")
        if resource in DATA:
            p = await perms.get_by_code(resource=resource, action=action)
            await roles.grant_permission(role_id=role.id, permission_id=p.id)
    await roles.assign_to_user(user_id=user.id, role_id=role.id)
    return create_access_token(user_id=user.id, workspace_id=ws.id)


@pytest.fixture
async def data_token(session: AsyncSession, workspace: Workspace, user: User) -> str:
    return await _grant(session, workspace, user, "data-engineer")


@pytest.fixture
async def reviewer_token(session: AsyncSession, workspace: Workspace, user_password: str) -> str:
    other = await AuthService(session, workspace.id).register_user(email="grace@acme.example.com", full_name="Grace Hopper", password=user_password)
    return await _grant(session, workspace, other, "data-reviewer")


@pytest.fixture
async def outsider_token(session: AsyncSession, other_workspace: Workspace, user_password: str) -> str:
    u = await AuthService(session, other_workspace.id).register_user(email="eve@globex.example.com", full_name="Eve", password=user_password)
    return await _grant(session, other_workspace, u, "globex-data")


def H(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def _schema(c: AsyncClient, tok: str, key: str = "shop.orders") -> dict:
    r = await c.post("/api/v1/schemas", headers=H(tok), json={"dataset_key": key, "owner": "data-team", "columns": COLUMNS, "contract": CONTRACT})
    assert r.status_code == 201, r.text
    return r.json()


async def _bronze(c: AsyncClient, tok: str, schema_id: str) -> dict:
    r = await c.post("/api/v1/lakehouse/tables", headers=H(tok), json={"namespace": "shop", "name": "orders", "schema_id": schema_id})
    assert r.status_code == 201, r.text
    return r.json()


BATCH = [
    {"order_id": 1, "email": "a@x.com", "country": "IN", "amount": 100.0, "updated_at": "2026-10-01T10:00:00Z"},
    {"order_id": 1, "email": "a@x.com", "country": "IN", "amount": 120.0, "updated_at": "2026-10-02T10:00:00Z"},  # newer version of order 1
    {"order_id": 2, "email": "b@x.com", "country": "US", "amount": 50.0, "updated_at": "2026-10-01T11:00:00Z"},
    {"order_id": 3, "email": "", "country": "US", "amount": 10.0},             # rejected: email required
    {"order_id": 4, "email": "d@x.com", "country": "US", "amount": -5.0},      # rejected: amount below 0
]


async def test_vertical_slice_register_ingest_promote_publish_query_lineage(belt_client: AsyncClient, data_token: str) -> None:
    schema = await _schema(belt_client, data_token)
    bronze = await _bronze(belt_client, data_token, schema["id"])

    # ingest: valid rows land, invalid rows are reported with reasons, nothing invented
    r = await belt_client.post(f"/api/v1/lakehouse/tables/{bronze['id']}/ingest", headers=H(data_token),
                               json={"idempotency_key": "batch-0001", "records": BATCH, "source": "upload:orders.json"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["result"] == "committed"
    assert body["validation"]["valid"] == 3 and body["validation"]["rejected"] == 2
    assert {e["row"] for e in body["validation"]["errors"]} == {3, 4}
    assert body["table"]["row_count"] == 3 and body["commit"]["schema_version"] == 1

    # the same key again is a replay: no second write
    again = await belt_client.post(f"/api/v1/lakehouse/tables/{bronze['id']}/ingest", headers=H(data_token),
                                   json={"idempotency_key": "batch-0001", "records": BATCH})
    assert again.json()["result"] == "replayed" and again.json()["table"]["row_count"] == 3

    # CSV path, typed from the registered schema
    csv = "order_id,email,country,amount,updated_at\n5,e@x.com,IN,30.5,2026-10-03T09:00:00Z\n"
    r = await belt_client.post(f"/api/v1/lakehouse/tables/{bronze['id']}/ingest", headers=H(data_token),
                               json={"idempotency_key": "batch-0002", "csv": csv})
    assert r.json()["validation"]["valid"] == 1 and r.json()["table"]["row_count"] == 4

    # time travel: version 0 is the first batch only
    v0 = (await belt_client.get(f"/api/v1/lakehouse/tables/{bronze['id']}/preview?version=0", headers=H(data_token))).json()
    assert v0["row_count"] == 3
    hist = (await belt_client.get(f"/api/v1/lakehouse/tables/{bronze['id']}/history", headers=H(data_token))).json()
    assert [h["idempotency_key"] for h in hist][:2] == ["batch-0002", "batch-0001"]

    # silver: latest row per order
    r = await belt_client.post(f"/api/v1/lakehouse/tables/{bronze['id']}/promote", headers=H(data_token),
                               json={"idempotency_key": "silver-0001", "dedupe_on": ["order_id"], "order_by": "updated_at"})
    assert r.status_code == 200, r.text
    silver = r.json()["table"]
    assert r.json()["rows_in"] == 4 and r.json()["rows_out"] == 3 and silver["layer"] == "silver"

    # gold: revenue per country
    r = await belt_client.post(f"/api/v1/lakehouse/tables/{silver['id']}/promote", headers=H(data_token),
                               json={"idempotency_key": "gold-0001", "target_name": "revenue_by_country", "group_by": ["country"],
                                     "metrics": [{"fn": "sum", "column": "amount", "as": "revenue"}, {"fn": "count", "as": "orders"}]})
    assert r.status_code == 200, r.text
    gold = r.json()["table"]
    assert gold["layer"] == "gold" and gold["row_count"] == 2

    r = await belt_client.post(f"/api/v1/lakehouse/tables/{gold['id']}/publish", headers=H(data_token))
    assert r.status_code == 200, r.text
    assert r.json()["relation"] == "lakehouse.shop.revenue_by_country" and r.json()["rows"] == 2

    # query through the warehouse: values follow from the batch above (120 + 30.5 for IN, 50 for US)
    q = await belt_client.post("/api/v1/warehouse/query", headers=H(data_token),
                               json={"sql": "SELECT country, revenue, orders FROM lakehouse.shop.revenue_by_country ORDER BY country"})
    assert q.status_code == 200, q.text
    assert q.json()["rows"] == [["IN", 150.5, 2], ["US", 50.0, 1]]

    cat = (await belt_client.get("/api/v1/warehouse/catalog", headers=H(data_token))).json()["relations"]
    rel = next(x for x in cat if x["fqn"] == "lakehouse.shop.revenue_by_country")
    assert rel["source_table"]["id"] == gold["id"] and [c["name"] for c in rel["columns"]] == ["country", "revenue", "orders"]

    hist = (await belt_client.get("/api/v1/warehouse/history", headers=H(data_token))).json()
    assert hist[0]["status"] == "succeeded" and hist[0]["row_count"] == 2

    # lineage: schema → bronze → silver → gold → warehouse relation, and the upload source upstream of bronze
    g = (await belt_client.get(f"/api/v1/schemas/{schema['id']}/impact", headers=H(data_token))).json()
    ids = {n["id"] for n in g["nodes"]}
    assert {f"lakehouse_table:{bronze['id']}", f"lakehouse_table:{silver['id']}", f"lakehouse_table:{gold['id']}",
            "warehouse_relation:lakehouse.shop.revenue_by_country"} <= ids
    up = (await belt_client.get("/api/v1/lineage", headers=H(data_token),
                                params={"kind": "warehouse_relation", "ref": "lakehouse.shop.revenue_by_country", "direction": "up"})).json()
    assert "source:upload:orders.json" in {n["id"] for n in up["nodes"]}


async def test_invalid_batch_fails_the_run_and_writes_nothing(belt_client: AsyncClient, data_token: str) -> None:
    schema = await _schema(belt_client, data_token)
    bronze = await _bronze(belt_client, data_token, schema["id"])
    r = await belt_client.post(f"/api/v1/lakehouse/tables/{bronze['id']}/ingest", headers=H(data_token),
                               json={"idempotency_key": "bad-batch-01", "records": [{"order_id": "x", "email": "nope"}]})
    assert r.status_code == 422 and r.json()["rejected"] == 1
    run = (await belt_client.get(f"/api/v1/runs/{r.json()['run_id']}", headers=H(data_token)))
    if run.status_code == 200:
        assert run.json()["state"] == "FAILED"
    detail = (await belt_client.get(f"/api/v1/lakehouse/tables/{bronze['id']}", headers=H(data_token))).json()
    assert detail["row_count"] == 0 and detail["delta"]["exists"] is False


async def test_schema_policy_and_review(belt_client: AsyncClient, data_token: str, reviewer_token: str) -> None:
    schema = await _schema(belt_client, data_token, "crm.leads")
    sid = schema["id"]

    ok = await belt_client.post(f"/api/v1/schemas/{sid}/versions", headers=H(data_token),
                                json={"columns": COLUMNS + [{"name": "note", "data_type": "string"}], "change_note": "add note"})
    assert ok.status_code == 201 and ok.json()["result"] == "published" and ok.json()["version"]["version"] == 2

    same = await belt_client.post(f"/api/v1/schemas/{sid}/versions", headers=H(data_token),
                                  json={"columns": COLUMNS + [{"name": "note", "data_type": "string"}]})
    assert same.json()["result"] == "unchanged"

    breaking = COLUMNS + [{"name": "note", "data_type": "string"}, {"name": "region", "data_type": "string", "nullable": False}]
    lab = (await belt_client.post(f"/api/v1/schemas/{sid}/check", headers=H(data_token), json={"columns": breaking})).json()
    assert lab["compatible"] is False and lab["violations"][0]["column"] == "region"

    refused = await belt_client.post(f"/api/v1/schemas/{sid}/versions", headers=H(data_token), json={"columns": breaking})
    assert refused.status_code == 409

    pending = await belt_client.post(f"/api/v1/schemas/{sid}/versions", headers=H(data_token),
                                     json={"columns": breaking, "request_approval": True, "change_note": "region required"})
    assert pending.json()["result"] == "pending_approval"
    v = pending.json()["version"]["version"]

    self_review = await belt_client.post(f"/api/v1/schemas/{sid}/versions/{v}/approve", headers=H(data_token))
    assert self_review.status_code == 403

    approved = await belt_client.post(f"/api/v1/schemas/{sid}/versions/{v}/approve", headers=H(reviewer_token))
    assert approved.status_code == 200 and approved.json()["status"] == "PUBLISHED"

    detail = (await belt_client.get(f"/api/v1/schemas/{sid}", headers=H(data_token))).json()
    assert detail["latest_version"] == 3 and [h["version"] for h in detail["history"]] == [3, 2, 1]
    diff = (await belt_client.get(f"/api/v1/schemas/{sid}/diff?from=1&to=3", headers=H(data_token))).json()
    assert {c["column"] for c in diff["changes"]} == {"note", "region"}

    val = (await belt_client.post(f"/api/v1/schemas/{sid}/validate", headers=H(data_token),
                                  json={"records": [{"order_id": 1, "email": "a@x.com", "region": "EU"}, {"order_id": 2, "email": "b@x.com"}]})).json()
    assert val["valid"] == 1 and val["rejected"] == 1


async def test_other_workspace_sees_nothing(belt_client: AsyncClient, data_token: str, outsider_token: str) -> None:
    schema = await _schema(belt_client, data_token, "secret.orders")
    bronze = await _bronze(belt_client, data_token, schema["id"])
    await belt_client.post(f"/api/v1/lakehouse/tables/{bronze['id']}/ingest", headers=H(data_token),
                           json={"idempotency_key": "batch-sec-01", "records": BATCH[:1]})
    for path in (f"/api/v1/schemas/{schema['id']}", f"/api/v1/lakehouse/tables/{bronze['id']}", f"/api/v1/lakehouse/tables/{bronze['id']}/preview"):
        assert (await belt_client.get(path, headers=H(outsider_token))).status_code == 404, path
    r = await belt_client.post(f"/api/v1/lakehouse/tables/{bronze['id']}/ingest", headers=H(outsider_token),
                               json={"idempotency_key": "batch-sec-02", "records": BATCH[:1]})
    assert r.status_code == 404
    assert (await belt_client.get("/api/v1/schemas", headers=H(outsider_token))).json() == []
    assert (await belt_client.get("/api/v1/lakehouse/tables", headers=H(outsider_token))).json() == []
    # the outsider's tables can't use the victim's schema either
    r = await belt_client.post("/api/v1/lakehouse/tables", headers=H(outsider_token), json={"namespace": "x", "name": "y", "schema_id": schema["id"]})
    assert r.status_code == 404


async def test_permissions_and_query_sandbox(belt_client: AsyncClient, data_token: str, unprivileged_token: str) -> None:
    r = await belt_client.post("/api/v1/schemas", headers=H(unprivileged_token), json={"dataset_key": "x.y", "columns": COLUMNS})
    assert r.status_code == 403
    assert (await belt_client.get("/api/v1/lakehouse/tables", headers=H(unprivileged_token))).status_code == 403

    for sql in ("CREATE TABLE t(i INT)", "SELECT 1; SELECT 2", "SELECT * FROM read_csv('/etc/passwd')"):
        r = await belt_client.post("/api/v1/warehouse/query", headers=H(data_token), json={"sql": sql})
        assert r.status_code == 400, sql
    hist = (await belt_client.get("/api/v1/warehouse/history", headers=H(data_token))).json()
    assert [h["status"] for h in hist[:3]] == ["failed"] * 3 and all(h["error"] for h in hist[:3])


async def test_bad_names_and_unknown_ids(belt_client: AsyncClient, data_token: str) -> None:
    schema = await _schema(belt_client, data_token, "shop.items")
    r = await belt_client.post("/api/v1/lakehouse/tables", headers=H(data_token), json={"namespace": "Shop;drop", "name": "x", "schema_id": schema["id"]})
    assert r.status_code == 422
    assert (await belt_client.get(f"/api/v1/lakehouse/tables/{uuid.uuid4()}", headers=H(data_token))).status_code == 404
    bronze = await _bronze(belt_client, data_token, schema["id"])
    r = await belt_client.post(f"/api/v1/lakehouse/tables/{bronze['id']}/publish", headers=H(data_token))
    assert r.status_code == 409  # only gold publishes


async def test_validate_and_ingest_read_the_same_csv_the_same_way(belt_client: AsyncClient, data_token: str) -> None:
    """BUG-004: Validate parsed CSV in the browser (numbers forced, cells split on
    every comma) while ingest read it on the server by declared type. Both now
    share the server's reader, so a batch passes Validate exactly when ingest takes it."""
    schema = await _schema(belt_client, data_token)
    table = await _bronze(belt_client, data_token, schema["id"])
    batch = (
        "order_id,email,country,amount\n"
        '1,"ops, team@x.com",44,10.5\n'  # quoted comma; "44" stays text in a string column
        "2,b@x.com,US,not-a-number\n"  # amount isn't a float: rejected by both
    )
    val = await belt_client.post(f"/api/v1/schemas/{schema['id']}/validate", headers=H(data_token), json={"csv": batch})
    assert val.status_code == 200, val.text
    assert (val.json()["valid"], val.json()["rejected"]) == (1, 1)
    assert "amount" in val.json()["errors"][0]["errors"][0]

    ingest = await belt_client.post(
        f"/api/v1/lakehouse/tables/{table['id']}/ingest",
        headers=H(data_token),
        json={"idempotency_key": "bug-004-same-csv", "csv": batch, "mode": "append"},
    )
    assert ingest.status_code == 200, ingest.text
    assert ingest.json()["commit"]["rows_written"] == 1

    both = await belt_client.post(
        f"/api/v1/schemas/{schema['id']}/validate", headers=H(data_token), json={"csv": batch, "records": []}
    )
    assert both.status_code == 422  # one input at a time
