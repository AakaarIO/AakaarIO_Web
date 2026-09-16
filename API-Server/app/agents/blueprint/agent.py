# app/agents/blueprint/agent.py
# Agent 1 — Blueprint Agent.
# Chains the six sub-modules into one call. This is the only entry point the
# Boss Agent uses.
#
#   Intent -> Entities -> Relationships -> API -> Schema -> Build+Validate

import logging
import re
from uuid import uuid4

from .schemas import (
    BlueprintJSON, PlanConstraints, RelationshipError, SystemType,
)
from .intent_classifier import classify_intent
from .entity_extractor import extract_entities
from .relationship_mapper import map_relationships
from .api_planner import plan_api
from .schema_planner import plan_schema
from .blueprint_builder import build_blueprint

log = logging.getLogger("aakaario.blueprint.agent")

_STOPWORDS = {
    "build", "me", "a", "an", "the", "app", "application", "system",
    "website", "site", "platform", "create", "make", "for", "with", "that",
    "i", "want", "need", "would", "like", "please", "my",
}


def derive_app_name(description: str, system_type: SystemType) -> str:
    """A readable project name from the user's own words."""
    words = re.findall(r"[A-Za-z][A-Za-z0-9]*", description or "")
    kept = [w for w in words if w.lower() not in _STOPWORDS][:3]
    if not kept:
        return system_type.value.replace("_", " ").title()
    return " ".join(w.capitalize() for w in kept)


async def run_blueprint_agent(
    requirement: str,
    *,
    project_id: str | None = None,
    task_id: str | None = None,
    user_id: str | None = None,
    plan_config: PlanConstraints | None = None,
    persist: bool = True,
) -> tuple[BlueprintJSON, str | None]:
    """
    Natural language in, validated BlueprintJSON out.

    Raises:
        RelationshipError      — circular cascade-delete chain
        pydantic.ValidationError — assembled blueprint failed its schema
        LLMError               — model unreachable for a required step
    """
    project_id = project_id or str(uuid4())
    task_id = task_id or str(uuid4())
    plan_config = plan_config or PlanConstraints()
    warnings: list[str] = []

    log.info("[blueprint] project=%s task=%s", project_id, task_id)

    # 1 — intent
    classification = await classify_intent(requirement, user_id=user_id)
    log.info("[blueprint] intent=%s confidence=%.2f cached=%s",
             classification.system_type.value, classification.confidence, classification.cached)
    if classification.confidence < 0.6:
        warnings.append(
            f"low-confidence intent classification ({classification.confidence:.2f}); "
            "defaulted to OTHER"
        )

    # 2 — entities
    entities = await extract_entities(
        requirement, classification.system_type, user_id=user_id,
    )
    log.info("[blueprint] %d entities", len(entities))

    # 3 — relationships (may add bridge entities)
    try:
        relationships, entities = await map_relationships(entities)
    except RelationshipError as e:
        log.error("[blueprint] %s", e)
        raise
    log.info("[blueprint] %d relationships, %d entities after bridges",
             len(relationships), len(entities))

    # 4 — API
    api_map, api_warnings = plan_api(entities, relationships, plan_config)
    warnings.extend(api_warnings)

    # 5 — schema
    tables, schema_warnings = plan_schema(entities, relationships, plan_config)
    warnings.extend(schema_warnings)

    # 6 — assemble + validate
    blueprint, artifact_key = build_blueprint(
        project_id=project_id,
        task_id=task_id,
        app_name=derive_app_name(requirement, classification.system_type),
        description=(requirement or "").strip()[:500],
        system_type=classification.system_type,
        entities=entities,
        relationships=relationships,
        api_map=api_map,
        tables=tables,
        plan_config=plan_config,
        warnings=warnings,
        persist=persist,
    )

    log.info("[blueprint] done — %d endpoints, %d tables, %d pages",
             len(blueprint.api_endpoints), len(blueprint.db_tables), len(blueprint.pages))
    return blueprint, artifact_key
