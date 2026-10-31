"""QualityRuleRow repository."""

from __future__ import annotations

import uuid
from collections.abc import Sequence

from apps.databelt_api.models.quality_rule import QualityRuleRow
from shared.db.repository import WorkspaceScopedRepository


class QualityRuleRepository(WorkspaceScopedRepository[QualityRuleRow]):
    model = QualityRuleRow

    async def list_for_node(self, dag_node_id: uuid.UUID) -> Sequence[QualityRuleRow]:
        result = await self._session.execute(
            self.scoped_select().where(QualityRuleRow.dag_node_id == dag_node_id)
        )
        return result.scalars().all()


__all__ = ["QualityRuleRepository"]
