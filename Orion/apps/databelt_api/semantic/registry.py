"""The metric registry: one mutable, in-process source of truth for what
"Revenue" (or any other named metric) means.

`registry` (the module-level singleton at the bottom of this file) is the
one object every caller shares — the semantic API router
(`apps.databelt_api.routers.semantic`) and CRM Analytics
(`apps.crm_api.routers.analytics`) both call `SemanticQueryService`
constructed around this same registry, never a copy of it. That is what
makes the second acceptance criterion ("changing a metric's definition
changes results for every caller") true by construction rather than by
convention: there is exactly one `MetricDefinition` object per name, and
every caller resolves it through the same `.get()`.
"""

from __future__ import annotations

from dataclasses import dataclass

Aggregation = str  # "SUM" | "COUNT" | "AVG" | "COUNT_DISTINCT"


class MetricError(Exception):
    """An unknown metric name, or an invalid definition."""


@dataclass(frozen=True, slots=True)
class MetricDefinition:
    name: str
    description: str
    database: str
    schema: str
    table: str
    measure_column: str
    aggregation: Aggregation
    # Raw SQL predicate fragments ANDed together, e.g. ("stage = 'WON'",).
    # Deliberately not parameterised — every fragment here is
    # operator-authored (registered in code or by an admin), never
    # end-user input, the same trust boundary `quality.checks.check_
    # custom_sql`'s SQL documents for its own author.
    filters: tuple[str, ...] = ()
    # Columns eligible as GROUP BY dimensions when a caller requests them.
    dimensions: tuple[str, ...] = ()


class MetricRegistry:
    """A plain, mutable dict wrapper — deliberately not backed by Postgres
    in this phase (see PHASE_SUMMARY.md's Scope decisions): the acceptance
    criterion is about there being *one* definition all callers share, not
    about persistence, and an in-process registry proves the former
    directly and offline."""

    def __init__(self) -> None:
        self._metrics: dict[str, MetricDefinition] = {}

    def register(self, metric: MetricDefinition) -> None:
        self._metrics[metric.name] = metric

    def get(self, name: str) -> MetricDefinition:
        metric = self._metrics.get(name)
        if metric is None:
            raise MetricError(f"unknown metric '{name}'")
        return metric

    def list(self) -> list[MetricDefinition]:
        return list(self._metrics.values())


#: The shared instance every caller imports. `registry.register(...)` with
#: a redefined name mutates this same object in place — every module that
#: did `from apps.databelt_api.semantic.registry import registry` sees the
#: change immediately, with no re-import needed.
registry = MetricRegistry()

__all__ = ["Aggregation", "MetricDefinition", "MetricError", "MetricRegistry", "registry"]
