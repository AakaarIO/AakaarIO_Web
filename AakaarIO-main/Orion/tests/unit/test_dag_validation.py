"""DAG cycle rejection and topological ordering.

Acceptance: a DAG containing a cycle is rejected with a clear validation
error — proven directly, no database, since the acceptance criterion is
about "save time," which in the real Service is this function called
before any row is written.
"""

from __future__ import annotations

import pytest

from apps.databelt_api.pipelines.dag import (
    DagEdgeRef,
    DagValidationError,
    dependency_levels,
    topological_order,
    validate_dag,
)


def e(a: str, b: str) -> DagEdgeRef:
    return DagEdgeRef(from_key=a, to_key=b)


def test_linear_dag_orders_correctly() -> None:
    order = topological_order({"a", "b", "c"}, [e("a", "b"), e("b", "c")])
    assert order == ["a", "b", "c"]


def test_diamond_dag_respects_all_dependencies() -> None:
    #   a
    #  / \
    # b   c
    #  \ /
    #   d
    order = topological_order(
        {"a", "b", "c", "d"}, [e("a", "b"), e("a", "c"), e("b", "d"), e("c", "d")]
    )
    assert order.index("a") < order.index("b")
    assert order.index("a") < order.index("c")
    assert order.index("b") < order.index("d")
    assert order.index("c") < order.index("d")


def test_disconnected_nodes_all_appear() -> None:
    order = topological_order({"a", "b", "isolated"}, [e("a", "b")])
    assert set(order) == {"a", "b", "isolated"}


def test_direct_two_cycle_is_rejected() -> None:
    with pytest.raises(DagValidationError, match="cycle"):
        validate_dag({"a", "b"}, [e("a", "b"), e("b", "a")])


def test_longer_cycle_is_rejected() -> None:
    with pytest.raises(DagValidationError, match="cycle"):
        validate_dag({"a", "b", "c"}, [e("a", "b"), e("b", "c"), e("c", "a")])


def test_cycle_error_names_the_involved_nodes() -> None:
    """Not just 'a cycle exists' — which nodes, so a UI can highlight them."""
    with pytest.raises(DagValidationError) as excinfo:
        validate_dag({"a", "b", "c"}, [e("a", "b"), e("b", "c"), e("c", "a")])
    message = str(excinfo.value)
    for node in ("a", "b", "c"):
        assert node in message


def test_self_loop_is_rejected() -> None:
    with pytest.raises(DagValidationError, match="itself"):
        validate_dag({"a"}, [e("a", "a")])


def test_cycle_off_to_the_side_of_a_valid_subgraph_is_still_caught() -> None:
    """A cycle among b/c must not be hidden by a/d being perfectly valid."""
    with pytest.raises(DagValidationError, match="cycle"):
        validate_dag({"a", "b", "c", "d"}, [e("a", "b"), e("b", "c"), e("c", "b"), e("c", "d")])


def test_edge_to_unknown_node_is_rejected() -> None:
    with pytest.raises(DagValidationError, match="unknown node"):
        validate_dag({"a"}, [e("a", "does-not-exist")])


def test_valid_dag_passes_without_raising() -> None:
    validate_dag({"a", "b", "c"}, [e("a", "b"), e("b", "c")])  # must not raise


# ── dependency_levels (what the executor actually uses) ────────────────────


def test_dependency_levels_groups_independent_nodes_together() -> None:
    #   a       (level 0)
    #  / \
    # b   c     (level 1, independent of each other)
    #  \ /
    #   d       (level 2)
    levels = dependency_levels(
        {"a", "b", "c", "d"}, [e("a", "b"), e("a", "c"), e("b", "d"), e("c", "d")]
    )
    assert levels == [["a"], ["b", "c"], ["d"]]


def test_dependency_levels_on_a_cycle_raises() -> None:
    with pytest.raises(DagValidationError, match="cycle"):
        dependency_levels({"a", "b"}, [e("a", "b"), e("b", "a")])


def test_dependency_levels_with_no_edges_is_one_level() -> None:
    levels = dependency_levels({"a", "b", "c"}, [])
    assert levels == [["a", "b", "c"]]
