"""`SemanticMetric` — the Postgres-backed single source of truth for a
named metric's definition.

The pure `apps.databelt_api.semantic.registry.MetricRegistry` is an
in-process object; two separate deployed processes (the CRM API and the
Data Belt API, run as `make run-crm`/`make run-databelt`) do not share
Python memory, so an in-process registry alone cannot make "redefine once,
every caller reflects it" true across a real deployment — only a shared
row in Postgres can. Both `apps.databelt_api.routers.semantic` and
`apps.crm_api.routers.analytics` read this same table via
`apps.databelt_api.services.semantic_metric.SemanticMetricService`, which
is what actually satisfies the acceptance criterion end to end; the
in-memory registry remains the pure, offline-provable proof of the
query-compilation logic itself (see PHASE_SUMMARY.md).
"""

from __future__ import annotations

from sqlalchemy import String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class SemanticMetricRow(WorkspaceEntity):
    __tablename__ = "semantic_metrics"
    __table_args__ = (
        UniqueConstraint("workspace_id", "name", name="uq_semantic_metrics_workspace_id_name"),
    )

    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    warehouse_database: Mapped[str] = mapped_column(String(200), nullable=False)
    warehouse_schema: Mapped[str] = mapped_column(String(200), nullable=False)
    table_name: Mapped[str] = mapped_column(String(200), nullable=False)
    measure_column: Mapped[str] = mapped_column(String(200), nullable=False)
    aggregation: Mapped[str] = mapped_column(String(20), nullable=False)
    filters: Mapped[list[str]] = mapped_column(JSONB, nullable=False, server_default="[]")
    dimensions: Mapped[list[str]] = mapped_column(JSONB, nullable=False, server_default="[]")

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<SemanticMetricRow {self.name}>"


__all__ = ["SemanticMetricRow"]
