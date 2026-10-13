"""`SemanticMetricService` — the DB-backed single source of truth every
real caller (both apps) resolves a metric name through. `to_definition`
converts a stored row into the pure `MetricDefinition` dataclass the
compiler operates on, keeping `compile_metric_query` itself DB-agnostic.
"""

from __future__ import annotations

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.models.semantic_metric import SemanticMetricRow
from apps.databelt_api.repositories.semantic_metric import SemanticMetricRepository
from apps.databelt_api.semantic.registry import MetricDefinition, MetricError
from shared.audit.service import AuditService


def to_definition(row: SemanticMetricRow) -> MetricDefinition:
    return MetricDefinition(
        name=row.name,
        description=row.description,
        database=row.warehouse_database,
        schema=row.warehouse_schema,
        table=row.table_name,
        measure_column=row.measure_column,
        aggregation=row.aggregation,
        filters=tuple(row.filters),
        dimensions=tuple(row.dimensions),
    )


class SemanticMetricService:
    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID) -> None:
        self._session = session
        self._workspace_id = workspace_id
        self._repo = SemanticMetricRepository(session, workspace_id)
        self._audit = AuditService(session, workspace_id)

    async def get_definition(self, name: str) -> MetricDefinition:
        row = await self._repo.get_by_name(name)
        if row is None:
            raise MetricError(f"unknown metric '{name}'")
        return to_definition(row)

    async def list(self) -> list[SemanticMetricRow]:
        return list(await self._repo.list(limit=500))

    async def upsert(
        self, definition: MetricDefinition, *, actor_id: uuid.UUID | None
    ) -> SemanticMetricRow:
        """Create the metric, or overwrite its definition if a row with
        this name already exists — the operation the second acceptance
        criterion ("changing a metric's definition") actually performs."""
        existing = await self._repo.get_by_name(definition.name)
        values = {
            "description": definition.description,
            "warehouse_database": definition.database,
            "warehouse_schema": definition.schema,
            "table_name": definition.table,
            "measure_column": definition.measure_column,
            "aggregation": definition.aggregation,
            "filters": list(definition.filters),
            "dimensions": list(definition.dimensions),
        }
        if existing is None:
            row = await self._repo.create(name=definition.name, created_by=actor_id, **values)
            action = "semantic_metric.created"
        else:
            updated = await self._repo.update(existing.id, **values)
            assert updated is not None
            row = updated
            action = "semantic_metric.redefined"

        await self._audit.record(
            action=action,
            entity_type="semantic_metric",
            entity_id=row.id,
            actor_id=actor_id,
            after={"name": definition.name, "aggregation": definition.aggregation},
        )
        return row


__all__ = ["SemanticMetricService", "to_definition"]
