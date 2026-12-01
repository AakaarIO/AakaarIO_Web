"""Lakehouse engine (`lakehouse.tables`) and the warehouse connection rules it
relies on — real Delta tables and DuckDB files under tmp_path, no mocks."""

from __future__ import annotations

import uuid

import pytest

from apps.databelt_api.connectors.base import ColumnSchema as C
from apps.databelt_api.lakehouse import tables as T
from apps.databelt_api.warehouse.base import ColumnDef, WarehouseError
from apps.databelt_api.warehouse.factory import open_warehouse
from shared.config.settings import get_settings

COLS = [C("order_id", "integer", False), C("country", "string", True), C("amount", "float", True), C("at", "datetime", True)]
ROWS = [
    {"order_id": 1, "country": "IN", "amount": 10.0, "at": "2026-01-01T00:00:00Z"},
    {"order_id": 1, "country": "IN", "amount": 12.0, "at": "2026-01-02T00:00:00Z"},
    {"order_id": 2, "country": None, "amount": None, "at": None},
]


@pytest.fixture
def uri(tmp_path):
    return (tmp_path / "orders").as_posix()


def test_typed_write_keeps_declared_types_even_for_all_null_columns(uri):
    T.write(uri, T.to_arrow([{"order_id": 1}], COLS), key="k-typed", mode="append", operation="ingest")
    assert T.describe(uri)["columns"] == [{"name": "order_id", "data_type": "integer"}, {"name": "country", "data_type": "string"},
                                          {"name": "amount", "data_type": "float"}, {"name": "at", "data_type": "datetime"}]


def test_same_key_is_a_replay_not_a_second_write(uri):
    first = T.write(uri, T.to_arrow(ROWS, COLS), key="k-1", mode="append", operation="ingest")
    again = T.write(uri, T.to_arrow(ROWS, COLS), key="k-1", mode="append", operation="ingest")
    assert (first.replayed, again.replayed, again.version) == (False, True, first.version)
    assert T.describe(uri)["row_count"] == 3


def test_history_and_time_travel(uri):
    T.write(uri, T.to_arrow(ROWS, COLS), key="k-1", mode="append", operation="ingest")
    T.write(uri, T.to_arrow(ROWS[:1], COLS), key="k-2", mode="append", operation="ingest")
    assert [h["idempotency_key"] for h in T.history(uri)] == ["k-2", "k-1"]
    assert T.read(uri, version=0).num_rows == 3 and T.read(uri).num_rows == 4
    with pytest.raises(T.LakehouseError):
        T.read(uri, version=99)


def test_promotion_dedupes_to_latest_and_aggregates(uri):
    T.write(uri, T.to_arrow(ROWS, COLS), key="k-1", mode="append", operation="ingest")
    silver = T.transform(T.read(uri), {"dedupe_on": ["order_id"], "order_by": "at"})
    assert sorted((r["order_id"], r["amount"]) for r in silver.to_pylist()) == [(1, 12.0), (2, None)]
    gold = T.transform(T.read(uri), {"drop_nulls": ["country"], "group_by": ["country"],
                                     "metrics": [{"fn": "sum", "column": "amount", "as": "revenue"}, {"fn": "count", "as": "n"}]})
    assert gold.to_pylist() == [{"country": "IN", "revenue": 22.0, "n": 2}]


@pytest.mark.parametrize("spec", [
    {"group_by": ["country; DROP TABLE x"]},
    {"dedupe_on": ["ghost"]},
    {"metrics": [{"fn": "exec", "column": "amount"}]},
    {"metrics": [{"fn": "sum", "column": "amount", "as": 'x" FROM y --'}]},
    {"group_by": ["country"]},  # aggregation without a metric
])
def test_promotion_specs_never_reach_sql_unchecked(uri, spec):
    T.write(uri, T.to_arrow(ROWS, COLS), key="k-1", mode="append", operation="ingest")
    with pytest.raises(T.LakehouseError):
        T.transform(T.read(uri), spec)


def test_compaction_keeps_rows(uri):
    for i in range(3):
        T.write(uri, T.to_arrow(ROWS, COLS), key=f"k-{i}", mode="append", operation="ingest")
    out = T.compact(uri)
    assert out["files_before"] == 3 and out["files_after"] == 1 and out["rows"] == 9


@pytest.fixture
def warehouse_root(tmp_path, monkeypatch):
    monkeypatch.setenv("ORION_LAKEHOUSE_BASE_URI", tmp_path.as_posix())
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


