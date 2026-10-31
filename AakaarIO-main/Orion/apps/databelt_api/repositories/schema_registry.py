"""SchemaRegistry/SchemaVersion repositories."""

from __future__ import annotations

import uuid

from sqlalchemy import desc

from apps.databelt_api.models.schema_registry import SchemaRegistryEntry, SchemaVersion
from shared.db.repository import WorkspaceScopedRepository


class SchemaRegistryRepository(WorkspaceScopedRepository[SchemaRegistryEntry]):
    model = SchemaRegistryEntry

    async def get_by_dataset_key(self, dataset_key: str) -> SchemaRegistryEntry | None:
        result = await self._session.execute(
            self.scoped_select().where(SchemaRegistryEntry.dataset_key == dataset_key)
        )
        return result.scalars().first()


class SchemaVersionRepository(WorkspaceScopedRepository[SchemaVersion]):
    model = SchemaVersion

    async def latest_for_registry(self, schema_registry_id: uuid.UUID) -> SchemaVersion | None:
        result = await self._session.execute(
            self.scoped_select()
            .where(SchemaVersion.schema_registry_id == schema_registry_id)
            .order_by(desc(SchemaVersion.version))
            .limit(1)
        )
        return result.scalars().first()

    async def list_for_registry(self, schema_registry_id: uuid.UUID) -> list[SchemaVersion]:
        result = await self._session.execute(
            self.scoped_select()
            .where(SchemaVersion.schema_registry_id == schema_registry_id)
            .order_by(SchemaVersion.version)
        )
        return list(result.scalars().all())


__all__ = ["SchemaRegistryRepository", "SchemaVersionRepository"]
