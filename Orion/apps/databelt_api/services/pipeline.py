"""Pipeline service.

`create` and `replace_dag` are the two places a DAG is ever written, and
both call `validate_dag` — a pure, synchronous function — *before* touching
the repository. If the graph has a cycle, `DagValidationError` propagates
out of the service and nothing is ever flushed: the literal acceptance
criterion "rejected at save time... never reaches a Run" holds because
there is no partial-write path between validation and persistence for a
cycle to slip through.
"""

from __future__ import annotations

import uuid
from collections.abc import Sequence
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.models.pipeline import DagEdge, DagNode, Pipeline
from apps.databelt_api.pipelines.dag import DagEdgeRef, validate_dag
from apps.databelt_api.repositories.pipeline import (
    DagEdgeRepository,
    DagNodeRepository,
    PipelineRepository,
)
from shared.audit.service import AuditService


class DuplicatePipelineNameError(Exception):
    """A pipeline with this name already exists in the workspace."""


class PipelineService:
    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID) -> None:
        self._session = session
        self._workspace_id = workspace_id
        self._pipelines = PipelineRepository(session, workspace_id)
        self._nodes = DagNodeRepository(session, workspace_id)
        self._edges = DagEdgeRepository(session, workspace_id)
        self._audit = AuditService(session, workspace_id)

    # ── reads ─────────────────────────────────────────────────────────────

    async def get(self, pipeline_id: uuid.UUID) -> Pipeline | None:
        return await self._pipelines.get(pipeline_id)

    async def list(self, *, limit: int, offset: int) -> tuple[list[Pipeline], int]:
        items = list(await self._pipelines.list(limit=limit, offset=offset))
        return items, await self._pipelines.count()

    async def get_dag(
        self, pipeline_id: uuid.UUID
    ) -> tuple[Sequence[DagNode], Sequence[DagEdge]] | None:
        pipeline = await self._pipelines.get(pipeline_id)
        if pipeline is None:
            return None
        nodes = await self._nodes.list_for_pipeline(pipeline_id)
        edges = await self._edges.list_for_pipeline(pipeline_id)
        return nodes, edges

    # ── writes ────────────────────────────────────────────────────────────

    async def create(
        self,
        *,
        name: str,
        description: str | None,
        nodes: Sequence[dict[str, Any]],
        edges: Sequence[dict[str, str]],
        actor_id: uuid.UUID | None,
    ) -> Pipeline:
        _validate_or_raise(nodes, edges)

        try:
            pipeline = await self._pipelines.create(
                name=name, description=description, created_by=actor_id
            )
        except IntegrityError as exc:
            # Propagates to the router; `get_session` rolls the transaction
            # back around the whole request, same as every other service's
            # unhandled-exception path — no manual rollback here.
            raise DuplicatePipelineNameError(
                f"a pipeline named '{name}' already exists in this workspace"
            ) from exc
        await self._write_dag(pipeline.id, nodes, edges, actor_id=actor_id)

        await self._audit.record(
            action="pipeline.created",
            entity_type="pipeline",
            entity_id=pipeline.id,
            actor_id=actor_id,
            after={"name": name, "node_count": len(nodes), "edge_count": len(edges)},
        )
        return pipeline

    async def update_metadata(
        self,
        pipeline_id: uuid.UUID,
        *,
        actor_id: uuid.UUID | None,
        name: str | None = None,
        description: str | None = None,
        is_active: bool | None = None,
    ) -> Pipeline | None:
        updates = {
            key: value
            for key, value in {
                "name": name,
                "description": description,
                "is_active": is_active,
            }.items()
            if value is not None
        }
        if not updates:
            return await self._pipelines.get(pipeline_id)
        updated = await self._pipelines.update(pipeline_id, **updates)
        if updated is None:
            return None
        await self._audit.record(
            action="pipeline.updated",
            entity_type="pipeline",
            entity_id=pipeline_id,
            actor_id=actor_id,
        )
        return updated

    async def replace_dag(
        self,
        pipeline_id: uuid.UUID,
        *,
        nodes: Sequence[dict[str, Any]],
        edges: Sequence[dict[str, str]],
        actor_id: uuid.UUID | None,
    ) -> Pipeline | None:
        """Replace the node/edge set. Validated before anything is changed —
        an invalid replacement DAG leaves the existing, valid one untouched.

        Steps are matched by key: a step that keeps its key and type keeps its
        id (only its config is updated), so what hangs off it — quality rules,
        transform settings — survives a save. Deleting every step and creating
        new ones (as this used to) cascaded away every quality rule on each
        canvas autosave (BUG-009). Only steps whose key is gone, or whose type
        changed, are deleted."""
        pipeline = await self._pipelines.get(pipeline_id)
        if pipeline is None:
            return None

        _validate_or_raise(nodes, edges)

        for edge in await self._edges.list_for_pipeline(pipeline_id):
            await self._edges.delete(edge.id)

        wanted = {spec["key"]: spec for spec in nodes}
        kept: dict[str, Any] = {}
        for node in await self._nodes.list_for_pipeline(pipeline_id):
            spec = wanted.get(node.key)
            if spec is not None and _type_value(node.node_type) == _type_value(spec["node_type"]):
                kept[node.key] = node
            else:
                await self._nodes.delete(node.id)
        await self._session.flush()  # deletes first: a re-typed step reuses its key

        key_to_id: dict[str, uuid.UUID] = {}
        for spec in nodes:
            node = kept.get(spec["key"])
            if node is not None:
                node.config = spec.get("config", {})
            else:
                node = await self._nodes.create(
                    pipeline_id=pipeline_id,
                    key=spec["key"],
                    node_type=spec["node_type"],
                    config=spec.get("config", {}),
                    created_by=actor_id,
                )
            key_to_id[spec["key"]] = node.id
        await self._session.flush()

        for edge in edges:
            await self._edges.create(
                pipeline_id=pipeline_id,
                from_node_id=key_to_id[edge["from_key"]],
                to_node_id=key_to_id[edge["to_key"]],
                created_by=actor_id,
            )

        await self._audit.record(
            action="pipeline.dag_replaced",
            entity_type="pipeline",
            entity_id=pipeline_id,
            actor_id=actor_id,
            after={"node_count": len(nodes), "edge_count": len(edges)},
        )
        return pipeline

    async def delete(self, pipeline_id: uuid.UUID, *, actor_id: uuid.UUID | None) -> bool:
        deleted = await self._pipelines.delete(pipeline_id)
        if deleted:
            await self._audit.record(
                action="pipeline.deleted",
                entity_type="pipeline",
                entity_id=pipeline_id,
                actor_id=actor_id,
            )
        return deleted

    # ── internals ─────────────────────────────────────────────────────────

    async def _write_dag(
        self,
        pipeline_id: uuid.UUID,
        nodes: Sequence[dict[str, Any]],
        edges: Sequence[dict[str, str]],
        *,
        actor_id: uuid.UUID | None,
    ) -> None:
        key_to_id: dict[str, uuid.UUID] = {}
        for spec in nodes:
            node = await self._nodes.create(
                pipeline_id=pipeline_id,
                key=spec["key"],
                node_type=spec["node_type"],
                config=spec.get("config", {}),
                created_by=actor_id,
            )
            key_to_id[spec["key"]] = node.id

        for edge in edges:
            await self._edges.create(
                pipeline_id=pipeline_id,
                from_node_id=key_to_id[edge["from_key"]],
                to_node_id=key_to_id[edge["to_key"]],
                created_by=actor_id,
            )


def _type_value(node_type: Any) -> str:
    """A node type given as the enum or its string value."""
    return str(getattr(node_type, "value", node_type))


def _validate_or_raise(nodes: Sequence[dict[str, Any]], edges: Sequence[dict[str, str]]) -> None:
    node_keys = {spec["key"] for spec in nodes}
    edge_refs = [DagEdgeRef(from_key=edge["from_key"], to_key=edge["to_key"]) for edge in edges]
    validate_dag(node_keys, edge_refs)


__all__ = ["DuplicatePipelineNameError", "PipelineService"]
