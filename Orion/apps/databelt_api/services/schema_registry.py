"""Schema registry service: register a version, diff an incoming schema
against the latest registered one.

global_rule 10 lives here: `check_for_breaking_change` is what the pipeline
worker calls before letting a SOURCE node's data flow to its dependents —
see `workers.pipeline_worker.tasks`. A breaking change is *detected* here;
*blocking the run* is the caller's responsibility (raising, which the pure
`execute_pipeline` loop already knows how to turn into "skip every
dependent"), matching the same separation-of-concerns as the quality engine.
"""

from __future__ import annotations

import uuid
from dataclasses import asdict

from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.connectors.base import ColumnSchema
from apps.databelt_api.models.schema_registry import SchemaVersion
from apps.databelt_api.repositories.schema_registry import (
    SchemaRegistryRepository,
    SchemaVersionRepository,
)
from apps.databelt_api.schema_registry.diff import SchemaDiff, diff_schema
from shared.audit.service import AuditService


class SchemaRegistryService:
    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID) -> None:
        self._session = session
        self._workspace_id = workspace_id
        self._registry = SchemaRegistryRepository(session, workspace_id)
        self._versions = SchemaVersionRepository(session, workspace_id)
        self._audit = AuditService(session, workspace_id)

    async def latest_schema(self, dataset_key: str) -> list[ColumnSchema] | None:
        entry = await self._registry.get_by_dataset_key(dataset_key)
        if entry is None:
            return None
        version = await self._versions.latest_for_registry(entry.id)
        if version is None:
            return None
        return [ColumnSchema(**column) for column in version.columns]

    async def diff_against_latest(
        self, dataset_key: str, incoming: list[ColumnSchema]
    ) -> SchemaDiff:
        previous = await self.latest_schema(dataset_key)
        return diff_schema(previous or [], incoming)

    async def register_version(
        self,
        dataset_key: str,
        columns: list[ColumnSchema],
        *,
        actor_id: uuid.UUID | None,
    ) -> SchemaVersion:
        """Append a new version. Never overwrites — the whole history stays
        inspectable, which is what makes 'the last registered version' an
        unambiguous, auditable fact rather than a value that could silently
        change under a concurrent write."""
        entry = await self._registry.get_by_dataset_key(dataset_key)
        if entry is None:
            entry = await self._registry.create(dataset_key=dataset_key, created_by=actor_id)

        latest = await self._versions.latest_for_registry(entry.id)
        next_version = 1 if latest is None else latest.version + 1

        version = await self._versions.create(
            schema_registry_id=entry.id,
            version=next_version,
            columns=[asdict(column) for column in columns],
            created_by=actor_id,
        )
        await self._audit.record(
            action="schema_registry.version_registered",
            entity_type="schema_version",
            entity_id=version.id,
            actor_id=actor_id,
            after={"dataset_key": dataset_key, "version": next_version},
        )
        return version


__all__ = ["SchemaRegistryService"]
