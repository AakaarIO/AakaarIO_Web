# app/api/blueprint.py
# FastAPI endpoint for the Blueprint Agent
# POST /api/v1/app/blueprint/generate
# POST /api/v1/app/blueprint/followups

import logging
from typing import Optional

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.core.config import limiter, user_or_ip
from app.core.deps import CurrentUser
from app.services.credits import credit_charge
from app.services.outbox import emit_standalone, sanitise_prompt

from agents.blueprint.blueprint_builder import build_blueprint
from agents.blueprint.blueprint_checks import run_all_checks, BlueprintCheckError
from agents.blueprint.followup_questions import generate_followups

log = logging.getLogger("aakaario.api.blueprint")

blueprintAPI = APIRouter(
    prefix="/api/v1/app/blueprint",
    tags=["Blueprint Agent API"]
)


class BlueprintRequest(BaseModel):
    description: str = Field(min_length=1, max_length=8000)
    # Ignored: the owner is always the authenticated caller. Kept so older
    # clients that still send it are not rejected.
    user_id: Optional[str] = None


@blueprintAPI.post("/generate")
@limiter.limit("10/minute", key_func=user_or_ip)
async def generate_blueprint(request: Request, body: BlueprintRequest, current: CurrentUser):
    """
    Blueprint Agent — generates a complete system blueprint.

    Takes a plain English description and returns a BlueprintJSON
    containing entities, relationships, API endpoints, DB schema,
    pages, and auth model.

    Returns:
        200 — BlueprintJSON with quality check results
        422 — Blueprint failed blocking quality checks
        503 — Gemini unavailable
    """
    uid = current["uid"]
    with credit_charge(uid, "blueprint") as billing:
        try:
            blueprint = await build_blueprint(user_request=body.description, user_id=uid)
        except Exception as e:  # noqa: BLE001
            log.error("blueprint generation failed: %s", e)
            billing.refund()
            return JSONResponse(status_code=503, content={
                "error": "Blueprint generation failed, please retry"})
    try:

        # Run quality checks
        try:
            check_results = run_all_checks(blueprint)
            checks_summary = [
                {
                    "check": r.check_name,
                    "passed": r.passed,
                    "blocking": r.blocking,
                    "message": r.message
                }
                for r in check_results
            ]
        except BlueprintCheckError as e:
            emit_standalone("blueprint.completed", tenant_key=uid, subject=("user", uid), agent=1,
                            payload={"ok": False, "blocking_failure": str(e)[:200]})
            return JSONResponse(
                status_code=422,
                content={
                    "error": "Blueprint failed quality checks",
                    "detail": str(e)
                }
            )

        # IP-10 (Discovery brief done) and IP-20 (Agent 1 output) for Orion.
        system_type = str(blueprint.system_type)
        emit_standalone("discovery.brief_completed", tenant_key=uid, subject=("user", uid), agent=0,
                        payload={"system_type": system_type,
                                 "prompt": sanitise_prompt(body.description)})
        emit_standalone("blueprint.completed", tenant_key=uid, subject=("user", uid), agent=1,
                        payload={"ok": True, "blueprint_id": blueprint.blueprint_id,
                                 "system_type": system_type, "confidence": blueprint.confidence,
                                 "entities": [e.name for e in blueprint.entities][:30],
                                 "checks": checks_summary})
        # Return blueprint + check results
        return JSONResponse(
            status_code=200,
            content={
                "blueprint": blueprint.model_dump(),
                "quality_checks": checks_summary,
                "metadata": {
                    "blueprint_id": blueprint.blueprint_id,
                    "system_type": str(blueprint.system_type),
                    "confidence": blueprint.confidence,
                    "entity_count": len(blueprint.entities),
                    "endpoint_count": len(blueprint.api_endpoints.endpoints),
                    "table_count": len(blueprint.db_tables),
                    "page_count": len(blueprint.pages),
                }
            }
        )

    except Exception as e:  # noqa: BLE001
        log.exception("blueprint post-processing failed: %s", e)
        return JSONResponse(status_code=500, content={"error": "Unexpected error"})


class AnsweredQuestion(BaseModel):
    id: Optional[str] = None
    question: str
    answer: str


class FollowupRequest(BaseModel):
    description: str
    system_type: Optional[str] = None
    entities: list[str] = Field(default_factory=list)
    answered: list[AnsweredQuestion] = Field(default_factory=list)
    # Discovery topics to ask about next, most important first (e.g.
    # ["auth"], ["database", "roles"]). Empty = the agent picks.
    focus_topics: list[str] = Field(default_factory=list)
    limit: int = Field(default=4, ge=1, le=5)
    user_id: Optional[str] = None  # ignored; the caller's account is used


@blueprintAPI.post("/followups")
@limiter.limit("30/minute", key_func=user_or_ip)
async def blueprint_followups(request: Request, body: FollowupRequest, current: CurrentUser):
    """
    Blueprint Agent — follow-up questions.

    After the first blueprint, returns a few short, plain-language questions
    (each with 2–4 tap-able options) that fill in context the description
    left out. Questions already answered are never repeated. Each option may
    switch product features on or off (see followup_questions.FEATURES).

    Returns:
        200 — {"questions": [{id, question, why, options, allow_custom}]}
        503 — Gemini unavailable or no usable questions
    """
    with credit_charge(current["uid"], "followups") as billing:
        try:
            questions = await generate_followups(
                user_request=body.description,
                system_type=body.system_type or "",
                entities=body.entities,
                answered=[a.model_dump() for a in body.answered],
                focus_topics=body.focus_topics,
                limit=body.limit,
                user_id=current["uid"],
            )
        except Exception as e:  # noqa: BLE001
            log.error("followups failed: %s", e)
            billing.refund()
            return JSONResponse(status_code=503, content={"error": "Follow-up questions unavailable"})
    return JSONResponse(status_code=200, content={"questions": questions})


@blueprintAPI.get("/health")
def blueprint_health():
    """Quick health check for Blueprint Agent."""
    return JSONResponse(
        status_code=200,
        content={
            "status": "ok",
            "agent": "Blueprint Agent",
            "version": "1.0.0",
            "sub_modules": [
                "intent_classifier",
                "entity_extractor",
                "relationship_mapper",
                "api_planner",
                "schema_planner",
                "blueprint_builder",
                "blueprint_checks",
                "followup_questions"
            ]
        }
    )