"""Data Quality — rules on a pipeline's QUALITY_CHECK step, and a dry run.

    GET    /api/v1/quality/rule-types        what each rule type checks and needs
    GET    /api/v1/quality/rules             every rule in the workspace, with its pipeline/step
    POST   /api/v1/quality/rules             add a rule to a QUALITY_CHECK step
    PATCH  /api/v1/quality/rules/{id}        rename / change policy or config
    DELETE /api/v1/quality/rules/{id}
    POST   /api/v1/quality/check             run rules against sample rows (no pipeline run)

Rules are executed for real by the pipeline worker (`quality.engine`). The dry
run uses the same engine on rows the caller sends, with two differences that
keep it safe inside the API process: CUSTOM_SQL is refused (user SQL runs only
in the worker), and FAIL never raises — it reports "would stop the pipeline".
"""

from __future__ import annotations

import inspect
import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.models.pipeline import DagNode, NodeType, Pipeline
from apps.databelt_api.models.quality_rule import QualityRuleRow
from apps.databelt_api.quality import checks
from apps.databelt_api.quality.engine import (
    _CHECK_FUNCTIONS,
    _SCORE_DIMENSION,
    QualityPolicy,
    QualityRule,
    QualityRuleType,
    run_quality_checks,
)
from apps.databelt_api.repositories.quality_rule import QualityRuleRepository
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/quality", tags=["quality"])

MAX_SAMPLE_ROWS = 1000
_DESCRIPTIONS = {
    QualityRuleType.NULL: "Column must not be empty.",
    QualityRuleType.DUPLICATE: "No two rows may repeat the same values in these columns.",
    QualityRuleType.TYPE: "Values must convert to the expected type (int, float, bool, str, date, datetime).",
    QualityRuleType.UNIQUENESS: "Every value in the column is unique.",
    QualityRuleType.RANGE: "Numbers fall between a minimum and/or maximum.",
    QualityRuleType.REGEX: "Values match a regular expression.",
    QualityRuleType.FRESHNESS: "Timestamps are newer than a maximum age.",
    QualityRuleType.REFERENTIAL_INTEGRITY: "Values appear in an allowed list.",
    QualityRuleType.CUSTOM_SQL: "A SQL query over the batch returns the failing rows (runs in the pipeline worker only).",
}
# auto-fix only means something for these (quality.engine._apply_auto_fix)
_AUTO_FIXABLE = {QualityRuleType.NULL, QualityRuleType.DUPLICATE, QualityRuleType.UNIQUENESS}


def _params(rule_type: QualityRuleType) -> tuple[list[str], list[str]]:
    """(required, optional) config keys for a rule type, read from its check function."""
    sig = inspect.signature(_CHECK_FUNCTIONS[rule_type])
    required, optional = [], []
    for name, p in sig.parameters.items():
        if name == "records":
            continue
        (required if p.default is inspect.Parameter.empty else optional).append(name)
    if rule_type is QualityRuleType.NULL:
        optional.append("fill_value")  # used by AUTO_FIX
    return required, optional


def _validate(rule_type: QualityRuleType, policy: QualityPolicy, config: dict[str, Any]) -> dict[str, Any]:
    required, optional = _params(rule_type)
    missing = [k for k in required if config.get(k) in (None, "", [])]
    if missing:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"{rule_type.value} needs: {', '.join(missing)}")
    unknown = sorted(set(config) - set(required) - set(optional))
    if unknown:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"{rule_type.value} doesn't use: {', '.join(unknown)}")
    if policy is QualityPolicy.AUTO_FIX and rule_type not in _AUTO_FIXABLE:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"AUTO_FIX isn't defined for {rule_type.value}; use WARN, FAIL or QUARANTINE")
    if rule_type is QualityRuleType.DUPLICATE and not isinstance(config.get("columns"), list):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "DUPLICATE needs columns as a list")
    if rule_type is QualityRuleType.RANGE and config.get("minimum") is None and config.get("maximum") is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "RANGE needs a minimum, a maximum or both")
    if rule_type is QualityRuleType.REGEX:
        import re

        try:
            re.compile(str(config["pattern"]))
        except re.error as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"pattern isn't a valid regular expression: {exc}") from exc
    return config


