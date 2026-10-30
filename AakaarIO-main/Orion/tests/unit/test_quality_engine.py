"""Quality policy application and the composite score.

Acceptance: a FAIL policy stops the pipeline before the Warehouse load step;
a QUARANTINE policy routes bad rows to a side table while good rows proceed.
"""

from __future__ import annotations

import pytest

from apps.databelt_api.pipelines.dag import DagEdgeRef
from apps.databelt_api.quality.engine import (
    QualityFailureError,
    QualityPolicy,
    QualityRule,
    QualityRuleType,
    run_quality_checks,
)
from workers.pipeline_worker.executor import NodeOutcome, execute_pipeline

RECORDS = [
    {"id": "1", "email": "a@x.com"},
    {"id": "2", "email": None},
    {"id": "3", "email": "c@x.com"},
]


def test_warn_policy_lets_everything_through() -> None:
    rule = QualityRule(
        name="email present",
        rule_type=QualityRuleType.NULL,
        policy=QualityPolicy.WARN,
        config={"column": "email"},
    )
    report = run_quality_checks(RECORDS, [rule])
    assert len(report.clean_records) == 3  # nothing removed
    assert report.quarantined_records == []
    assert report.outcomes[0].triggered is True  # the failure was still recorded


def test_fail_policy_raises_and_names_the_rule() -> None:
    rule = QualityRule(
        name="email present",
        rule_type=QualityRuleType.NULL,
        policy=QualityPolicy.FAIL,
        config={"column": "email"},
    )
    with pytest.raises(QualityFailureError, match="email present") as excinfo:
        run_quality_checks(RECORDS, [rule])
    assert excinfo.value.result.failed_count == 1


def test_quarantine_policy_splits_good_from_bad() -> None:
    rule = QualityRule(
        name="email present",
        rule_type=QualityRuleType.NULL,
        policy=QualityPolicy.QUARANTINE,
        config={"column": "email"},
    )
    report = run_quality_checks(RECORDS, [rule])
    assert [r["id"] for r in report.clean_records] == ["1", "3"]
    assert [r["id"] for r in report.quarantined_records] == ["2"]


def test_auto_fix_null_fills_the_configured_value() -> None:
    rule = QualityRule(
        name="email present",
        rule_type=QualityRuleType.NULL,
        policy=QualityPolicy.AUTO_FIX,
        config={"column": "email", "fill_value": "unknown@x.com"},
    )
    report = run_quality_checks(RECORDS, [rule])
    assert len(report.clean_records) == 3  # nothing dropped, just repaired
    by_id = {r["id"]: r for r in report.clean_records}
    assert by_id["2"]["email"] == "unknown@x.com"


def test_auto_fix_duplicate_drops_the_repeats() -> None:
    records = [{"id": "1"}, {"id": "1"}, {"id": "2"}]
    rule = QualityRule(
        name="unique id",
        rule_type=QualityRuleType.UNIQUENESS,
        policy=QualityPolicy.AUTO_FIX,
        config={"column": "id"},
    )
    report = run_quality_checks(records, [rule])
    assert [r["id"] for r in report.clean_records] == ["1", "2"]


def test_auto_fix_with_no_defined_repair_behaves_like_warn() -> None:
    rule = QualityRule(
        name="valid range",
        rule_type=QualityRuleType.RANGE,
        policy=QualityPolicy.AUTO_FIX,
        config={"column": "n", "minimum": 0, "maximum": 10},
    )
    records = [{"n": "5"}, {"n": "-1"}]
    report = run_quality_checks(records, [rule])
    assert len(report.clean_records) == 2  # untouched, not silently dropped


def test_quarantine_then_auto_fix_compose_across_rules() -> None:
    """Multiple rules apply in order, each acting on what the previous one
    left in `working` — proves the engine chains policies, not just applies
    one rule in isolation."""
    records = [
        {"id": "1", "email": "a@x.com"},
        {"id": "1", "email": "dup@x.com"},  # duplicate id -> quarantined
        {"id": "2", "email": None},  # will be auto-fixed
    ]
    rules = [
        QualityRule(
            name="unique id",
            rule_type=QualityRuleType.UNIQUENESS,
            policy=QualityPolicy.QUARANTINE,
            config={"column": "id"},
        ),
        QualityRule(
            name="email present",
            rule_type=QualityRuleType.NULL,
            policy=QualityPolicy.AUTO_FIX,
            config={"column": "email", "fill_value": "unknown@x.com"},
        ),
    ]
    report = run_quality_checks(records, rules)
    assert [r["id"] for r in report.quarantined_records] == ["1"]
    remaining_ids = [r["id"] for r in report.clean_records]
    assert remaining_ids == ["1", "2"]
    by_id = {r["id"]: r for r in report.clean_records}
    assert by_id["2"]["email"] == "unknown@x.com"


