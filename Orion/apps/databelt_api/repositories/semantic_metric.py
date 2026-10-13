"""SemanticMetric repository."""

from __future__ import annotations

from apps.databelt_api.models.semantic_metric import SemanticMetricRow
from shared.db.repository import WorkspaceScopedRepository


class SemanticMetricRepository(WorkspaceScopedRepository[SemanticMetricRow]):
    model = SemanticMetricRow

    async def get_by_name(self, name: str) -> SemanticMetricRow | None:
        result = await self._session.execute(
            self.scoped_select().where(SemanticMetricRow.name == name)
        )
        return result.scalars().first()


__all__ = ["SemanticMetricRepository"]
