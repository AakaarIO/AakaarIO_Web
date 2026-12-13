"""Pipeline CRUD, cycle rejection at the HTTP boundary, and RBAC.

Acceptance: a DAG containing a cycle is rejected at save time with a clear
validation error, never reaches a Run — verified end to end through the
real API, not just the pure `dag.py` unit tests.
"""

from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from shared.auth_rbac.permissions import sync_catalog
from shared.auth_rbac.repository import PermissionRepository, RoleRepository
from shared.auth_rbac.tokens import create_access_token
from shared.db.models.user import User
from shared.db.models.workspace import Workspace

pytestmark = pytest.mark.integration


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
async def pipelines_user(session: AsyncSession, workspace: Workspace, user: User) -> User:
    codes = await sync_catalog(session)
    permission_repo = PermissionRepository(session)
    roles = RoleRepository(session, workspace.id)
    role = await roles.create(name="pipelines-user", description="Full pipelines access")
    for code in codes:
        resource, _, action = code.partition(":")
        if resource != "pipelines":
            continue
        permission = await permission_repo.get_by_code(resource=resource, action=action)
        assert permission is not None
        await roles.grant_permission(role_id=role.id, permission_id=permission.id)
    await roles.assign_to_user(user_id=user.id, role_id=role.id)
    return user


@pytest.fixture
def pipelines_token(pipelines_user: User) -> str:
    return create_access_token(user_id=pipelines_user.id, workspace_id=pipelines_user.workspace_id)


def _linear_dag(name: str = "Customer 360") -> dict[str, object]:
    return {
        "name": name,
        "nodes": [
            {"key": "extract", "node_type": "SOURCE", "config": {}},
            {"key": "quality", "node_type": "QUALITY_CHECK", "config": {}},
            {"key": "load", "node_type": "WAREHOUSE_LOAD", "config": {}},
        ],
        "edges": [
            {"from_key": "extract", "to_key": "quality"},
            {"from_key": "quality", "to_key": "load"},
        ],
    }


async def test_valid_pipeline_full_crud(belt_client: AsyncClient, pipelines_token: str) -> None:
    created = await belt_client.post(
        "/api/v1/pipelines", json=_linear_dag(), headers=_auth(pipelines_token)
    )
    assert created.status_code == 201
    body = created.json()
    pipeline_id = body["id"]
    assert {n["key"] for n in body["nodes"]} == {"extract", "quality", "load"}
    assert len(body["edges"]) == 2

    fetched = await belt_client.get(
        f"/api/v1/pipelines/{pipeline_id}", headers=_auth(pipelines_token)
    )
    assert fetched.status_code == 200

    updated = await belt_client.patch(
        f"/api/v1/pipelines/{pipeline_id}",
        json={"description": "updated"},
        headers=_auth(pipelines_token),
    )
    assert updated.status_code == 200
    assert updated.json()["description"] == "updated"

    deleted = await belt_client.delete(
        f"/api/v1/pipelines/{pipeline_id}", headers=_auth(pipelines_token)
    )
    assert deleted.status_code == 204


async def test_cyclic_dag_is_rejected_at_save_never_creates_a_row(
    belt_client: AsyncClient, pipelines_token: str
) -> None:
    """The literal acceptance criterion, through the real HTTP boundary."""
    cyclic = {
        "name": "Cyclic pipeline",
        "nodes": [
            {"key": "a", "node_type": "TRANSFORM", "config": {}},
            {"key": "b", "node_type": "TRANSFORM", "config": {}},
        ],
        "edges": [{"from_key": "a", "to_key": "b"}, {"from_key": "b", "to_key": "a"}],
    }
    response = await belt_client.post(
        "/api/v1/pipelines", json=cyclic, headers=_auth(pipelines_token)
    )
    assert response.status_code == 422
    assert "cycle" in response.json()["detail"].lower()

    listed = await belt_client.get("/api/v1/pipelines", headers=_auth(pipelines_token))
    assert listed.json()["total"] == 0  # nothing was persisted


async def test_replacing_dag_with_a_cycle_leaves_the_valid_one_untouched(
    belt_client: AsyncClient, pipelines_token: str
) -> None:
    created = await belt_client.post(
        "/api/v1/pipelines", json=_linear_dag(), headers=_auth(pipelines_token)
    )
    pipeline_id = created.json()["id"]

    cyclic_replacement = {
        "nodes": [
            {"key": "x", "node_type": "TRANSFORM", "config": {}},
            {"key": "y", "node_type": "TRANSFORM", "config": {}},
        ],
        "edges": [{"from_key": "x", "to_key": "y"}, {"from_key": "y", "to_key": "x"}],
    }
    response = await belt_client.patch(
        f"/api/v1/pipelines/{pipeline_id}", json=cyclic_replacement, headers=_auth(pipelines_token)
    )
    assert response.status_code == 422

    unchanged = await belt_client.get(
        f"/api/v1/pipelines/{pipeline_id}", headers=_auth(pipelines_token)
    )
    assert {n["key"] for n in unchanged.json()["nodes"]} == {"extract", "quality", "load"}


