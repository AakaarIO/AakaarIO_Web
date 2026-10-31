"""Bronze -> Silver -> Gold, proven end to end against a real (local
filesystem) Delta Lake, no infrastructure beyond `tmp_path` — this is the
direct proof behind Phase 6's first acceptance criterion, one layer below
the DB-dependent pipeline-node wiring in `workers.pipeline_worker.tasks`.
"""

from __future__ import annotations

import uuid
from pathlib import Path

import pytest

from apps.databelt_api.lakehouse import medallion
from apps.databelt_api.lakehouse.delta_writer import read_records, table_exists
from apps.databelt_api.lakehouse.paths import bronze_path, gold_path, silver_path
from apps.databelt_api.transforms.sql_runner import SqlTransformRunner
from shared.config.settings import get_settings


@pytest.fixture(autouse=True)
def _lakehouse_base(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    get_settings.cache_clear()
    monkeypatch.setenv("ORION_LAKEHOUSE_BASE_URI", str(tmp_path).replace("\\", "/"))
    yield
    get_settings.cache_clear()


def test_ingest_to_bronze_lands_raw_records() -> None:
    workspace_id = uuid.uuid4()
    written = medallion.ingest_to_bronze(
        workspace_id, "customers", [{"id": "1", "email": "a@x.com"}]
    )
    assert written.rows_written == 1
    assert read_records(bronze_path(workspace_id, "customers")) == [{"id": "1", "email": "a@x.com"}]


def test_promote_to_silver_applies_transform_and_types() -> None:
    workspace_id = uuid.uuid4()
    medallion.ingest_to_bronze(
        workspace_id,
        "orders",
        [{"id": "1", "amount": "9.99"}, {"id": "2", "amount": "19.99"}],
    )

    result = medallion.promote_to_silver(
        workspace_id,
        "orders",
        runner=SqlTransformRunner(),
        config={
            "sql": "SELECT CAST(id AS INTEGER) AS id, CAST(amount AS DOUBLE) AS amount FROM input"
        },
    )

    assert result.write.rows_written == 2
    silver = read_records(silver_path(workspace_id, "orders"))
    assert {r["id"] for r in silver} == {1, 2}
    assert all(isinstance(r["amount"], float) for r in silver)


def test_promote_to_gold_reads_from_silver_not_bronze() -> None:
    workspace_id = uuid.uuid4()
    medallion.ingest_to_bronze(workspace_id, "orders", [{"id": "1", "amount": "9.99"}])
    medallion.promote_to_silver(
        workspace_id,
        "orders",
        runner=SqlTransformRunner(),
        config={"sql": "SELECT CAST(amount AS DOUBLE) AS amount FROM input"},
    )

    medallion.promote_to_gold(
        workspace_id,
        "orders",
        runner=SqlTransformRunner(),
        config={"sql": "SELECT amount * 100 AS amount_cents FROM input"},
    )

    gold = read_records(gold_path(workspace_id, "orders"))
    assert len(gold) == 1
    assert gold[0]["amount_cents"] == pytest.approx(999.0)


def test_promote_to_silver_overwrites_not_appends() -> None:
    workspace_id = uuid.uuid4()
    medallion.ingest_to_bronze(workspace_id, "orders", [{"id": "1"}])
    medallion.promote_to_silver(
        workspace_id, "orders", runner=SqlTransformRunner(), config={"sql": "SELECT * FROM input"}
    )
    # Re-promoting from the same (unchanged) Bronze must leave exactly one
    # row in Silver, not accumulate a second copy.
    medallion.promote_to_silver(
        workspace_id, "orders", runner=SqlTransformRunner(), config={"sql": "SELECT * FROM input"}
    )
    assert len(read_records(silver_path(workspace_id, "orders"))) == 1


def test_promoting_from_a_dataset_with_no_bronze_yet_is_empty_not_an_error() -> None:
    workspace_id = uuid.uuid4()
    assert not table_exists(bronze_path(workspace_id, "never-ingested"))
    result = medallion.promote_to_silver(
        workspace_id,
        "never-ingested",
        runner=SqlTransformRunner(),
        config={"sql": "SELECT * FROM input"},
    )
    assert result.write.rows_written == 0
