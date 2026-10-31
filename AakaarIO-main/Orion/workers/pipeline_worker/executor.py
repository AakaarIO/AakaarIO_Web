"""The dependency-ordered pipeline execution loop — pure, like
`workers.ingestion_worker.engine`: no Celery, no database, no ORM rows. It
takes node keys, edges, and a `run_node` callback, and advances level by
level using `apps.databelt_api.pipelines.dag.dependency_levels`.

"Advancing to dependents only once all upstream nodes reach SUCCESS" (the
phase's own wording) is exactly what a level-by-level walk gives you for
free: every node in level N only ever starts after every node in every
level < N has been run and inspected. A node whose *specific* upstream
dependency failed (as opposed to some unrelated node in an earlier level)
is additionally checked before it starts — see `_upstream_of`.

Kept independent of the database for the same reason as Phase 4's `ingest()`:
"nodes execute strictly in dependency order, assert execution timestamps"
is a claim about this loop's logic, not about Postgres or Celery being
reachable — so it is proven with a plain Python callback and no
infrastructure, in `tests/unit/test_pipeline_execution_order.py`.
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import Enum

from apps.databelt_api.pipelines.dag import DagEdgeRef, dependency_levels


class NodeOutcome(str, Enum):
    SUCCESS = "SUCCESS"
    FAILED = "FAILED"


@dataclass(frozen=True, slots=True)
class NodeExecution:
    node_key: str
    outcome: NodeOutcome
    started_at: datetime
    finished_at: datetime


@dataclass(frozen=True, slots=True)
class PipelineExecutionResult:
    executions: list[NodeExecution]
    skipped: list[str]  # nodes never started because an upstream node failed

    @property
    def succeeded(self) -> bool:
        return all(e.outcome is NodeOutcome.SUCCESS for e in self.executions) and not self.skipped


#: Called once per node about to run; returns whether it succeeded. Every
#: exception the callable raises is treated as FAILED (never propagates) —
#: a single node's failure must not crash the whole executor, it must stop
#: propagation to that node's dependents while unrelated branches continue.
RunNode = Callable[[str], NodeOutcome]


def _upstream_of(edges: list[DagEdgeRef]) -> dict[str, set[str]]:
    upstream: dict[str, set[str]] = {}
    for edge in edges:
        upstream.setdefault(edge.to_key, set()).add(edge.from_key)
    return upstream


def execute_pipeline(
    node_keys: set[str],
    edges: list[DagEdgeRef],
    *,
    run_node: RunNode,
    clock: Callable[[], datetime] = lambda: datetime.now(UTC),
) -> PipelineExecutionResult:
    """Run every node in `node_keys` in dependency order.

    A node is skipped (never passed to `run_node`) if any of its direct
    upstream dependencies did not reach SUCCESS — failure does not
    propagate silently as a "ran but nobody checked," it is an explicit,
    named skip so the caller (and the Run's stored output) can distinguish
    "this step failed" from "this step never got a chance to run."
    """
    levels = dependency_levels(node_keys, edges)
    upstream = _upstream_of(edges)

    executions: list[NodeExecution] = []
    skipped: list[str] = []
    succeeded_keys: set[str] = set()

    for level in levels:
        for node_key in level:
            deps = upstream.get(node_key, set())
            if deps and not deps.issubset(succeeded_keys):
                skipped.append(node_key)
                continue

            started_at = clock()
            try:
                outcome = run_node(node_key)
            except Exception:
                outcome = NodeOutcome.FAILED
            finished_at = clock()

            executions.append(
                NodeExecution(
                    node_key=node_key,
                    outcome=outcome,
                    started_at=started_at,
                    finished_at=finished_at,
                )
            )
            if outcome is NodeOutcome.SUCCESS:
                succeeded_keys.add(node_key)

    return PipelineExecutionResult(executions=executions, skipped=skipped)


__all__ = ["NodeExecution", "NodeOutcome", "PipelineExecutionResult", "RunNode", "execute_pipeline"]
