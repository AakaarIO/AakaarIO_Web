"""DAG validation and execution ordering — pure graph algorithms, deliberately
independent of the database and of Celery.

Acceptance criterion: "a DAG containing a cycle is rejected at save time...
never reaches a Run." That means the validator has to be callable from the
Service layer *before* any row is written, which is exactly what a pure
function taking plain node/edge data (not ORM rows) gives you — no session,
no flush, no partial write to roll back if validation fails.

Both `validate_dag` and `topological_order` use Kahn's algorithm: repeatedly
remove nodes with in-degree zero. If nodes remain once no more can be
removed, the leftover nodes are exactly the ones on (or downstream of) a
cycle — that remainder is what makes a cycle error message able to name the
nodes involved, not just say "a cycle exists somewhere."
"""

from __future__ import annotations

from collections import defaultdict, deque
from dataclasses import dataclass


class DagValidationError(ValueError):
    """The DAG is not valid: a cycle, a dangling edge, or an isolated
    reference to a node that was never declared."""


@dataclass(frozen=True, slots=True)
class DagEdgeRef:
    from_key: str
    to_key: str


def _adjacency(
    node_keys: set[str], edges: list[DagEdgeRef]
) -> tuple[dict[str, list[str]], dict[str, int]]:
    for edge in edges:
        if edge.from_key not in node_keys:
            raise DagValidationError(f"edge references unknown node '{edge.from_key}'")
        if edge.to_key not in node_keys:
            raise DagValidationError(f"edge references unknown node '{edge.to_key}'")
        if edge.from_key == edge.to_key:
            raise DagValidationError(f"node '{edge.from_key}' has an edge to itself")

    successors: dict[str, list[str]] = defaultdict(list)
    in_degree: dict[str, int] = dict.fromkeys(node_keys, 0)
    for edge in edges:
        successors[edge.from_key].append(edge.to_key)
        in_degree[edge.to_key] += 1
    return successors, in_degree


def topological_order(node_keys: set[str], edges: list[DagEdgeRef]) -> list[str]:
    """Return node keys in a valid execution order (Kahn's algorithm).

    Raises `DagValidationError` if the graph contains a cycle. Ties (nodes
    with no dependency between them) are broken by key, purely so the
    ordering is deterministic and tests are not flaky — the pipeline
    executor does not rely on this tie-break for correctness, since it
    already advances an entire ready-set at once rather than one node at a
    time (see `workers.pipeline_worker.executor`).
    """
    successors, in_degree = _adjacency(node_keys, edges)
    ready = deque(sorted(key for key, degree in in_degree.items() if degree == 0))
    order: list[str] = []

    while ready:
        key = ready.popleft()
        order.append(key)
        for successor in sorted(successors[key]):
            in_degree[successor] -= 1
            if in_degree[successor] == 0:
                ready.append(successor)

    if len(order) != len(node_keys):
        remaining = sorted(node_keys - set(order))
        raise DagValidationError(f"DAG contains a cycle involving node(s): {', '.join(remaining)}")
    return order


def validate_dag(node_keys: set[str], edges: list[DagEdgeRef]) -> None:
    """Raise `DagValidationError` if the DAG is invalid; return None if it
    is fine. A thin, intention-revealing wrapper over `topological_order`
    for call sites that only care about validity, not the order itself."""
    topological_order(node_keys, edges)


def dependency_levels(node_keys: set[str], edges: list[DagEdgeRef]) -> list[list[str]]:
    """Group nodes into levels: level 0 has no dependencies, level N depends
    only on levels < N. Nodes within a level have no dependency relationship
    to each other and are exactly the set the executor can run concurrently.

    Distinct from `topological_order`, which flattens to one sequence — the
    executor needs the *grouping* to know what "all upstream nodes reached
    SUCCESS" means for a given node's readiness.
    """
    successors, in_degree = _adjacency(node_keys, edges)
    remaining = dict(in_degree)
    levels: list[list[str]] = []
    current = sorted(key for key, degree in remaining.items() if degree == 0)

    while current:
        levels.append(current)
        next_level: set[str] = set()
        for key in current:
            for successor in successors[key]:
                remaining[successor] -= 1
                if remaining[successor] == 0:
                    next_level.add(successor)
        current = sorted(next_level)

    processed = sum(len(level) for level in levels)
    if processed != len(node_keys):
        remaining_keys = sorted(node_keys - {key for level in levels for key in level})
        raise DagValidationError(
            f"DAG contains a cycle involving node(s): {', '.join(remaining_keys)}"
        )
    return levels


__all__ = [
    "DagEdgeRef",
    "DagValidationError",
    "dependency_levels",
    "topological_order",
    "validate_dag",
]
