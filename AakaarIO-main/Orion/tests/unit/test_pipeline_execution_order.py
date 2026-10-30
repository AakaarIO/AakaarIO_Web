"""Pipeline node execution order and failure propagation.

Acceptance: a valid DAG executes nodes strictly in dependency order —
asserted via real execution timestamps recorded by the executor, not merely
"it finished successfully."
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest

from apps.databelt_api.pipelines.dag import DagEdgeRef
from workers.pipeline_worker.executor import NodeOutcome, execute_pipeline


def e(a: str, b: str) -> DagEdgeRef:
    return DagEdgeRef(from_key=a, to_key=b)


class _FakeClock:
    """A deterministic, strictly-increasing clock — each call advances by
    one second, so execution order is unambiguous from timestamps alone
    (a real wall clock could tie under fast in-process execution)."""

    def __init__(self) -> None:
        self._now = datetime(2026, 1, 1, tzinfo=UTC)

    def __call__(self) -> datetime:
        current = self._now
        self._now += timedelta(seconds=1)
        return current


def test_linear_dag_executes_in_order() -> None:
    calls: list[str] = []

    def run_node(key: str) -> NodeOutcome:
        calls.append(key)
        return NodeOutcome.SUCCESS

    result = execute_pipeline(
        {"extract", "transform", "load"},
        [e("extract", "transform"), e("transform", "load")],
        run_node=run_node,
        clock=_FakeClock(),
    )

    assert calls == ["extract", "transform", "load"]
    assert result.succeeded


def test_execution_timestamps_prove_dependency_order_not_just_call_order() -> None:
    """The actual acceptance criterion: assert on timestamps, since a buggy
    executor could call nodes in the right order but run them concurrently
    in a way that violates 'only after upstream SUCCESS'."""
    result = execute_pipeline(
        {"a", "b", "c"},
        [e("a", "b"), e("b", "c")],
        run_node=lambda key: NodeOutcome.SUCCESS,
        clock=_FakeClock(),
    )
    by_key = {ex.node_key: ex for ex in result.executions}
    assert by_key["a"].finished_at <= by_key["b"].started_at
    assert by_key["b"].finished_at <= by_key["c"].started_at


def test_independent_branches_of_a_diamond_both_run_after_the_root() -> None:
    result = execute_pipeline(
        {"a", "b", "c", "d"},
        [e("a", "b"), e("a", "c"), e("b", "d"), e("c", "d")],
        run_node=lambda key: NodeOutcome.SUCCESS,
        clock=_FakeClock(),
    )
    by_key = {ex.node_key: ex for ex in result.executions}
    assert by_key["a"].finished_at <= by_key["b"].started_at
    assert by_key["a"].finished_at <= by_key["c"].started_at
    assert by_key["b"].finished_at <= by_key["d"].started_at
    assert by_key["c"].finished_at <= by_key["d"].started_at


def test_a_failed_node_skips_its_dependents_not_the_whole_pipeline() -> None:
    def run_node(key: str) -> NodeOutcome:
        return NodeOutcome.FAILED if key == "quality_check" else NodeOutcome.SUCCESS

    # extract -> quality_check -> warehouse_load
    #         -> unrelated_branch (no dependency on quality_check)
    result = execute_pipeline(
        {"extract", "quality_check", "warehouse_load", "unrelated_branch"},
        [
            e("extract", "quality_check"),
            e("quality_check", "warehouse_load"),
            e("extract", "unrelated_branch"),
        ],
        run_node=run_node,
        clock=_FakeClock(),
    )

    executed_keys = {ex.node_key for ex in result.executions}
    assert "warehouse_load" not in executed_keys  # never ran
    assert result.skipped == ["warehouse_load"]
    assert "unrelated_branch" in executed_keys  # unaffected branch still ran
    assert not result.succeeded


def test_a_node_that_raises_is_recorded_as_failed_not_propagated() -> None:
    def run_node(key: str) -> NodeOutcome:
        if key == "boom":
            raise RuntimeError("simulated node crash")
        return NodeOutcome.SUCCESS

    result = execute_pipeline(
        {"start", "boom", "after"},
        [e("start", "boom"), e("boom", "after")],
        run_node=run_node,
        clock=_FakeClock(),
    )  # must not raise

    by_key = {ex.node_key: ex for ex in result.executions}
    assert by_key["boom"].outcome is NodeOutcome.FAILED
    assert "after" not in {ex.node_key for ex in result.executions}
    assert result.skipped == ["after"]


def test_multiple_independent_roots_all_execute() -> None:
    result = execute_pipeline(
        {"a", "b"}, [], run_node=lambda key: NodeOutcome.SUCCESS, clock=_FakeClock()
    )
    assert {ex.node_key for ex in result.executions} == {"a", "b"}
    assert result.succeeded


def test_empty_pipeline_succeeds_trivially() -> None:
    result = execute_pipeline(set(), [], run_node=lambda key: NodeOutcome.SUCCESS)
    assert result.executions == []
    assert result.skipped == []
    assert result.succeeded


@pytest.mark.parametrize("failing_node", ["a", "b", "c"])
def test_failure_at_any_point_in_a_chain_stops_everything_downstream(failing_node: str) -> None:
    def run_node(key: str) -> NodeOutcome:
        return NodeOutcome.FAILED if key == failing_node else NodeOutcome.SUCCESS

    result = execute_pipeline(
        {"a", "b", "c"},
        [e("a", "b"), e("b", "c")],
        run_node=run_node,
        clock=_FakeClock(),
    )
    chain = ["a", "b", "c"]
    downstream = chain[chain.index(failing_node) + 1 :]
    assert result.skipped == downstream
