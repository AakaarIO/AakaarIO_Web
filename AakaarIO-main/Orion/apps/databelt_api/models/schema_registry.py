"""SchemaRegistry (one row per tracked dataset) and SchemaVersion (an
immutable snapshot of that dataset's column shape at a point in time).

`diff_schema` (apps.databelt_api.schema_registry.diff) always compares an
incoming schema against the *latest* SchemaVersion for a SchemaRegistry —
versions are never mutated or deleted, only appended, so "the last
registered version" is unambiguous and the full history stays inspectable.
"""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import ForeignKey, Index, Integer, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class SchemaRegistryEntry(WorkspaceEntity):
    __tablename__ = "schema_registry"
    __table_args__ = (
        UniqueConstraint(
            "workspace_id", "dataset_key", name="uq_schema_registry_workspace_id_dataset_key"
        ),
    )

    # Identifies the dataset across ingestion runs — e.g. a DataSource id,
    # or a stable name a pipeline output is registered under. Kept as a
    # plain string rather than an FK to DataSource: a schema-tracked
    # dataset need not originate from a connector at all (a pipeline's own
    # transform output can be registered too).
    dataset_key: Mapped[str] = mapped_column(String(300), nullable=False)

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<SchemaRegistryEntry {self.dataset_key}>"


class SchemaVersion(WorkspaceEntity):
    __tablename__ = "schema_versions"
    __table_args__ = (
        UniqueConstraint(
            "schema_registry_id", "version", name="uq_schema_versions_registry_id_version"
        ),
        Index("ix_schema_versions_registry_version", "schema_registry_id", "version"),
    )

    schema_registry_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("schema_registry.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    # A list of {"name", "data_type", "nullable"} objects — the JSON shape
    # of apps.databelt_api.connectors.base.ColumnSchema, so a stored version
    # round-trips through the same dataclass the diff routine operates on.
    columns: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, nullable=False)

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<SchemaVersion v{self.version}>"


__all__ = ["SchemaRegistryEntry", "SchemaVersion"]
