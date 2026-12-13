"""Lineage — the shared graph across schemas, lakehouse tables and warehouse relations.

    GET /api/v1/lineage?kind=&ref=&direction=up|down|both   graph around one node
    GET /api/v1/lineage/edges                               the workspace's whole graph (capped)

Edges are written by the registry / lakehouse / warehouse flows as they
happen (`services.lineage.record`); nothing here is inferred or guessed.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.models.data_platform import LineageEdge
from apps.databelt_api.services import lineage
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/lineage", tags=["lineage"])
MAX_EDGES = 500
Read = Annotated[Principal, Depends(require_permission("pipelines", "read"))]
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]


@router.get("")
async def around(db: Db, principal: Read, kind: Annotated[str, Query(max_length=32)], ref: Annotated[str, Query(max_length=300)],
                 direction: Literal["up", "down", "both"] = "both") -> dict[str, Any]:
    return await lineage.graph(db, principal.workspace_id, kind, ref, direction=direction)


@router.get("/edges")
async def edges(db: Db, principal: Read) -> dict[str, Any]:
    rows = (await db.execute(select(LineageEdge).where(LineageEdge.workspace_id == principal.workspace_id)
                             .order_by(LineageEdge.created_at.desc()).limit(MAX_EDGES + 1))).scalars().all()
    nodes: dict[str, dict[str, Any]] = {}
    out = []
    for e in rows[:MAX_EDGES]:
        a, b = f"{e.from_kind}:{e.from_ref}", f"{e.to_kind}:{e.to_ref}"
        nodes.setdefault(a, {"id": a, "kind": e.from_kind, "ref": e.from_ref, "label": e.from_label})
        nodes.setdefault(b, {"id": b, "kind": e.to_kind, "ref": e.to_ref, "label": e.to_label})
        out.append({"from": a, "to": b, "relation": e.relation, "run_id": str(e.run_id) if e.run_id else None,
                    "at": e.updated_at.isoformat() if e.updated_at else None})
    return {"nodes": list(nodes.values()), "edges": out, "truncated": len(rows) > MAX_EDGES}


__all__ = ["router"]