# ── schemas ───────────────────────────────────────────────────────────────
class RuleIn(BaseModel):
    dag_node_id: uuid.UUID
    name: str = Field(min_length=1, max_length=200)
    rule_type: QualityRuleType
    policy: QualityPolicy
    config: dict[str, Any] = Field(default_factory=dict)


class RulePatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    policy: QualityPolicy | None = None
    config: dict[str, Any] | None = None


class RuleOut(BaseModel):
    id: uuid.UUID
    name: str
    rule_type: QualityRuleType
    policy: QualityPolicy
    config: dict[str, Any]
    dag_node_id: uuid.UUID
    node_key: str
    pipeline_id: uuid.UUID
    pipeline_name: str
    dimension: str


class SampleRule(BaseModel):
    name: str = Field(default="rule", max_length=200)
    rule_type: QualityRuleType
    policy: QualityPolicy = QualityPolicy.WARN
    config: dict[str, Any] = Field(default_factory=dict)


class CheckIn(BaseModel):
    records: list[dict[str, Any]] = Field(max_length=MAX_SAMPLE_ROWS)
    rules: list[SampleRule] = Field(default_factory=list, max_length=50)
    rule_ids: list[uuid.UUID] = Field(default_factory=list, max_length=50)


# ── helpers ───────────────────────────────────────────────────────────────
async def _rows(session: AsyncSession, workspace_id: uuid.UUID, where=None) -> list[RuleOut]:
    q = (
        select(QualityRuleRow, DagNode.key, Pipeline.id, Pipeline.name)
        .join(DagNode, DagNode.id == QualityRuleRow.dag_node_id)
        .join(Pipeline, Pipeline.id == DagNode.pipeline_id)
        .where(QualityRuleRow.workspace_id == workspace_id, DagNode.workspace_id == workspace_id)
        .order_by(Pipeline.name, DagNode.key, QualityRuleRow.name)
    )
    if where is not None:
        q = q.where(where)
    out = []
    for row, key, pid, pname in (await session.execute(q)).all():
        out.append(RuleOut(id=row.id, name=row.name, rule_type=row.rule_type, policy=row.policy, config=row.config,
                           dag_node_id=row.dag_node_id, node_key=key, pipeline_id=pid, pipeline_name=pname,
                           dimension=_SCORE_DIMENSION[row.rule_type]))
    return out


async def _quality_node(session: AsyncSession, workspace_id: uuid.UUID, node_id: uuid.UUID) -> DagNode:
    node = (await session.execute(select(DagNode).where(DagNode.id == node_id, DagNode.workspace_id == workspace_id))).scalar_one_or_none()
    if node is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Pipeline step not found")
    if node.node_type is not NodeType.QUALITY_CHECK:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Rules attach to a pipeline's quality-check step")
    return node


# ── routes ────────────────────────────────────────────────────────────────
@router.get("/rule-types")
async def rule_types(_: Annotated[Principal, Depends(require_permission("pipelines", "read"))]) -> list[dict[str, Any]]:
    out = []
    for t in QualityRuleType:
        required, optional = _params(t)
        policies = [p.value for p in QualityPolicy if p is not QualityPolicy.AUTO_FIX or t in _AUTO_FIXABLE]
        out.append({"type": t.value, "description": _DESCRIPTIONS[t], "dimension": _SCORE_DIMENSION[t],
                    "required": required, "optional": optional, "policies": policies,
                    "dry_run": t is not QualityRuleType.CUSTOM_SQL})
    return out


@router.get("/rules", response_model=list[RuleOut])
async def list_rules(
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("pipelines", "read"))],
) -> list[RuleOut]:
    return await _rows(session, principal.workspace_id)


@router.post("/rules", response_model=RuleOut, status_code=status.HTTP_201_CREATED)
async def create_rule(
    payload: RuleIn,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("pipelines", "write"))],
) -> RuleOut:
    await _quality_node(session, principal.workspace_id, payload.dag_node_id)
    config = _validate(payload.rule_type, payload.policy, payload.config)
    row = await QualityRuleRepository(session, principal.workspace_id).create(
        dag_node_id=payload.dag_node_id, name=payload.name.strip(), rule_type=payload.rule_type,
        policy=payload.policy, config=config, created_by=principal.user_id,
    )
    return (await _rows(session, principal.workspace_id, QualityRuleRow.id == row.id))[0]


