# app/agents/blueprint/blueprint_builder.py
# BP-T06 — BlueprintJSON Builder + Validator.
# Assemble all five sub-module outputs into one blueprint.json and validate it
# against the Pydantic schema BEFORE anything downstream ever sees it.

import json
import logging
import re
from pathlib import Path

from .schemas import (
    APIEndpointMap, AuthModel, BlueprintJSON, EntitySpec, PageSpec,
    PlanConstraints, RelationshipSpec, SystemType, TableSpec, to_snake,
)

log = logging.getLogger("aakaario.blueprint.builder")

# Blueprints go to the artifact store (app/services/artifacts.py): S3 when
# ARTIFACTS_BUCKET is set, API-Server/artifacts/ otherwise (P6).
ARTIFACT_ROOT = Path(__file__).resolve().parents[3] / "artifacts" / "blueprints"

ALWAYS_PAGES = [
    ("LoginPage", "/login", False),
    ("RegisterPage", "/register", False),
    ("DashboardPage", "/dashboard", True),
]


def _entity_pages(
    entities: list[EntitySpec], api_map: APIEndpointMap
) -> list[PageSpec]:
    """One list/detail page per exposed core entity, wired to its real endpoints."""
    pages: list[PageSpec] = []
    for ent in entities:
        if ent.is_join or ent.name in ("Session", "User"):
            continue
        related = [k for k, ep in api_map.endpoints.items() if ep.entity == ent.name]
        if not related:
            continue
        pages.append(PageSpec(
            name=f"{ent.name}ListPage",
            route=f"/{to_snake(ent.name).replace('_', '-')}s",
            auth_required=True,
            components=[f"{ent.name}Table", f"{ent.name}Form", "Pagination"],
            endpoints=related,
        ))
    return pages


def _derive_auth_model(api_map: APIEndpointMap) -> AuthModel:
    """Roles and permissions come from the endpoints' own auth flags."""
    roles = {"USER", "ADMIN"}
    permissions: dict[str, list[str]] = {"USER": [], "ADMIN": []}

    for key, ep in api_map.endpoints.items():
        if not ep.auth_required:
            continue
        if ep.required_role:
            roles.add(ep.required_role)
            permissions.setdefault(ep.required_role, []).append(key)
        else:
            permissions["USER"].append(key)
        if key not in permissions["ADMIN"]:
            permissions["ADMIN"].append(key)

    return AuthModel(strategy="jwt-bearer", roles=sorted(roles), permissions=permissions)


# project_id / task_id become path segments, so they must be opaque identifiers.
# Anything else (absolute paths, '..', separators) would escape ARTIFACT_ROOT:
# pathlib does not normalise '..', and an absolute segment discards the base
# entirely (Path('/a/b') / '/etc' == Path('/etc')).
_SAFE_SEGMENT = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def _safe_segment(value: str, field: str) -> str:
    text = str(value)
    if not _SAFE_SEGMENT.match(text):
        raise ValueError(
            f"{field} must match [A-Za-z0-9_-]{{1,64}}; refusing to build a path from {text!r}"
        )
    return text


def _write_artifact(project_id: str, task_id: str, blueprint: BlueprintJSON) -> str:
    """Persist blueprint.json to the artifact store (P6) and return its key."""
    from app.services.artifacts import sha256, store

    safe_project = _safe_segment(project_id, "project_id")
    safe_task = _safe_segment(task_id, "task_id")

    key = f"blueprints/{safe_project}/{safe_task}.json"
    data = json.dumps(blueprint.model_dump(mode="json"), indent=2).encode("utf-8")
    store.put(key, data, content_type="application/json")
    log.info("blueprint written to %s", key)

    # IP-51: Orion's embedding worker fetches the body by key; the event never carries it.
    from app.core.context import current_user_id
    from app.services.outbox import emit_standalone

    uid = current_user_id.get()
    if uid:
        emit_standalone("artifact.created", tenant_key=uid, subject=("project", safe_project), agent=1,
                        payload={"kind": "blueprint", "key": key, "sha256": sha256(data),
                                 "bytes": len(data), "store": "s3" if store.is_remote else "local"})
    return key


def build_blueprint(
    *,
    project_id: str,
    task_id: str,
    app_name: str,
    description: str,
    system_type: SystemType,
    entities: list[EntitySpec],
    relationships: list[RelationshipSpec],
    api_map: APIEndpointMap,
    tables: list[TableSpec],
    plan_config: PlanConstraints | None = None,
    warnings: list[str] | None = None,
    persist: bool = True,
) -> tuple[BlueprintJSON, str | None]:
    """
    Assemble and validate. Returns (BlueprintJSON, artifact_key).

    Raises pydantic.ValidationError if the assembled object is invalid — that
    is a hard gate, not advisory.
    """
    plan_config = plan_config or PlanConstraints()
    warnings = list(warnings or [])

    pages: list[PageSpec] = [
        PageSpec(name=name, route=route, auth_required=auth, components=[], endpoints=[])
        for name, route, auth in ALWAYS_PAGES
    ]
    pages.extend(_entity_pages(entities, api_map))

    if len(pages) > plan_config.max_pages:
        warnings.append(
            f"page budget {plan_config.max_pages} exceeded ({len(pages)}) — truncated"
        )
        pages = pages[:plan_config.max_pages]

    blueprint = BlueprintJSON(
        project_id=project_id,
        system_type=system_type,
        app_name=app_name,
        description=description,
        pages=pages,
        api_endpoints=api_map.as_list,
        db_tables=tables,
        entities=entities,
        relationships=relationships,
        auth_model=_derive_auth_model(api_map),
        integrations=[],
        warnings=warnings,
    )

    artifact_key = _write_artifact(project_id, task_id, blueprint) if persist else None
    return blueprint, artifact_key
