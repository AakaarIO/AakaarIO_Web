# agents/blueprint/blueprint_builder.py
# BP-T06 — BlueprintJSON Builder + Validator
# Purpose: Assemble all 5 sub-module outputs into one blueprint.json
#          and validate it against the Pydantic BlueprintJSON schema.
# Acceptance criteria:
#   - Assembles without error for CRM, e-commerce, booking inputs
#   - Every entity in db_tables has matching endpoint in api_endpoints
#   - Pydantic validation passes on fully assembled object

import uuid
import logging
from datetime import datetime, timezone

from models.blueprint import (
    BlueprintJSON, SystemType, EntitySpec, RelationshipSpec,
    APIEndpointMap, TableSpec, PageSpec, AuthModel, TechStack
)
from agents.blueprint.intent_classifier import classify_intent
from agents.blueprint.entity_extractor import extract_entities
from agents.blueprint.relationship_mapper import map_relationships
from agents.blueprint.api_planner import plan_api
from agents.blueprint.schema_planner import plan_schema

logger = logging.getLogger("blueprint_builder")


def _build_pages(
    entities: list[EntitySpec],
    api_map: APIEndpointMap
) -> list[PageSpec]:
    """
    Generates frontend pages based on entities and endpoints.
    Always includes LoginPage, RegisterPage, DashboardPage.
    Adds one CRUD page per core entity.
    """
    pages = []

    # Always include auth pages
    pages += [
        PageSpec(
            name="LoginPage",
            path="/login",
            entity=None,
            auth_required=False,
            page_type="auth"
        ),
        PageSpec(
            name="RegisterPage",
            path="/register",
            entity=None,
            auth_required=False,
            page_type="auth"
        ),
        PageSpec(
            name="DashboardPage",
            path="/dashboard",
            entity=None,
            auth_required=True,
            page_type="dashboard"
        ),
    ]

    # Add CRUD pages for core entities
    for entity in entities:
        if not entity.is_core:
            continue
        if entity.name in ("User",):
            continue  # skip User — handled by auth pages

        entity_path = entity.table_name.replace("_", "-")
        pages.append(PageSpec(
            name=f"{entity.name}ListPage",
            path=f"/{entity_path}",
            entity=entity.name,
            auth_required=True,
            page_type="list"
        ))
        pages.append(PageSpec(
            name=f"{entity.name}DetailPage",
            path=f"/{entity_path}/{{id}}",
            entity=entity.name,
            auth_required=True,
            page_type="detail"
        ))

    return pages


def _build_auth_model(api_map: APIEndpointMap) -> AuthModel:
    """
    Derives auth model from endpoint auth_required flags.
    Default roles: ADMIN (all access) and USER (limited access).
    """
    all_handlers = [e.handler_name for e in api_map.endpoints]
    user_handlers = [
        e.handler_name for e in api_map.endpoints
        if e.auth_required
    ]

    return AuthModel(
        roles=["ADMIN", "USER"],
        permissions={
            "ADMIN": all_handlers,
            "USER": user_handlers
        }
    )


async def build_blueprint(
    user_request: str,
    user_id: str = "anonymous"
) -> BlueprintJSON:
    """
    Runs the full Blueprint Agent pipeline:
    1. Intent Classifier → SystemType
    2. Entity Extractor → EntitySpec list
    3. Relationship Mapper → RelationshipSpec list
    4. API Planner → APIEndpointMap
    5. Schema Planner → TableSpec list
    6. Assembles + validates BlueprintJSON

    Args:
        user_request: raw user description
        user_id: for security logging

    Returns:
        Fully validated BlueprintJSON

    Raises:
        ValueError if any step fails or validation fails
    """
    logger.info(f"[blueprint_builder] Starting pipeline for: '{user_request[:60]}'")

    # Step 1 — Classify intent
    logger.info("[blueprint_builder] Step 1: Intent Classification")
    classification = await classify_intent(user_request, user_id=user_id)
    system_type = classification.system_type
    logger.info(f"[blueprint_builder] SystemType: {system_type} ({classification.confidence:.2f})")

    # Step 2 — Extract entities
    logger.info("[blueprint_builder] Step 2: Entity Extraction")
    entities = await extract_entities(user_request, system_type, user_id=user_id)
    logger.info(f"[blueprint_builder] Entities: {[e.name for e in entities]}")

    # Step 3 — Map relationships
    logger.info("[blueprint_builder] Step 3: Relationship Mapping")
    relationships = await map_relationships(user_request, entities, user_id=user_id)
    logger.info(f"[blueprint_builder] Relationships: {len(relationships)}")

    # Step 4 — Plan API
    logger.info("[blueprint_builder] Step 4: API Planning")
    api_map = await plan_api(
        user_request, entities, relationships,
        system_type, user_id=user_id
    )
    logger.info(f"[blueprint_builder] Endpoints: {len(api_map.endpoints)}")

    # Step 5 — Plan Schema
    logger.info("[blueprint_builder] Step 5: Schema Planning")
    db_tables = plan_schema(entities, relationships)
    logger.info(f"[blueprint_builder] Tables: {len(db_tables)}")

    # Step 6 — Build pages and auth model
    pages = _build_pages(entities, api_map)
    auth_model = _build_auth_model(api_map)

    # Step 7 — Assemble BlueprintJSON
    logger.info("[blueprint_builder] Step 6: Assembling BlueprintJSON")
    blueprint = BlueprintJSON(
        blueprint_id=str(uuid.uuid4()),
        version="1.0.0",
        created_at=datetime.now(timezone.utc).isoformat(),
        original_request=user_request,
        system_type=system_type,
        confidence=classification.confidence,
        entities=entities,
        relationships=relationships,
        api_endpoints=api_map,
        db_tables=db_tables,
        pages=pages,
        auth_model=auth_model,
        tech_stack=TechStack()
    )

    # Step 8 — Validate with Pydantic (automatic on construction)
    # If we reach here, validation passed
    logger.info(
        f"[blueprint_builder] Blueprint assembled successfully: "
        f"id={blueprint.blueprint_id}"
    )

    return blueprint