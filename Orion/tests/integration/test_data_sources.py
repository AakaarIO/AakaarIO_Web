"""DataSource CRUD, credential handling, and RBAC over HTTP.

Acceptance: a configured credential is never returned by the API in any
form — not the ciphertext, not a hint of it — only `has_credential: bool`.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.models.data_source import ConnectorType
from apps.databelt_api.services.data_source import DataSourceService
from shared.auth_rbac.permissions import sync_catalog
from shared.auth_rbac.repository import PermissionRepository, RoleRepository
from shared.auth_rbac.tokens import create_access_token
from shared.db.models.audit import AuditLog
from shared.db.models.user import User
from shared.db.models.workspace import Workspace

pytestmark = pytest.mark.integration


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
async def sources_user(session: AsyncSession, workspace: Workspace, user: User) -> User:
    codes = await sync_catalog(session)
    permission_repo = PermissionRepository(session)
    roles = RoleRepository(session, workspace.id)
    role = await roles.create(name="sources-user", description="Full sources/ingestion access")
    for code in codes:
        resource, _, action = code.partition(":")
        if resource not in ("sources", "ingestion"):
            continue
        permission = await permission_repo.get_by_code(resource=resource, action=action)
        assert permission is not None
        await roles.grant_permission(role_id=role.id, permission_id=permission.id)
    await roles.assign_to_user(user_id=user.id, role_id=role.id)
    return user


@pytest.fixture
def sources_token(sources_user: User) -> str:
    return create_access_token(user_id=sources_user.id, workspace_id=sources_user.workspace_id)


async def test_csv_source_full_crud(belt_client: AsyncClient, sources_token: str) -> None:
    created = await belt_client.post(
        "/api/v1/sources",
        json={
            "name": "Customer export",
            "connector_type": "CSV",
            "config": {"file_path": "customers.csv"},
        },
        headers=_auth(sources_token),
    )
    assert created.status_code == 201
    source_id = created.json()["id"]
    assert created.json()["has_credential"] is False

    updated = await belt_client.patch(
        f"/api/v1/sources/{source_id}",
        json={"name": "Customer export (renamed)"},
        headers=_auth(sources_token),
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == "Customer export (renamed)"

    deleted = await belt_client.delete(f"/api/v1/sources/{source_id}", headers=_auth(sources_token))
    assert deleted.status_code == 204


async def test_postgres_source_credential_is_never_echoed_back(
    belt_client: AsyncClient, sources_token: str
) -> None:
    secret_password = "S3cr3t-Db-Password-99"
    created = await belt_client.post(
        "/api/v1/sources",
        json={
            "name": "Prod replica",
            "connector_type": "POSTGRES",
            "config": {
                "host": "db.internal",
                "port": 5432,
                "database": "prod",
                "user": "reader",
                "table": "customers",
            },
            "credential": secret_password,
        },
        headers=_auth(sources_token),
    )
    assert created.status_code == 201
    body = created.json()

    assert body["has_credential"] is True
    assert secret_password not in created.text
    assert "encrypted_credential" not in body
    assert "credential" not in body

    fetched = await belt_client.get(f"/api/v1/sources/{body['id']}", headers=_auth(sources_token))
    assert secret_password not in fetched.text


async def test_source_write_requires_permission(belt_client: AsyncClient, token: str) -> None:
    response = await belt_client.post(
        "/api/v1/sources",
        json={"name": "No Access", "connector_type": "CSV", "config": {}},
        headers=_auth(token),
    )
    assert response.status_code == 403


async def test_source_workspace_isolation(
    session: AsyncSession,
    workspace: Workspace,
    other_workspace: Workspace,
    belt_client: AsyncClient,
    sources_token: str,
) -> None:
    foreign = await DataSourceService(session, other_workspace.id).create(
        name="Foreign source",
        connector_type=ConnectorType.CSV,
        config={"file_path": "foreign.csv"},
        credential=None,
        actor_id=None,
    )
    response = await belt_client.get(f"/api/v1/sources/{foreign.id}", headers=_auth(sources_token))
    assert response.status_code == 404


async def test_csv_test_connection_and_schema_discovery(
    tmp_path: Path, belt_client: AsyncClient, sources_token: str, sources_user: User, csv_upload
) -> None:
    csv_path = tmp_path / "sample.csv"
    csv_path.write_text("id,name\n1,Ada\n2,Grace\n", encoding="utf-8")

    created = await belt_client.post(
        "/api/v1/sources",
        json={
            "name": "Sample",
            "connector_type": "CSV",
            "config": {"file_path": csv_upload(sources_user.workspace_id, csv_path)},
        },
        headers=_auth(sources_token),
    )
    source_id = created.json()["id"]

    tested = await belt_client.post(
        f"/api/v1/sources/{source_id}/test-connection", headers=_auth(sources_token)
    )
    assert tested.status_code == 200
    assert tested.json()["ok"] is True

    schema = await belt_client.post(
        f"/api/v1/sources/{source_id}/discover-schema", headers=_auth(sources_token)
    )
    assert schema.status_code == 200
    names = {col["name"] for col in schema.json()["columns"]}
    assert names == {"id", "name"}


async def test_data_source_creation_is_audited_without_the_credential(
    session: AsyncSession, workspace: Workspace, belt_client: AsyncClient, sources_token: str
) -> None:
    secret = "another-secret-value-to-check"
    created = await belt_client.post(
        "/api/v1/sources",
        json={
            "name": "Audited source",
            "connector_type": "POSTGRES",
            "config": {"host": "db", "port": 5432, "database": "d", "user": "u", "table": "t"},
            "credential": secret,
        },
        headers=_auth(sources_token),
    )
    source_id = created.json()["id"]

    result = await session.execute(
        select(AuditLog).where(
            AuditLog.workspace_id == workspace.id,
            AuditLog.action == "data_source.created",
            AuditLog.entity_id == source_id,
        )
    )
    entry = result.scalars().one()
    assert secret not in repr(entry.after)


@pytest.mark.parametrize(
    ("url", "status"),
    [
        ("ttps://example.com/sales.csv", 422),  # BUG-003: the missing "h"
        ("example.com/sales.csv", 422),
        ("ftp://example.com/sales.csv", 422),
        ("https://", 422),
        ("https://example.com/sales.csv", 201),
        ("http://intranet.local/export.csv", 201),
    ],
)
async def test_a_source_url_must_be_http_or_https_with_a_host(
    belt_client: AsyncClient, sources_token: str, url: str, status: int
) -> None:
    response = await belt_client.post(
        "/api/v1/sources",
        json={"name": f"Remote CSV {url}", "connector_type": "HTTP", "config": {"url": url}},
        headers=_auth(sources_token),
    )
    assert response.status_code == status, response.text


async def test_a_source_without_what_it_needs_is_refused_in_plain_words(
    belt_client: AsyncClient, sources_token: str
) -> None:
    """QA ORN-33: "titanic_details" was saved with no file, then showed
    "missing required config key 'file_path'" to everyone."""
    r = await belt_client.post(
        "/api/v1/sources",
        json={"name": "titanic_details", "connector_type": "CSV", "config": {}},
        headers=_auth(sources_token),
    )
    assert r.status_code == 422
    assert r.json()["detail"] == "“titanic_details” needs a CSV file. Open it and add that."
    assert "config key" not in r.text

    ok = await belt_client.post(
        "/api/v1/sources",
        json={"name": "Orders", "connector_type": "CSV", "config": {"file_path": "orders.csv"}},
        headers=_auth(sources_token),
    )
    assert ok.status_code == 201
    # an edit can't remove what it needs either
    emptied = await belt_client.patch(
        f"/api/v1/sources/{ok.json()['id']}", json={"config": {}}, headers=_auth(sources_token)
    )
    assert emptied.status_code == 422
    assert "needs a CSV file" in emptied.json()["detail"]
