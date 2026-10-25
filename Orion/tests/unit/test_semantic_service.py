"""Phase 7's first two acceptance criteria, proven directly against a real
embedded Warehouse (DuckDB) — no Postgres needed, since the metric
definition here is supplied directly rather than resolved from the
`semantic_metrics` table (that DB-backed resolution path is exercised,
unverified without Postgres, in `tests/integration/test_semantic_api.py`).
"""

from __future__ import annotations

from apps.databelt_api.semantic.registry import MetricDefinition, MetricRegistry
from apps.databelt_api.semantic.service import SemanticQueryService, execute_metric
from apps.databelt_api.warehouse.base import ColumnDef
from apps.databelt_api.warehouse.duckdb_adapter import DuckDBWarehouseAdapter, scratch_database_name


def _seeded_adapter() -> tuple[DuckDBWarehouseAdapter, str]:
    adapter = DuckDBWarehouseAdapter()
    db = scratch_database_name()
    adapter.create_database(db)
    adapter.create_schema(db, "gold")
    adapter.create_table(
        db,
        "gold",
        "deals",
        [ColumnDef("id", "integer"), ColumnDef("amount", "float"), ColumnDef("stage", "string")],
    )
    adapter.load_records(
        db,
        "gold",
        "deals",
        [
            {"id": 1, "amount": 100.0, "stage": "WON"},
            {"id": 2, "amount": 250.5, "stage": "WON"},
            {"id": 3, "amount": 75.25, "stage": "LOST"},
            {"id": 4, "amount": 400.0, "stage": "WON"},
        ],
    )
    return adapter, db


def test_revenue_metric_matches_hand_written_sql_to_the_cent() -> None:
    """Acceptance criterion 1."""
    adapter, db = _seeded_adapter()
    registry = MetricRegistry()
    registry.register(
        MetricDefinition(
            name="Revenue",
            description="Sum of won deal amounts",
            database=db,
            schema="gold",
            table="deals",
            measure_column="amount",
            aggregation="SUM",
            filters=("stage = 'WON'",),
        )
    )

    result = SemanticQueryService(adapter, metric_registry=registry).query_metric("Revenue")
    hand_written = adapter.execute_query(
        f"SELECT SUM(amount) FROM \"{db}\".gold.deals WHERE stage = 'WON'"
    )

    assert result.rows == hand_written.rows
    assert result.rows[0][0] == 750.5


def test_redefining_a_metric_changes_results_for_every_caller() -> None:
    """Acceptance criterion 2, proven at the registry/compiler level: two
    independent `SemanticQueryService` instances (standing in for the two
    real callers, the semantic API and CRM Analytics) share one registry,
    so redefining "Revenue" changes what both return."""
    adapter, db = _seeded_adapter()
    registry = MetricRegistry()
    registry.register(
        MetricDefinition(
            name="Revenue",
            description="Sum of won deal amounts",
            database=db,
            schema="gold",
            table="deals",
            measure_column="amount",
            aggregation="SUM",
            filters=("stage = 'WON'",),
        )
    )

    semantic_api_caller = SemanticQueryService(adapter, metric_registry=registry)
    crm_analytics_caller = SemanticQueryService(adapter, metric_registry=registry)

    before_a = semantic_api_caller.query_metric("Revenue").rows[0][0]
    before_b = crm_analytics_caller.query_metric("Revenue").rows[0][0]
    assert before_a == before_b == 750.5

    # Redefine: now sum every deal regardless of stage.
    registry.register(
        MetricDefinition(
            name="Revenue",
            description="Sum of ALL deal amounts (redefined)",
            database=db,
            schema="gold",
            table="deals",
            measure_column="amount",
            aggregation="SUM",
            filters=(),
        )
    )

    after_a = semantic_api_caller.query_metric("Revenue").rows[0][0]
    after_b = crm_analytics_caller.query_metric("Revenue").rows[0][0]
    assert after_a == after_b == 825.75
    assert after_a != before_a


def test_execute_metric_is_the_shared_low_level_path() -> None:
    adapter, db = _seeded_adapter()
    metric = MetricDefinition(
        name="Revenue",
        description="",
        database=db,
        schema="gold",
        table="deals",
        measure_column="amount",
        aggregation="SUM",
        filters=("stage = 'WON'",),
    )
    result = execute_metric(adapter, metric)
    assert result.rows[0][0] == 750.5
