# app/agents/blueprint/api_planner.py
# BP-T04 — API Planner.
# Turn entities + relationships into a REST endpoint map. This is the contract
# the Backend Agent implements and the Frontend Agent wires against, so it is
# fully deterministic — no LLM call, no variance between runs.

import logging

from .schemas import (
    APIEndpointMap, EndpointSpec, EntitySpec, PlanConstraints,
    RelationshipSpec, to_snake,
)

log = logging.getLogger("aakaario.blueprint.api")

API_PREFIX = "/api/v1"

# The 4 auth routes exist regardless of system type.
AUTH_ENDPOINTS = [
    ("POST", "/auth/login", "login", False),
    ("POST", "/auth/register", "register", False),
    ("POST", "/auth/refresh", "refreshToken", False),
    ("POST", "/auth/logout", "logout", True),
]


def _plural(entity: str) -> str:
    """Entity 'OrderItem' -> collection path segment 'order-items'."""
    snake = to_snake(entity)
    if snake.endswith(("s", "x", "z", "ch", "sh")):
        plural = snake + "es"
    elif snake.endswith("y") and not snake.endswith(("ay", "ey", "iy", "oy", "uy")):
        plural = snake[:-1] + "ies"
    else:
        plural = snake + "s"
    return plural.replace("_", "-")


def _handler(verb: str, entity: str, suffix: str = "") -> str:
    """camelCase handler name: getCustomers / createCustomer / getOrderItems."""
    head = verb + entity + suffix
    return head[0].lower() + head[1:]


def plan_api(
    entities: list[EntitySpec],
    relationships: list[RelationshipSpec],
    plan_config: PlanConstraints | None = None,
) -> tuple[APIEndpointMap, list[str]]:
    """
    Returns (APIEndpointMap, warnings).

    Endpoint budget is enforced by dropping NESTED routes first, then extra
    CRUD verbs, always preserving the 4 auth routes and each entity's core
    list/create/read routes.
    """
    plan_config = plan_config or PlanConstraints()
    warnings: list[str] = []

    core: list[EndpointSpec] = []
    nested: list[EndpointSpec] = []

    # ── auth (always, never trimmed) ───────────────────────────────────────
    for method, path, handler, auth_required in AUTH_ENDPOINTS:
        core.append(EndpointSpec(
            method=method, path=f"{API_PREFIX}{path}",  # type: ignore[arg-type]
            handler_name=handler, auth_required=auth_required,
        ))

    # ── CRUD per entity ────────────────────────────────────────────────────
    # Join entities are managed through their parent, so they get no routes.
    exposed = [e for e in entities if not e.is_join and e.name not in ("Session",)]

    for ent in exposed:
        collection = f"{API_PREFIX}/{_plural(ent.name)}"
        item = f"{collection}/{{id}}"
        schema = ent.name

        core.append(EndpointSpec(
            method="GET", path=collection, handler_name=_handler("get", ent.name + "s"),
            auth_required=True, response_schema=f"{schema}[]", entity=ent.name,
        ))
        core.append(EndpointSpec(
            method="POST", path=collection, handler_name=_handler("create", ent.name),
            auth_required=True, request_schema=f"Create{schema}Dto",
            response_schema=schema, entity=ent.name,
        ))
        core.append(EndpointSpec(
            method="GET", path=item, handler_name=_handler("get", ent.name, "ById"),
            auth_required=True, response_schema=schema, entity=ent.name,
        ))
        core.append(EndpointSpec(
            method="PUT", path=item, handler_name=_handler("update", ent.name),
            auth_required=True, request_schema=f"Update{schema}Dto",
            response_schema=schema, entity=ent.name,
        ))
        core.append(EndpointSpec(
            method="DELETE", path=item, handler_name=_handler("delete", ent.name),
            auth_required=True, required_role="ADMIN", entity=ent.name,
        ))

    # ── nested routes for 1:N parents ──────────────────────────────────────
    exposed_names = {e.name for e in exposed}
    for rel in relationships:
        if rel.cardinality != "1:N":
            continue
        if rel.from_entity not in exposed_names or rel.to_entity not in exposed_names:
            continue
        if rel.from_entity == "User":
            continue  # /users/{id}/everything is noise; the list route is filtered instead
        nested.append(EndpointSpec(
            method="GET",
            path=f"{API_PREFIX}/{_plural(rel.from_entity)}/{{id}}/{_plural(rel.to_entity)}",
            handler_name=_handler("get", rel.from_entity, f"{rel.to_entity}s"),
            auth_required=True, response_schema=f"{rel.to_entity}[]",
            entity=rel.to_entity,
        ))

    # ── enforce the endpoint budget ────────────────────────────────────────
    budget = plan_config.max_api_endpoints
    selected = core + nested

    if len(selected) > budget:
        dropped_nested = len(selected) - budget
        if dropped_nested >= len(nested):
            warnings.append(
                f"endpoint budget {budget} exceeded — dropped all {len(nested)} nested route(s)"
            )
            selected = core[:budget]
            if len(core) > budget:
                warnings.append(
                    f"still over budget after dropping nested routes: "
                    f"{len(core)} core routes truncated to {budget}"
                )
        else:
            keep = len(nested) - dropped_nested
            warnings.append(
                f"endpoint budget {budget} exceeded — dropped {dropped_nested} nested route(s)"
            )
            selected = core + nested[:keep]

    api_map = APIEndpointMap()
    for ep in selected:
        api_map.add(ep)

    for w in warnings:
        log.warning("[api_planner] %s", w)

    return api_map, warnings
