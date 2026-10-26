"""`DuckDBWarehouseAdapter` — the embedded, offline-provable implementation
of the Database -> Schema -> Table -> View interface, run for real: no
mocking of `WarehouseAdapter` itself, since DuckDB genuinely executes every
statement. `ClickHouseAdapter` implements the identical interface but needs
a live server, so it is not exercised here — see PHASE_SUMMARY.md.
"""

from __future__ import annotations

import pytest

from apps.databelt_api.warehouse.base import ColumnDef, WarehouseError
from apps.databelt_api.warehouse.duckdb_adapter import DuckDBWarehouseAdapter, scratch_database_name


def _adapter() -> tuple[DuckDBWarehouseAdapter, str]:
    adapter = DuckDBWarehouseAdapter()
    db = scratch_database_name()
    adapter.create_database(db)
    adapter.create_schema(db, "gold")
    return adapter, db


def test_full_hierarchy_and_query_round_trip() -> None:
    adapter, db = _adapter()
    adapter.create_table(
        db, "gold", "orders", [ColumnDef("id", "integer"), ColumnDef("total", "float")]
    )
    loaded = adapter.load_records(
        db, "gold", "orders", [{"id": 1, "total": 9.99}, {"id": 2, "total": 19.99}]
    )
    assert loaded == 2

    result = adapter.execute_query(f'SELECT * FROM "{db}".gold.orders ORDER BY id')
    assert result.row_count == 2
    assert result.columns == ["id", "total"]
    assert result.to_dicts() == [{"id": 1, "total": 9.99}, {"id": 2, "total": 19.99}]


def test_view_reflects_underlying_table() -> None:
    adapter, db = _adapter()
    adapter.create_table(
        db, "gold", "orders", [ColumnDef("id", "integer"), ColumnDef("total", "float")]
    )
    adapter.load_records(db, "gold", "orders", [{"id": 1, "total": 5.0}, {"id": 2, "total": 50.0}])
    adapter.create_view(
        db, "gold", "big_orders", f'SELECT * FROM "{db}".gold.orders WHERE total > 10'
    )

    result = adapter.execute_query(f'SELECT * FROM "{db}".gold.big_orders')
    assert result.to_dicts() == [{"id": 2, "total": 50.0}]


def test_column_types_are_correct_after_create_table() -> None:
    adapter, db = _adapter()
    adapter.create_table(
        db,
        "gold",
        "typed",
        [
            ColumnDef("a", "integer"),
            ColumnDef("b", "float"),
            ColumnDef("c", "string"),
            ColumnDef("d", "boolean"),
        ],
    )
    result = adapter.execute_query(f'DESCRIBE "{db}".gold.typed')
    types = {row[0]: row[1] for row in result.rows}
    assert types == {"a": "BIGINT", "b": "DOUBLE", "c": "VARCHAR", "d": "BOOLEAN"}


def test_query_history_records_every_query_success_and_failure() -> None:
    adapter, db = _adapter()
    adapter.create_table(db, "gold", "t", [ColumnDef("id", "integer")])
    adapter.execute_query(f'SELECT * FROM "{db}".gold.t')
    with pytest.raises(WarehouseError):
        adapter.execute_query("SELECT * FROM does_not_exist")

    history = adapter.query_history()
    assert len(history) == 2
    assert history[0].ok is True
    assert history[1].ok is False
    assert history[1].error is not None


def test_create_table_requires_at_least_one_column() -> None:
    adapter, db = _adapter()
    with pytest.raises(WarehouseError):
        adapter.create_table(db, "gold", "empty", [])


def test_load_records_into_empty_batch_is_a_noop() -> None:
    adapter, db = _adapter()
    adapter.create_table(db, "gold", "t", [ColumnDef("id", "integer")])
    assert adapter.load_records(db, "gold", "t", []) == 0


def test_rejects_non_identifier_names() -> None:
    adapter, db = _adapter()
    with pytest.raises(WarehouseError):
        adapter.create_table(db, "gold", "bad; drop table x", [ColumnDef("id", "integer")])
