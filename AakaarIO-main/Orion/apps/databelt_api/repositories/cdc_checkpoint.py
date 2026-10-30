"""CdcCheckpoint repository."""

from __future__ import annotations

from apps.databelt_api.models.cdc_checkpoint import CdcCheckpoint
from shared.db.repository import WorkspaceScopedRepository


class CdcCheckpointRepository(WorkspaceScopedRepository[CdcCheckpoint]):
    model = CdcCheckpoint

    async def get_by_table(self, table_name: str) -> CdcCheckpoint | None:
        result = await self._session.execute(
            self.scoped_select().where(CdcCheckpoint.table_name == table_name)
        )
        return result.scalars().first()


__all__ = ["CdcCheckpointRepository"]
