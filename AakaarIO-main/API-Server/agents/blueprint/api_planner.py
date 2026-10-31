# agents/blueprint/api_planner.py
# BP-T04 — API Planner Sub-module
# Purpose: Turn entities + relationships into a REST endpoint map.
# Acceptance criteria:
#   - CRM with Customer/Contact/Deal → at least 15 endpoints
#   - Auth routes always present regardless of system type
#   - APIEndpointMap round-trips to JSON without data loss

import logging
from models.blueprint import (
    EntitySpec, RelationshipSpec, SystemType,
    APIEndpoint, APIEndpointMap, HttpMethod
)
from utils.llm_provider import LLMProviderInterface
from utils.prompt_safety import wrap_user_input, get_safety_system_instruction

logger = logging.getLogger("api_planner")

# Max endpoints per plan tier
DEFAULT_MAX_ENDPOINTS = 50

SYSTEM_PROMPT = get_safety_system_instruction() + """

You are an API Planner for a software generation system.
Your job is to generate a complete REST API endpoint map.

Rules:
1. Always include these 4 auth endpoints regardless of system type:
   - POST /api/v1/auth/register
   - POST /api/v1/auth/login
   - POST /api/v1/auth/refresh
   - POST /api/v1/auth/logout

2. For every core entity generate standard CRUD endpoints:
   - GET /api/v1/{entity}s — list all (paginated)
   - POST /api/v1/{entity}s — create new
   - GET /api/v1/{entity}s/{id} — get by id
   - PUT /api/v1/{entity}s/{id} — update by id
   - DELETE /api/v1/{entity}s/{id} — delete by id

3. For 1:N relationships generate nested routes:
   - GET /api/v1/{parent}s/{id}/{child}s

4. handler_name must be unique across all endpoints
   (e.g. list_customers, create_customer, get_customer_by_id)

5. Use snake_case for handler names
6. Set auth_required=false only for: register, login, and public GET list endpoints

Return ONLY valid JSON array in this exact format:
[
  {
    "method": "GET",
    "path": "/api/v1/customers",
    "description": "List all customers with pagination",
    "auth_required": true,
    "handler_name": "list_customers",
    "entity": "Customer"
  }
]
"""


async def plan_api(
    user_request: str,
    entities: list[EntitySpec],
    relationships: list[RelationshipSpec],
    system_type: SystemType,
    max_endpoints: int = DEFAULT_MAX_ENDPOINTS,
    user_id: str = "anonymous"
) -> APIEndpointMap:
    """
    Generates complete REST API endpoint map.

    Args:
        user_request: original user description
        entities: list of EntitySpec from BP-T02
        relationships: list of RelationshipSpec from BP-T03
        system_type: classified system type from BP-T01
        max_endpoints: maximum number of endpoints allowed
        user_id: for security logging

    Returns:
        APIEndpointMap with all endpoints

    Raises:
        ValueError if planning fails
    """
    llm = LLMProviderInterface()
    safe_input = wrap_user_input(user_request, user_id=user_id)

    # Build entity summary for prompt
    core_entities = [e for e in entities if e.is_core]
    entity_list = "\n".join(
        f"- {e.name} (table: {e.table_name})"
        for e in core_entities
    )

    # Build relationship summary
    rel_list = "\n".join(
        f"- {r.from_entity} {r.cardinality} {r.to_entity}"
        + (f" through {r.through_entity}" if r.through_entity else "")
        for r in relationships
    )

    prompt = f"""Generate a complete REST API endpoint map for this {system_type.value} system.

{safe_input}

Core entities:
{entity_list}

Relationships:
{rel_list}

Requirements:
- Always include 4 auth endpoints (register, login, refresh, logout)
- Generate CRUD endpoints for every core entity
- Generate nested routes for 1:N relationships
- Make handler_name unique for every endpoint
- Maximum {max_endpoints} endpoints total

Return ONLY a JSON array of endpoint objects."""

    try:
        result = await llm.generate_json(
            prompt=prompt,
            system_instruction=SYSTEM_PROMPT,
            temperature=0.1
        )

        if not isinstance(result, list):
            raise ValueError(f"Expected list, got {type(result)}")

        endpoints = []
        seen_handlers = set()

        for item in result:
            handler = item.get("handler_name", "")

            # Ensure handler names are unique
            if handler in seen_handlers:
                handler = f"{handler}_{len(seen_handlers)}"
            seen_handlers.add(handler)

            try:
                method = HttpMethod(item.get("method", "GET"))
            except ValueError:
                method = HttpMethod.GET

            endpoint = APIEndpoint(
                method=method,
                path=item.get("path", ""),
                description=item.get("description", ""),
                auth_required=bool(item.get("auth_required", True)),
                handler_name=handler,
                entity=item.get("entity")
            )
            endpoints.append(endpoint)

        # Enforce max endpoints limit
        if len(endpoints) > max_endpoints:
            logger.warning(
                f"[api_planner] Trimmed endpoints from "
                f"{len(endpoints)} to {max_endpoints}"
            )
            endpoints = endpoints[:max_endpoints]

        # Verify auth routes are present
        paths = [e.path for e in endpoints]
        required_auth = [
            "/api/v1/auth/register",
            "/api/v1/auth/login",
            "/api/v1/auth/refresh",
            "/api/v1/auth/logout"
        ]
        for auth_path in required_auth:
            if auth_path not in paths:
                logger.warning(
                    f"[api_planner] Missing auth endpoint {auth_path} — adding it"
                )
                method_map = {
                    "/api/v1/auth/register": HttpMethod.POST,
                    "/api/v1/auth/login":    HttpMethod.POST,
                    "/api/v1/auth/refresh":  HttpMethod.POST,
                    "/api/v1/auth/logout":   HttpMethod.POST,
                }
                handler_map = {
                    "/api/v1/auth/register": "register_user",
                    "/api/v1/auth/login":    "login_user",
                    "/api/v1/auth/refresh":  "refresh_token",
                    "/api/v1/auth/logout":   "logout_user",
                }
                endpoints.append(APIEndpoint(
                    method=method_map[auth_path],
                    path=auth_path,
                    description=f"Auth endpoint: {auth_path}",
                    auth_required=False,
                    handler_name=handler_map[auth_path],
                    entity=None
                ))

        api_map = APIEndpointMap(endpoints=endpoints)

        logger.info(
            f"[api_planner] Generated {len(endpoints)} endpoints"
        )

        return api_map

    except Exception as e:
        logger.error(f"[api_planner] Failed: {e}")
        raise ValueError(f"API planning failed: {e}")