@router.patch("/rules/{rule_id}", response_model=RuleOut)
async def update_rule(
    rule_id: uuid.UUID,
    payload: RulePatch,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("pipelines", "write"))],
) -> RuleOut:
    repo = QualityRuleRepository(session, principal.workspace_id)
    row = await repo.get(rule_id)
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Rule not found")
    policy = payload.policy or row.policy
    config = _validate(row.rule_type, policy, payload.config if payload.config is not None else row.config)
    values: dict[str, Any] = {"policy": policy, "config": config}
    if payload.name is not None:
        values["name"] = payload.name.strip()
    await repo.update(rule_id, **values)
    return (await _rows(session, principal.workspace_id, QualityRuleRow.id == rule_id))[0]


@router.delete("/rules/{rule_id}", status_code=status.HTTP_204_NO_CONTENT, response_model=None)
async def delete_rule(
    rule_id: uuid.UUID,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("pipelines", "write"))],
) -> None:
    if not await QualityRuleRepository(session, principal.workspace_id).delete(rule_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Rule not found")


@router.post("/check")
async def dry_run(
    payload: CheckIn,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("pipelines", "read"))],
) -> dict[str, Any]:
    """Run rules on sample rows the caller sends. Nothing is stored."""
    specs: list[SampleRule] = list(payload.rules)
    if payload.rule_ids:
        saved = await _rows(session, principal.workspace_id, QualityRuleRow.id.in_(payload.rule_ids))
        if len(saved) != len(set(payload.rule_ids)):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "One of the rules wasn't found")
        specs += [SampleRule(name=r.name, rule_type=r.rule_type, policy=r.policy, config=r.config) for r in saved]
    if not specs:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Add at least one rule to check")
    if any(s.rule_type is QualityRuleType.CUSTOM_SQL for s in specs):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "CUSTOM_SQL rules run only inside the pipeline worker; trigger the pipeline to test them")
    for s in specs:
        _validate(s.rule_type, s.policy, s.config)

    # FAIL would raise on the first failing rule; in a dry run every rule should report,
    # so FAIL runs as WARN here and is flagged as "would stop the pipeline".
    rules = [QualityRule(name=s.name, rule_type=s.rule_type, policy=QualityPolicy.WARN if s.policy is QualityPolicy.FAIL else s.policy,
                         config=s.config) for s in specs]
    try:
        report = run_quality_checks(list(payload.records), rules)
    except (KeyError, TypeError, ValueError) as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"A rule couldn't run on these rows: {exc}") from exc
    outcomes = []
    stops = None
    for spec, o in zip(specs, report.outcomes):
        would_stop = spec.policy is QualityPolicy.FAIL and o.triggered
        if would_stop and stops is None:
            stops = spec.name
        outcomes.append({
            "name": spec.name, "rule_type": spec.rule_type.value, "policy": spec.policy.value,
            "passed": o.result.passed_count, "failed": o.result.failed_count, "total": o.result.total,
            "pass_rate": round(o.result.pass_rate, 4), "failed_rows": o.result.failed_row_indices[:25],
            "consequence": ("stops the pipeline" if would_stop else
                            "rows quarantined" if o.triggered and spec.policy is QualityPolicy.QUARANTINE else
                            "rows fixed" if o.triggered and spec.policy is QualityPolicy.AUTO_FIX else
                            "warning" if o.triggered else "passed"),
        })
    return {
        "outcomes": outcomes,
        "score": {k: round(v, 4) for k, v in report.score.items()},
        "overall": round(report.overall_score, 4),
        "rows_in": len(payload.records),
        "clean_rows": len(report.clean_records),
        "quarantined_rows": len(report.quarantined_records),
        "stops_pipeline": stops,
        "preview": report.clean_records[:20],
    }


__all__ = ["router"]
_ = checks  # the check functions live here; imported for clarity of the dependency
