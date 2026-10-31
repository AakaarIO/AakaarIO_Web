"""Phase 6's first acceptance criterion, proven directly: a CSV driven
through ingestion -> Bronze -> Silver -> Gold -> Warehouse, and the
resulting table is query-able via the Warehouse adapter with correct row
counts and types.

This bypasses the Postgres-backed pipeline/DAG orchestration entirely (that
layer is exercised, unverified without infra, by
`tests/integration/test_lakehouse_pipeline.py`) and instead chains the pure
modules directly — the same "prove the real behaviour without
infrastructure" pattern every phase of this project has used.
"""

from __future__ import annotations

import csv
import uuid
from pathlib import Path

import pytest

from apps.databelt_api.connectors.csv_connector import CsvConnector
from apps.databelt_api.lakehouse import medallion
from apps.databelt_api.transforms.sql_runner import SqlTransformRunner
from apps.databelt_api.warehouse.base import ColumnDef
from apps.databelt_api.warehouse.duckdb_adapter import DuckDBWarehouseAdapter, scratch_database_name
from shared.config.settings import get_settings


@pytest.fixture(autouse=True)
def _lakehouse_base(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    get_settings.cache_clear()
    monkeypatch.setenv("ORION_LAKEHOUSE_BASE_URI", str(tmp_path / "lakehouse").replace("\\", "/"))
    yield
    get_settings.cache_clear()


def test_csv_through_bronze_silver_gold_warehouse_with_correct_rows_and_types(
    tmp_path: Path,
) -> None:
    csv_path = tmp_path / "customers.csv"
    with csv_path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.writer(handle)
        writer.writerow(["id", "email", "amount"])
        writer.writerow(["1", "a@x.com", "9.99"])
        writer.writerow(["2", "b@x.com", "125.00"])
        writer.writerow(["3", "c@x.com", "42.50"])

    # ── ingestion ────────────────────────────────────────────────────────
    connector = CsvConnector(file_path=str(csv_path))
    records: list[dict[str, object]] = []
    for batch in connector.read_chunks(chunk_size=100):
        records.extend(batch.records)
    assert len(records) == 3

    workspace_id = uuid.uuid4()
    dataset_key = "customers"

    # ── Bronze ───────────────────────────────────────────────────────────
    bronze_write = medallion.ingest_to_bronze(workspace_id, dataset_key, records)
    assert bronze_write.rows_written == 3

    # ── Silver: type and validate ───────────────────────────────────────
    runner = SqlTransformRunner()
    silver = medallion.promote_to_silver(
        workspace_id,
        dataset_key,
        runner=runner,
        config={
            "sql": (
                "SELECT CAST(id AS INTEGER) AS id, email, "
                "CAST(amount AS DOUBLE) AS amount FROM input"
            )
        },
    )
    assert silver.write.rows_written == 3
    assert all(isinstance(r["id"], int) for r in silver.transform.records)
    assert all(isinstance(r["amount"], float) for r in silver.transform.records)

    # ── Gold: business aggregation (only orders over $50) ──────────────
    gold = medallion.promote_to_gold(
        workspace_id,
        dataset_key,
        runner=runner,
        config={"sql": "SELECT id, email, amount FROM input WHERE amount > 50"},
    )
    assert gold.write.rows_written == 1
    assert gold.transform.records[0]["email"] == "b@x.com"

    # ── Warehouse: load Gold and query it back ─────────────────────────
    adapter = DuckDBWarehouseAdapter()
    db = scratch_database_name()
    adapter.create_database(db)
    adapter.create_schema(db, "gold")
    adapter.create_table(
        db,
        "gold",
        "customers",
        [ColumnDef("id", "integer"), ColumnDef("email", "string"), ColumnDef("amount", "float")],
    )
    loaded = adapter.load_records(db, "gold", "customers", gold.transform.records)
    assert loaded == 1

    result = adapter.execute_query(f'SELECT * FROM "{db}".gold.customers')
    assert result.row_count == 1
    assert result.to_dicts() == [{"id": 2, "email": "b@x.com", "amount": 125.0}]

    described = adapter.execute_query(f'DESCRIBE "{db}".gold.customers')
    types = {row[0]: row[1] for row in described.rows}
    assert types == {"id": "BIGINT", "email": "VARCHAR", "amount": "DOUBLE"}