def test_writer_still_works_after_a_sandboxed_query_in_the_same_process(warehouse_root):
    """The sandbox locks its configuration; it must be its own instance, or the
    next publish in this process can no longer ATTACH a database."""
    ws = uuid.uuid4()
    with open_warehouse(ws) as wh:
        wh.create_database("lakehouse")
        wh.create_schema("lakehouse", "shop")
        wh.create_table("lakehouse", "shop", "a", [ColumnDef("i", "integer")])
        wh.load_records("lakehouse", "shop", "a", [{"i": 1}])
    with open_warehouse(ws, read_only=True) as ro:
        assert ro.execute_user_query("SELECT i FROM lakehouse.shop.a", timeout_s=5, max_rows=10).rows == [(1,)]
        with pytest.raises(WarehouseError):
            ro.execute_user_query("SELECT * FROM read_csv('x.csv')", timeout_s=5, max_rows=10)
    with open_warehouse(ws) as wh:  # writer again: new database + table still possible
        wh.create_database("mart")
        wh.create_schema("mart", "s")
        wh.create_table("mart", "s", "b", [ColumnDef("j", "string")])
        assert wh.load_records("mart", "s", "b", [{"j": "x"}]) == 1
    with open_warehouse(ws, read_only=True) as ro:
        names = {r["name"] for r in ro.list_relations()}
        assert {"a", "b"} <= names


def test_read_only_connection_refuses_writes(warehouse_root):
    ws = uuid.uuid4()
    with open_warehouse(ws) as wh:
        wh.create_database("lakehouse")
        wh.create_schema("lakehouse", "shop")
        wh.create_table("lakehouse", "shop", "a", [ColumnDef("i", "integer")])
    with open_warehouse(ws, read_only=True) as ro, pytest.raises(Exception):
        ro.execute_query("INSERT INTO lakehouse.shop.a VALUES (2)")


def test_a_workspace_without_a_warehouse_yet_has_an_empty_catalog(warehouse_root):
    with open_warehouse(uuid.uuid4(), read_only=True) as ro:
        assert ro.list_relations() == []


def test_publishing_a_large_table_is_bulk_not_row_by_row(tmp_path):
    """BUG-026: load_records used executemany — 10k rows took 82 s, 50k over 8 minutes."""
    import time

    from apps.databelt_api.warehouse.duckdb_adapter import DuckDBWarehouseAdapter

    wh = DuckDBWarehouseAdapter(db_path=str(tmp_path / "ws.duckdb"))
    wh.create_database("lakehouse")
    wh.create_schema("lakehouse", "s")
    wh.create_table("lakehouse", "s", "t", [ColumnDef("id", "integer"), ColumnDef("amount", "float"), ColumnDef("note", "string"), ColumnDef("at", "datetime")])
    rows = [{"id": i, "amount": (i if i % 2 else i + 0.5), "note": None, "at": "2026-10-01T00:00:00"} for i in range(20_000)]
    started = time.perf_counter()
    assert wh.load_records("lakehouse", "s", "t", rows) == 20_000
    assert time.perf_counter() - started < 5
    out = wh.execute_query("SELECT count(*), sum(amount), count(note), min(\"at\") FROM lakehouse.s.t").rows[0]
    assert out[0] == 20_000 and out[2] == 0 and str(out[3]).startswith("2026-10-01")
    wh.close()


def test_promotion_accepts_mixed_case_column_names(uri):
    cols = [C("customerID", "string", False), C("Contract", "string", True),
            C("MonthlyCharges", "float", True), C("TotalCharges", "float", True)]
    rows = [
        {"customerID": "A", "Contract": "Month-to-month", "MonthlyCharges": 10.0, "TotalCharges": 10.0},
        {"customerID": "A", "Contract": "Month-to-month", "MonthlyCharges": 10.0, "TotalCharges": 10.0},
        {"customerID": "B", "Contract": "Month-to-month", "MonthlyCharges": 20.0, "TotalCharges": None},
        {"customerID": "C", "Contract": "Two year", "MonthlyCharges": 30.0, "TotalCharges": 300.0},
    ]
    T.write(uri, T.to_arrow(rows, cols), key="k-mixed", mode="append", operation="ingest")
    silver = T.transform(T.read(uri), {"dedupe_on": ["customerID"]})
    assert sorted(r["customerID"] for r in silver.to_pylist()) == ["A", "B", "C"]
    gold = T.transform(T.read(uri), {"dedupe_on": ["customerID"], "drop_nulls": ["TotalCharges"],
                                     "group_by": ["Contract"],
                                     "metrics": [{"fn": "sum", "column": "MonthlyCharges"}]})
    assert sorted((r["Contract"], r["sum_MonthlyCharges"]) for r in gold.to_pylist()) == [
        ("Month-to-month", 10.0), ("Two year", 30.0)]