def test_composite_score_only_covers_configured_dimensions() -> None:
    rule = QualityRule(
        name="email present",
        rule_type=QualityRuleType.NULL,
        policy=QualityPolicy.WARN,
        config={"column": "email"},
    )
    report = run_quality_checks(RECORDS, [rule])
    assert set(report.score) == {"completeness"}  # no uniqueness/validity/freshness rule configured
    assert report.score["completeness"] == pytest.approx(2 / 3)


def test_composite_score_averages_multiple_rules_in_the_same_dimension() -> None:
    records = [{"a": "1", "b": "2"}, {"a": None, "b": "2"}, {"a": "1", "b": None}]
    rules = [
        QualityRule(
            name="a present",
            rule_type=QualityRuleType.NULL,
            policy=QualityPolicy.WARN,
            config={"column": "a"},
        ),
        QualityRule(
            name="b present",
            rule_type=QualityRuleType.NULL,
            policy=QualityPolicy.WARN,
            config={"column": "b"},
        ),
    ]
    report = run_quality_checks(records, rules)
    # a: 2/3 pass, b: 2/3 pass -> completeness averages to 2/3
    assert report.score["completeness"] == pytest.approx(2 / 3)


def test_perfect_data_scores_one_hundred_percent() -> None:
    rule = QualityRule(
        name="email present",
        rule_type=QualityRuleType.NULL,
        policy=QualityPolicy.WARN,
        config={"column": "email"},
    )
    report = run_quality_checks([{"email": "a@x.com"}, {"email": "b@x.com"}], [rule])
    assert report.overall_score == 1.0


# ── the actual acceptance criterion, end to end through the executor ──────


def test_fail_policy_stops_the_pipeline_before_warehouse_load() -> None:
    """The literal acceptance criterion, wired through the real pipeline
    executor: a quality node with a FAIL rule must prevent the downstream
    warehouse_load node from ever running."""

    def run_node(key: str) -> NodeOutcome:
        if key == "quality_check":
            rule = QualityRule(
                name="email present",
                rule_type=QualityRuleType.NULL,
                policy=QualityPolicy.FAIL,
                config={"column": "email"},
            )
            run_quality_checks(RECORDS, [rule])  # raises QualityFailureError
        return NodeOutcome.SUCCESS

    result = execute_pipeline(
        {"extract", "quality_check", "warehouse_load"},
        [DagEdgeRef("extract", "quality_check"), DagEdgeRef("quality_check", "warehouse_load")],
        run_node=run_node,
    )

    executed = {e.node_key for e in result.executions}
    assert "warehouse_load" not in executed
    assert result.skipped == ["warehouse_load"]
    by_key = {e.node_key: e for e in result.executions}
    assert by_key["quality_check"].outcome is NodeOutcome.FAILED
    assert not result.succeeded


def test_quarantine_policy_does_not_stop_the_pipeline() -> None:
    """Contrast case: QUARANTINE must let the pipeline continue (unlike
    FAIL), with the routing itself handled inside the quality node."""
    captured: dict[str, object] = {}

    def run_node(key: str) -> NodeOutcome:
        if key == "quality_check":
            rule = QualityRule(
                name="email present",
                rule_type=QualityRuleType.NULL,
                policy=QualityPolicy.QUARANTINE,
                config={"column": "email"},
            )
            report = run_quality_checks(RECORDS, [rule])
            captured["clean"] = report.clean_records
            captured["quarantined"] = report.quarantined_records
        return NodeOutcome.SUCCESS

    result = execute_pipeline(
        {"extract", "quality_check", "warehouse_load"},
        [DagEdgeRef("extract", "quality_check"), DagEdgeRef("quality_check", "warehouse_load")],
        run_node=run_node,
    )

    assert result.succeeded
    assert "warehouse_load" in {e.node_key for e in result.executions}
    assert len(captured["clean"]) == 2  # type: ignore[arg-type]
    assert len(captured["quarantined"]) == 1  # type: ignore[arg-type]
