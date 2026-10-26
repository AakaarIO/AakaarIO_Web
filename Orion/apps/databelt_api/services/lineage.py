"""Lineage — one shared graph for the Data Belt (schemas, lakehouse tables,
runs, warehouse relations). Edges are workspace-scoped and idempotent: recording
the same edge twice is a no-op, so retries never duplicate lineage.

Node references are "<kind>:<id>" pairs, e.g. ("schema", <registry uuid>),
("lakehouse_table", <table uuid>), ("warehouse_relation", "lakehouse.gold.orders").
"""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.models.data_platform import LineageEdge

MAX_NODES = 200


async def record(session: AsyncSession, workspace_id: uuid.UUID, *, src: tuple[str, str, str | None], dst: tuple[str, str, str | None],
                 relation: str, actor_id: uuid.UUID | None = None, run_id: uuid.UUID | None = None) -> None:
    """Add src → dst (kind, ref, label). Existing edges are kept (labels refreshed)."""
    stmt = insert(LineageEdge).values(
        workspace_id=workspace_id, created_by=actor_id, from_kind=src[0], from_ref=src[1], from_label=src[2],
        to_kind=dst[0], to_ref=dst[1], to_label=dst[2], relation=relation, run_id=run_id,
    ).on_conflict_do_update(
        constraint="uq_lineage_edges_ws_from_to",
        set_={"from_label": src[2], "to_label": dst[2], "relation": relation, "run_id": run_id},
    )
    await session.execute(stmt)


async def _walk(session: AsyncSession, workspace_id: uuid.UUID, kind: str, ref: str, downstream: bool,
                nodes: dict[str, dict[str, Any]], edges: dict[str, dict[str, Any]]) -> None:
    """Follow edges in one direction only, so siblings (other tables fed by the
    same schema, say) never appear as this node's ancestors or descendants."""
    frontier = [(kind, ref)]
    seen = {(kind, ref)}
    while frontier and len(nodes) < MAX_NODES:
        if downstream:
            conds = [(LineageEdge.from_kind == k) & (LineageEdge.from_ref == r) for k, r in frontier]
        else:
            conds = [(LineageEdge.to_kind == k) & (LineageEdge.to_ref == r) for k, r in frontier]
        rows = (await session.execute(select(LineageEdge).where(LineageEdge.workspace_id == workspace_id, or_(*conds)))).scalars().all()
        frontier = []
        for e in rows:
            a, b = f"{e.from_kind}:{e.from_ref}", f"{e.to_kind}:{e.to_ref}"
            edges[f"{a}->{b}"] = {"from": a, "to": b, "relation": e.relation, "run_id": str(e.run_id) if e.run_id else None}
            for nid, k, r, label in ((a, e.from_kind, e.from_ref, e.from_label), (b, e.to_kind, e.to_ref, e.to_label)):
                node = nodes.setdefault(nid, {"id": nid, "kind": k, "ref": r, "label": label, "root": False})
                if label and not node["label"]:
                    node["label"] = label
            nxt = (e.to_kind, e.to_ref) if downstream else (e.from_kind, e.from_ref)
            if nxt not in seen:
                seen.add(nxt)
                frontier.append(nxt)


async def graph(session: AsyncSession, workspace_id: uuid.UUID, kind: str, ref: str, *, direction: str = "both") -> dict[str, Any]:
    """Ancestors (up) and/or descendants (down) of (kind, ref), within this workspace."""
    start = f"{kind}:{ref}"
    nodes: dict[str, dict[str, Any]] = {start: {"id": start, "kind": kind, "ref": ref, "label": None, "root": True}}
    edges: dict[str, dict[str, Any]] = {}
    if direction in ("both", "up"):
        await _walk(session, workspace_id, kind, ref, False, nodes, edges)
    if direction in ("both", "down"):
        await _walk(session, workspace_id, kind, ref, True, nodes, edges)
    nodes[start]["root"] = True
    return {"root": start, "nodes": list(nodes.values()), "edges": list(edges.values()), "truncated": len(nodes) >= MAX_NODES}


__all__ = ["graph", "record"]
