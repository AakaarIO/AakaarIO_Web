# app/api/blueprint.py
# FastAPI endpoint for the Blueprint Agent
# POST /api/v1/app/blueprint/generate
# POST /api/v1/app/blueprint/followups

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from pydantic import BaseModel
from typing import Optional
from pydantic import Field

from agents.blueprint.blueprint_builder import build_blueprint
from agents.blueprint.blueprint_checks import run_all_checks, BlueprintCheckError
from agents.blueprint.followup_questions import generate_followups
from app.core.ai_guard import AIUser
from app.ace.guard import metered

blueprintAPI = APIRouter(
    prefix="/api/v1/app/blueprint",
    tags=["Blueprint Agent API"]
)


class BlueprintRequest(BaseModel):
    description: str
    user_id: Optional[str] = "anonymous"


@blueprintAPI.post("/generate")
@metered("blueprint.generate", prompt=lambda kw: kw["body"].description)
async def generate_blueprint(body: BlueprintRequest, user: AIUser):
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
    try:
        # Run full pipeline
        blueprint = await build_blueprint(
            user_request=body.description,
            user_id=str(user["uid"])
        )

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
            return JSONResponse(
                status_code=422,
                content={
                    "error": "Blueprint failed quality checks",
                    "detail": str(e)
                }
            )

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

    except ValueError as e:
        return JSONResponse(
            status_code=503,
            content={
                "error": "Blueprint generation failed",
                "detail": str(e)
            }
        )
    except Exception as e:
        return JSONResponse(
            status_code=500,
            content={
                "error": "Unexpected error",
                "detail": str(e)
            }
        )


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
    user_id: Optional[str] = "anonymous"


@blueprintAPI.post("/followups")
@metered("blueprint.followups", prompt=lambda kw: kw["body"].description)
async def blueprint_followups(body: FollowupRequest, user: AIUser):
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
    try:
        questions = await generate_followups(
            user_request=body.description,
            system_type=body.system_type or "",
            entities=body.entities,
            answered=[a.model_dump() for a in body.answered],
            focus_topics=body.focus_topics,
            limit=body.limit,
            user_id=str(user["uid"]),
        )
        return JSONResponse(status_code=200, content={"questions": questions})
    except ValueError as e:
        return JSONResponse(
            status_code=503,
            content={"error": "Follow-up questions unavailable", "detail": str(e)}
        )
    except Exception as e:
        return JSONResponse(
            status_code=500,
            content={"error": "Unexpected error", "detail": str(e)}
        )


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