"""The transform-runner interface every TRANSFORM node engine implements.

A pipeline's TRANSFORM node names an `engine` ("sql" | "python" | "polars" |
"dbt") in its config; `apps.databelt_api.transforms.factory.build_runner`
maps that string to a concrete `TransformRunner`. Callers (the pipeline
worker, tests) depend on this one interface, the same swappable-adapter
shape as `Connector` (Phase 4) and `WarehouseAdapter` (this phase).

global_rule 7: every runner here executes entirely inside the process that
calls it — no network call, no subprocess reaching outside the worker's own
image — and this module is only ever imported from `workers.pipeline_worker`,
never from a FastAPI process.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from typing import Any


class TransformError(Exception):
    """A transform's own config or user-authored code was invalid, or it
    raised while running — distinct from an infrastructure failure."""


@dataclass(frozen=True, slots=True)
class TransformResult:
    records: list[dict[str, Any]]
    row_count: int = field(init=False)

    def __post_init__(self) -> None:
        object.__setattr__(self, "row_count", len(self.records))


class TransformRunner(ABC):
    """Base for every transform engine type."""

    @abstractmethod
    def run(self, records: list[dict[str, Any]], *, config: dict[str, Any]) -> TransformResult:
        """Apply this engine's transform to an in-memory batch of records.

        Pure with respect to everything outside this call: no DB, no
        network, no file I/O beyond what `config` might legitimately need
        for the engine's own semantics (e.g. dbt's project directory).
        """


__all__ = ["TransformError", "TransformResult", "TransformRunner"]
