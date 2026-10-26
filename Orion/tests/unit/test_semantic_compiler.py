"""`compile_metric_query` — pure, no Warehouse involved."""

from __future__ import annotations

import pytest

from apps.databelt_api.semantic.compiler import CompileError, Filter, compile_metric_query
from apps.databelt_api.semantic.registry import MetricDefinition

REVENUE = MetricDefinition(
    name="Revenue",
    description="Sum of won deal amounts",
    database="orion",
    schema="gold",
    table="deals",
    measure_column="amount",
    aggregation="SUM",
    filters=("stage = 'WON'",),
    dimensions=("region", "rep"),
)


def test_compiles_a_basic_aggregate_with_filter() -> None:
    sql = compile_metric_query(REVENUE)
    assert sql == "SELECT SUM(amount) AS value FROM orion.gold.deals WHERE (stage = 'WON')"


def test_compiles_with_requested_dimensions() -> None:
    sql = compile_metric_query(REVENUE, dimensions=["region"])
    assert sql == (
        "SELECT region, SUM(amount) AS value FROM orion.gold.deals "
        "WHERE (stage = 'WON') GROUP BY region"
    )


def test_compiles_with_extra_filters_anded_on_top() -> None:
    sql = compile_metric_query(REVENUE, filters=[Filter("region", "=", "EMEA")])
    assert "WHERE (stage = 'WON') AND (region = 'EMEA')" in sql


def test_caller_filter_values_are_literals_never_sql() -> None:
    sql = compile_metric_query(REVENUE, filters=[Filter("region", "=", "x'); DROP TABLE t; --"),
                                                 Filter("rep", "in", ["a", "b'c"])])
    assert "(region = 'x''); DROP TABLE t; --')" in sql and "(rep IN ('a', 'b''c'))" in sql


@pytest.mark.parametrize("bad", [
    Filter("amount", "=", 1),               # not a dimension
    Filter("region", "LIKE", "%"),          # not an operator
    Filter("region", "in", "EMEA"),         # 'in' needs a list
    Filter("region", "=", ["a"]),           # '=' needs one value
    Filter("region", "=", float("nan")),
    Filter("region", "=", {"a": 1}),
])
def test_bad_caller_filters_are_refused(bad) -> None:
    with pytest.raises(CompileError):
        compile_metric_query(REVENUE, filters=[bad])


def test_rejects_a_dimension_the_metric_does_not_allow() -> None:
    with pytest.raises(CompileError):
        compile_metric_query(REVENUE, dimensions=["not_a_real_dimension"])


def test_rejects_unsupported_aggregation() -> None:
    bad = MetricDefinition(
        name="Bad",
        description="",
        database="orion",
        schema="gold",
        table="deals",
        measure_column="amount",
        aggregation="MEDIAN",
    )
    with pytest.raises(CompileError):
        compile_metric_query(bad)


def test_rejects_invalid_identifier() -> None:
    bad = MetricDefinition(
        name="Bad",
        description="",
        database="orion",
        schema="gold",
        table="deals; DROP TABLE deals",
        measure_column="amount",
        aggregation="SUM",
    )
    with pytest.raises(CompileError):
        compile_metric_query(bad)


def test_no_filters_no_dimensions_produces_minimal_sql() -> None:
    metric = MetricDefinition(
        name="Count",
        description="",
        database="orion",
        schema="gold",
        table="deals",
        measure_column="id",
        aggregation="COUNT",
    )
    assert compile_metric_query(metric) == "SELECT COUNT(id) AS value FROM orion.gold.deals"


def test_count_distinct() -> None:
    metric = MetricDefinition(
        name="UniqueCustomers",
        description="",
        database="orion",
        schema="gold",
        table="deals",
        measure_column="customer_id",
        aggregation="COUNT_DISTINCT",
    )
    sql = compile_metric_query(metric)
    assert "COUNT(DISTINCT customer_id)" in sql
