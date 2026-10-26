"""Transformations and dbt — the TRANSFORM steps of the workspace's pipelines.

    GET   /api/v1/transforms              every TRANSFORM step, with its pipeline and engine
    PATCH /api/v1/transforms/{node_id}    change a step's engine / code (validated per engine)
    GET   /api/v1/dbt                     whether dbt can run here, and the dbt steps

Transform code runs only in the pipeline worker (see transforms/base.py — it is
never imported into an API process); these routes manage the steps' config.
To run one, trigger its pipeline (POST /api/v1/pipelines/{id}/trigger).
"""

from __future__ import annotations

import importlib.util
import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.models.pipeline import DagNode, NodeType, Pipeline
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session

router = APIRouter(tags=["transforms"])

# What each engine needs in its config (mirrors the runners in transforms/*.py).
ENGINES: dict[str, dict[str, Any]] = {
    "sql": {"label": "SQL (DuckDB)", "required": ["sql"], "hint": "SELECT … FROM input — the batch is the table `input`."},
    "polars": {"label": "Polars SQL", "required": ["sql"], "hint": "SQL run by Polars over the batch, registered as `input`."},
    "python": {"label": "Python", "required": ["code"], "hint": "Define transform(records) -> list[dict]. Runs sandboxed in the worker."},
    "dbt": {"label": "dbt", "required": ["project_dir", "select"], "optional": ["target"],
            "hint": "Runs `dbt run --select <select>` in the project directory (target defaults to orion)."},
}
MAX_CODE = 100_000


class TransformOut(BaseModel):
    node_id: uuid.UUID
    key: str
    engine: str | None
    config: dict[str, Any]
    pipeline_id: uuid.UUID
    pipeline_name: str
    updated_at: str | None = None


class TransformPatch(BaseModel):
    config: dict[str, Any] = Field(default_factory=dict)


def _validate(config: dict[str, Any]) -> dict[str, Any]:
    engine = config.get("engine")
    if engine not in ENGINES:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"engine must be one of {', '.join(ENGINES)}")
    spec = ENGINES[engine]
    missing = [k for k in spec["required"] if not str(config.get(k) or "").strip()]
    if missing:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"{spec['label']} needs: {', '.join(missing)}")
    for k in ("sql", "code"):
        if len(str(config.get(k) or "")) > MAX_CODE:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"{k} is longer than {MAX_CODE:,} characters")
    if engine == "python" and "def transform" not in str(config["code"]):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Python code must define transform(records)")
    if engine in ("sql", "polars") and "input" not in str(config["sql"]).lower():
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "The SQL must read from the batch table `input`")
    if engine == "dbt":
        sel = str(config["select"])
        if any(c in sel for c in ";&|`$\n"):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "select may only contain dbt node selectors")
    allowed = {"engine", *spec["required"], *spec.get("optional", [])}
    return {k: v for k, v in config.items() if k in allowed}


async def _transforms(session: AsyncSession, workspace_id: uuid.UUID, engine: str | None = None, node_id: uuid.UUID | None = None) -> list[TransformOut]:
    q = (
        select(DagNode, Pipeline.id, Pipeline.name)
        .join(Pipeline, Pipeline.id == DagNode.pipeline_id)
        .where(DagNode.workspace_id == workspace_id, DagNode.node_type == NodeType.TRANSFORM)
        .order_by(Pipeline.name, DagNode.key)
    )
    if node_id is not None:
        q = q.where(DagNode.id == node_id)
    out = []
    for node, pid, pname in (await session.execute(q)).all():
        cfg = node.config or {}
        if engine and cfg.get("engine") != engine:
            continue
        out.append(TransformOut(node_id=node.id, key=node.key, engine=cfg.get("engine"), config=cfg, pipeline_id=pid,
                                pipeline_name=pname,
                                updated_at=node.updated_at.isoformat() if node.updated_at else None))
    return out


@router.get("/api/v1/transforms")
async def list_transforms(
    session: Annotated[AsyncSession, Depends(get_session)],
    principal: Annotated[Principal, Depends(require_permission("pipelines", "read"))],
) -> dict[str, Any]:
    return {"engines": ENGINES, "items": [t.model_dump(mode="json") for t in await _transforms(session, principal.workspace_id)]}


@router.patch("/api/v1/transforms/{node_id}", response_model=TransformOut)
async def update_transform(
    node_id: uuid.UUID,
    payload: TransformPatch,
    session: Annotated[AsyncSession, Depends(get_session)],
    principal: Annotated[Principal, Depends(require_permission("pipelines", "write"))],
) -> TransformOut:
    node = (await session.execute(select(DagNode).where(DagNode.id == node_id, DagNode.workspace_id == principal.workspace_id))).scalar_one_or_none()
    if node is None or node.node_type is not NodeType.TRANSFORM:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Transform step not found")
    node.config = _validate(payload.config)
    await session.flush()
    return (await _transforms(session, principal.workspace_id, node_id=node_id))[0]


@router.get("/api/v1/dbt")
async def dbt_status(
    session: Annotated[AsyncSession, Depends(get_session)],
    principal: Annotated[Principal, Depends(require_permission("pipelines", "read"))],
) -> dict[str, Any]:
    """Whether dbt can run in this deployment, checked without importing it, and the dbt steps."""
    core = importlib.util.find_spec("dbt") is not None and importlib.util.find_spec("dbt.cli.main") is not None
    adapter = importlib.util.find_spec("dbt.adapters.clickhouse") is not None if core else False
    version = None
    if core:
        try:
            from importlib.metadata import version as pkg_version

            version = pkg_version("dbt-core")
        except Exception:  # noqa: BLE001
            version = None
    return {
        "installed": core,
        "version": version,
        "clickhouse_adapter": adapter,
        "ready": core and adapter,
        "install_hint": "pip install dbt-core dbt-clickhouse  (in the pipeline worker's environment)",
        "engine": ENGINES["dbt"],
        "steps": [t.model_dump(mode="json") for t in await _transforms(session, principal.workspace_id, engine="dbt")],
    }


__all__ = ["router"]
