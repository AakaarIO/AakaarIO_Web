"""Lakehouse catalog, idempotent commits, lineage and durable query history
(migration 0013). Every row is workspace-scoped through `WorkspaceEntity`."""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import BigInteger, Boolean, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity

LAYERS = ("bronze", "silver", "gold")


class LakehouseTable(WorkspaceEntity):
    """One Delta table: a dataset (namespace.name) in one medallion layer."""

    __tablename__ = "lakehouse_tables"
    __table_args__ = (UniqueConstraint("workspace_id", "namespace", "name", "layer", name="uq_lakehouse_tables_ws_ns_name_layer"),)

    namespace: Mapped[str] = mapped_column(String(100), nullable=False)
    name: Mapped[str] = mapped_column(String(100), nullable=False)
    layer: Mapped[str] = mapped_column(String(16), nullable=False)
    table_uri: Mapped[str] = mapped_column(Text, nullable=False)
    table_format: Mapped[str] = mapped_column(String(16), nullable=False, server_default="delta")
    schema_registry_id: Mapped[uuid.UUID | None] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("schema_registry.id", ondelete="SET NULL"), nullable=True
    )
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    row_count: Mapped[int] = mapped_column(BigInteger, nullable=False, server_default="0")
    table_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_commit_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    warehouse_relation: Mapped[str | None] = mapped_column(String(300), nullable=True)
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class LakehouseCommit(WorkspaceEntity):
    """A committed write. (table_id, idempotency_key) is unique, so a retried
    ingestion with the same key returns the first commit instead of writing twice."""

    __tablename__ = "lakehouse_commits"
    __table_args__ = (UniqueConstraint("table_id", "idempotency_key", name="uq_lakehouse_commits_table_key"),)

    table_id: Mapped[uuid.UUID] = mapped_column(PGUUID(as_uuid=True), ForeignKey("lakehouse_tables.id", ondelete="CASCADE"), nullable=False)
    idempotency_key: Mapped[str] = mapped_column(String(120), nullable=False)
    run_id: Mapped[uuid.UUID | None] = mapped_column(PGUUID(as_uuid=True), nullable=True)
    operation: Mapped[str] = mapped_column(String(24), nullable=False)  # ingest · promote · optimize
    rows_written: Mapped[int] = mapped_column(Integer, nullable=False)
    rows_rejected: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    table_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    schema_version: Mapped[int | None] = mapped_column(Integer, nullable=True)


class LineageEdge(WorkspaceEntity):
    """from → to, e.g. schema → lakehouse table (validated_by), bronze → silver
    (promoted_to), gold → warehouse relation (published_as)."""

    __tablename__ = "lineage_edges"
    __table_args__ = (
        UniqueConstraint("workspace_id", "from_kind", "from_ref", "to_kind", "to_ref", name="uq_lineage_edges_ws_from_to"),
        Index("ix_lineage_edges_ws_from", "workspace_id", "from_kind", "from_ref"),
        Index("ix_lineage_edges_ws_to", "workspace_id", "to_kind", "to_ref"),
    )

    from_kind: Mapped[str] = mapped_column(String(32), nullable=False)
    from_ref: Mapped[str] = mapped_column(String(300), nullable=False)
    from_label: Mapped[str | None] = mapped_column(String(300), nullable=True)
    to_kind: Mapped[str] = mapped_column(String(32), nullable=False)
    to_ref: Mapped[str] = mapped_column(String(300), nullable=False)
    to_label: Mapped[str | None] = mapped_column(String(300), nullable=True)
    relation: Mapped[str] = mapped_column(String(32), nullable=False)
    run_id: Mapped[uuid.UUID | None] = mapped_column(PGUUID(as_uuid=True), nullable=True)


class WarehouseQuery(WorkspaceEntity):
    """One user query against the warehouse, kept for history and audit."""

    __tablename__ = "warehouse_queries"
    __table_args__ = (Index("ix_warehouse_queries_ws_created", "workspace_id", "created_at"),)

    sql: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)  # succeeded · failed
    row_count: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    truncated: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    duration_ms: Mapped[int] = mapped_column(Integer, nullable=False, server_default="0")
    error: Mapped[str | None] = mapped_column(Text, nullable=True)


__all__ = ["LAYERS", "LakehouseCommit", "LakehouseTable", "LineageEdge", "WarehouseQuery"]