async def test_duplicate_pipeline_name_is_409(
    belt_client: AsyncClient, pipelines_token: str
) -> None:
    await belt_client.post("/api/v1/pipelines", json=_linear_dag(), headers=_auth(pipelines_token))
    second = await belt_client.post(
        "/api/v1/pipelines", json=_linear_dag(), headers=_auth(pipelines_token)
    )
    assert second.status_code == 409


async def test_pipeline_write_requires_permission(belt_client: AsyncClient, token: str) -> None:
    response = await belt_client.post("/api/v1/pipelines", json=_linear_dag(), headers=_auth(token))
    assert response.status_code == 403


async def test_pipeline_workspace_isolation(
    session: AsyncSession,
    workspace: Workspace,
    other_workspace: Workspace,
    belt_client: AsyncClient,
    pipelines_token: str,
) -> None:
    from apps.databelt_api.services.pipeline import PipelineService

    foreign = await PipelineService(session, other_workspace.id).create(
        name="Foreign pipeline",
        description=None,
        nodes=[{"key": "a", "node_type": "TRANSFORM", "config": {}}],
        edges=[],
        actor_id=None,
    )
    response = await belt_client.get(
        f"/api/v1/pipelines/{foreign.id}", headers=_auth(pipelines_token)
    )
    assert response.status_code == 404


async def test_saving_the_canvas_keeps_quality_rules_on_steps_that_remain(
    belt_client: AsyncClient, pipelines_token: str
) -> None:
    """BUG-009: every save used to recreate all steps, cascading their rules away."""
    created = (
        await belt_client.post(
            "/api/v1/pipelines", json=_linear_dag("Keeps rules"), headers=_auth(pipelines_token)
        )
    ).json()
    url = f"/api/v1/pipelines/{created['id']}"
    quality_id = next(n["id"] for n in created["nodes"] if n["key"] == "quality")
    rule = await belt_client.post(
        "/api/v1/quality/rules",
        json={
            "dag_node_id": quality_id,
            "name": "email set",
            "rule_type": "NULL",
            "policy": "WARN",
            "config": {"column": "email"},
        },
        headers=_auth(pipelines_token),
    )
    assert rule.status_code == 201, rule.text

    async def rules() -> list[str]:
        listed = (
            await belt_client.get("/api/v1/quality/rules", headers=_auth(pipelines_token))
        ).json()
        return [r["id"] for r in listed if r["pipeline_id"] == created["id"]]

    # an autosave with a config change and one more step: same quality step, rule kept
    dag = {
        "nodes": [
            *(
                dict(n, config={"note": "edited"}) if n["key"] == "extract" else n
                for n in _linear_dag()["nodes"]
            ),
            {"key": "extra", "node_type": "TRANSFORM", "config": {}},
        ],
        "edges": [*_linear_dag()["edges"], {"from_key": "load", "to_key": "extra"}],
    }
    saved = await belt_client.patch(url, json=dag, headers=_auth(pipelines_token))
    assert saved.status_code == 200, saved.text
    assert next(n["id"] for n in saved.json()["nodes"] if n["key"] == "quality") == quality_id
    assert await rules() == [rule.json()["id"]]
    for _ in range(3):  # repeated autosaves change nothing
        await belt_client.patch(url, json=dag, headers=_auth(pipelines_token))
    assert await rules() == [rule.json()["id"]]

    # re-typing a step under the same key works (deletes run before inserts)
    retyped = {
        **dag,
        "nodes": [dict(n, node_type="CUSTOM") if n["key"] == "extra" else n for n in dag["nodes"]],
    }
    assert (
        await belt_client.patch(url, json=retyped, headers=_auth(pipelines_token))
    ).status_code == 200

    # removing the quality step removes its rules, as it should
    without = {
        "nodes": [n for n in _linear_dag()["nodes"] if n["key"] != "quality"],
        "edges": [{"from_key": "extract", "to_key": "load"}],
    }
    assert (
        await belt_client.patch(url, json=without, headers=_auth(pipelines_token))
    ).status_code == 200
    assert await rules() == []
