"""Pydantic v2 schemas for Pipeline/DagNode/DagEdge.

A pipeline is created (and fully redefined via PUT) as one request carrying
its whole node/edge set — a DAG's validity is a property of the *whole
graph*, not of one node in isolation, so there is no "add a node" endpoint
that could leave an in-progress pipeline transiently invalid.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from apps.databelt_api.models.pipeline import NodeType


class DagNodeSpec(BaseModel):
    key: str = Field(min_length=1, max_length=100)
    node_type: NodeType
    config: dict[str, Any] = Field(default_factory=dict)


class DagEdgeSpec(BaseModel):
    from_key: str
    to_key: str


class PipelineCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str | None = None
    nodes: list[DagNodeSpec] = Field(min_length=1)
    edges: list[DagEdgeSpec] = Field(default_factory=list)


class PipelineUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = None
    is_active: bool | None = None
    nodes: list[DagNodeSpec] | None = None
    edges: list[DagEdgeSpec] | None = None


class DagNodeRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    key: str
    node_type: NodeType
    config: dict[str, Any]


class DagEdgeRead(BaseModel):
    from_key: str
    to_key: str


class PipelineRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    description: str | None
    is_active: bool
    created_at: datetime
    updated_at: datetime


class PipelineDetailRead(PipelineRead):
    nodes: list[DagNodeRead]
    edges: list[DagEdgeRead]


class PipelineTriggerRequest(BaseModel):
    chunk_size: int = Field(default=1_000, ge=1, le=100_000)


__all__ = [
    "DagEdgeRead",
    "DagEdgeSpec",
    "DagNodeRead",
    "DagNodeSpec",
    "PipelineCreate",
    "PipelineDetailRead",
    "PipelineRead",
    "PipelineTriggerRequest",
    "PipelineUpdate",
]
