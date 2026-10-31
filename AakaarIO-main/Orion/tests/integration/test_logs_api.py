"""Phase 9's log-query acceptance criterion at the real HTTP/DB boundary:
the query API returns only entries matching a given run_id, and correctly
filters by level and date range. The filter predicate itself is proven
infra-free in `tests/unit/test_log_filter.py`; this proves the real SQL
`WHERE` construction, which needs Postgres.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from shared.auth_rbac.permissions import sync_catalog
from shared.auth_rbac.repository import PermissionRepository, RoleRepository
from shared.auth_rbac.tokens import create_access_token
from shared.db.models.log_entry import LogLevel
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.logs.service import LogService
from shared.runs.service import RunService

pytestmark = pytest.mark.integration


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
async def logs_user(session: AsyncSession, workspace: Workspace, user: User) -> User:
    codes = await sync_catalog(session)
    permission_repo = PermissionRepository(session)
    roles = RoleRepository(session, workspace.id)
    role = await roles.create(name="logs-access", description="logs read")
    for code in codes:
        resource, _, action = code.partition(":")
        if resource != "logs":
            continue
        permission = await permission_repo.get_by_code(resource=resource, action=action)
        assert permission is not None
        await roles.grant_permission(role_id=role.id, permission_id=permission.id)
    await roles.assign_to_user(user_id=user.id, role_id=role.id)
    return user


@pytest.fixture
def logs_token(logs_user: User) -> str:
    return create_access_token(user_id=logs_user.id, workspace_id=logs_user.workspace_id)


async def test_query_filters_by_run_id_and_level(
    session: AsyncSession, workspace: Workspace, belt_client: AsyncClient, logs_token: str
) -> None:
    runs = RunService(session, workspace.id)
    target_run = await runs.create(run_type="test.target")
    other_run = await runs.create(run_type="test.other")
    await session.flush()

    service = LogService(session, workspace.id)
    await service.write(
        level=LogLevel.INFO, message="target info", source="test", run_id=target_run.id
    )
    await service.write(
        level=LogLevel.ERROR, message="target error", source="test", run_id=target_run.id
    )
    await service.write(
        level=LogLevel.ERROR, message="other run error", source="test", run_id=other_run.id
    )
    await session.commit()

    response = await belt_client.get(
        "/api/v1/logs", params={"run_id": str(target_run.id)}, headers=_auth(logs_token)
    )
    assert response.status_code == 200
    body = response.json()
    assert {e["run_id"] for e in body} == {str(target_run.id)}
    assert {e["message"] for e in body} == {"target info", "target error"}

    level_filtered = await belt_client.get(
        "/api/v1/logs",
        params={"run_id": str(target_run.id), "level": "ERROR"},
        headers=_auth(logs_token),
    )
    level_body = level_filtered.json()
    assert [e["message"] for e in level_body] == ["target error"]


async def test_query_filters_by_date_range(
    session: AsyncSession, workspace: Workspace, belt_client: AsyncClient, logs_token: str
) -> None:
    service = LogService(session, workspace.id)
    await service.write(level=LogLevel.INFO, message="just written", source="test")
    await session.commit()

    now = datetime.now(UTC)
    in_range = await belt_client.get(
        "/api/v1/logs",
        params={"since": (now - timedelta(minutes=5)).isoformat()},
        headers=_auth(logs_token),
    )
    assert any(e["message"] == "just written" for e in in_range.json())

    out_of_range = await belt_client.get(
        "/api/v1/logs",
        params={"until": (now - timedelta(days=1)).isoformat()},
        headers=_auth(logs_token),
    )
    assert not any(e["message"] == "just written" for e in out_of_range.json())


async def test_logs_query_requires_permission(belt_client: AsyncClient, token: str) -> None:
    response = await belt_client.get("/api/v1/logs", headers=_auth(token))
    assert response.status_code == 403
