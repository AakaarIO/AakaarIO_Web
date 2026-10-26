"""SEC-001 regression: user SQL on the warehouse is sandboxed.

Before the fix, POST /api/v1/warehouse/query ran any DuckDB SQL: it read files
off the server, wrote files, listed directories, created tables and could ATTACH
another workspace's warehouse file. `execute_user_query` must refuse all of that
while ordinary analytical SELECTs keep working."""

from __future__ import annotations

import pytest

from apps.databelt_api.warehouse.base import ColumnDef, WarehouseError
from apps.databelt_api.warehouse.duckdb_adapter import DuckDBWarehouseAdapter


@pytest.fixture
def adapter(tmp_path):
    a = DuckDBWarehouseAdapter(db_path=str(tmp_path / "ws_a.duckdb"))
    a.create_database("analytics")
    a.create_schema("analytics", "gold")
    a.create_table("analytics", "gold", "orders", [ColumnDef("id", "integer"), ColumnDef("amount", "float")])
    a.load_records("analytics", "gold", "orders", [{"id": i, "amount": float(i * 10)} for i in range(1, 6)])
    return a


@pytest.fixture
def secret(tmp_path):
    p = tmp_path / "secret.csv"
    p.write_text("secret\nTOP-SECRET\n")
    return str(p).replace("\\", "/")


def run(adapter, sql, **kw):
    return adapter.execute_user_query(sql, timeout_s=kw.get("timeout_s", 10), max_rows=kw.get("max_rows", 100))


def test_ordinary_queries_still_work(adapter):
    r = run(adapter, 'SELECT count(*) AS n, sum(amount) AS total FROM analytics.gold.orders')
    assert r.rows == [(5, 150.0)] and r.columns == ["n", "total"]
    with_cte = run(adapter, "WITH t AS (SELECT * FROM analytics.gold.orders) SELECT max(id) FROM t")
    assert with_cte.rows == [(5,)]
    assert run(adapter, "EXPLAIN SELECT * FROM analytics.gold.orders").rows


@pytest.mark.parametrize("sql", [
    "SELECT * FROM read_csv_auto('{secret}')",
    "SELECT * FROM read_text('{secret}')",
    "SELECT count(*) FROM glob('{dir}/*')",
])
def test_server_files_cannot_be_read(adapter, secret, sql):
    with pytest.raises(WarehouseError):
        run(adapter, sql.format(secret=secret, dir=secret.rsplit("/", 1)[0]))


@pytest.mark.parametrize("sql", [
    "COPY (SELECT 1) TO 'out.csv'",
    "CREATE TABLE x AS SELECT 1",
    "DROP TABLE analytics.gold.orders",
    "INSERT INTO analytics.gold.orders VALUES (9, 1.0)",
    "ATTACH 'other_workspace.duckdb' AS other",
    "SET enable_external_access = true",
    "INSTALL httpfs",
    "PRAGMA enable_external_access",
    "SELECT 1; DROP TABLE analytics.gold.orders",
    "/* a comment */ DELETE FROM analytics.gold.orders",
])
def test_writes_attach_and_settings_are_refused(adapter, sql):
    with pytest.raises(WarehouseError):
        run(adapter, sql)
    assert run(adapter, "SELECT count(*) FROM analytics.gold.orders").rows == [(5,)], "data must be untouched"


def test_another_workspaces_warehouse_cannot_be_attached(adapter, tmp_path):
    other = DuckDBWarehouseAdapter(db_path=str(tmp_path / "ws_b.duckdb"))
    other.create_database("private")
    path = str(tmp_path / "ws_b" / "private.duckdb").replace("\\", "/")
    with pytest.raises(WarehouseError):
        run(adapter, f"SELECT * FROM '{path}'")


def test_row_cap_marks_truncation(adapter):
    r = run(adapter, "SELECT * FROM range(5000)", max_rows=100)
    assert r.row_count == 100 and r.truncated
    assert not run(adapter, "SELECT 1").truncated


def test_long_queries_are_interrupted(adapter):
    with pytest.raises(WarehouseError, match="timed out"):
        run(adapter, "SELECT count(*) FROM range(10000000000) a, range(1000) b", timeout_s=0.5)
