"""Pipeline, DagNode, DagEdge.

`DagNode.key` and `DagEdge.from_key`/`to_key` are the stable, human-readable
identifiers the pure `apps.databelt_api.pipelines.dag` module operates on —
`validate_dag`/`dependency_levels` never see a UUID, only these keys, so the
same pure functions this phase's core logic tests already exercise are what
the Service calls before persisting anything (see `PipelineService.create`).
"""

from __future__ import annotations

import enum
import uuid
from typing import Any

from sqlalchemy import Boolean, Enum, ForeignKey, String, Text, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class NodeType(str, enum.Enum):
    SOURCE = "SOURCE"
    TRANSFORM = "TRANSFORM"
    QUALITY_CHECK = "QUALITY_CHECK"
    WAREHOUSE_LOAD = "WAREHOUSE_LOAD"
    CUSTOM = "CUSTOM"


class Pipeline(WorkspaceEntity):
    __tablename__ = "pipelines"
    __table_args__ = (
        UniqueConstraint("workspace_id", "name", name="uq_pipelines_workspace_id_name"),
    )

    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<Pipeline {self.name}>"


class DagNode(WorkspaceEntity):
    __tablename__ = "dag_nodes"
    __table_args__ = (UniqueConstraint("pipeline_id", "key", name="uq_dag_nodes_pipeline_id_key"),)

    pipeline_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("pipelines.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    # Stable within a pipeline; what dag.py's pure functions key on.
    key: Mapped[str] = mapped_column(String(100), nullable=False)
    node_type: Mapped[NodeType] = mapped_column(
        Enum(NodeType, name="node_type", native_enum=True, validate_strings=True), nullable=False
    )
    config: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default="{}")

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<DagNode {self.key} ({self.node_type.value})>"


class DagEdge(WorkspaceEntity):
    __tablename__ = "dag_edges"
    __table_args__ = (
        UniqueConstraint(
            "pipeline_id", "from_node_id", "to_node_id", name="uq_dag_edges_pipeline_from_to"
        ),
    )

    pipeline_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("pipelines.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    from_node_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("dag_nodes.id", ondelete="CASCADE"), nullable=False
    )
    to_node_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True), ForeignKey("dag_nodes.id", ondelete="CASCADE"), nullable=False
    )

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<DagEdge {self.from_node_id} -> {self.to_node_id}>"


__all__ = ["DagEdge", "DagNode", "NodeType", "Pipeline"]
