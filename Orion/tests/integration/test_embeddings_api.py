"""The embeddings API's DB-backed path: `POST /embeddings/documents` writes
real `document_chunks` rows via pgvector, `POST /embeddings/search` reads
them back via `Vector.cosine_distance` (Postgres's `<=>` operator). The
ranking itself is proven infra-free in
`tests/unit/test_embeddings_search.py`; this proves the storage/retrieval
wiring around it, needing Postgres + the `vector` extension — unverified
here, same status as every other integration test in this project.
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
async def embeddings_user(session: AsyncSession, workspace: Workspace, user: User) -> User:
    codes = await sync_catalog(session)
    permission_repo = PermissionRepository(session)
    roles = RoleRepository(session, workspace.id)
    role = await roles.create(name="embeddings-access", description="embeddings read+write")
    for code in codes:
        resource, _, action = code.partition(":")
        if resource != "embeddings":
            continue
        permission = await permission_repo.get_by_code(resource=resource, action=action)
        assert permission is not None
        await roles.grant_permission(role_id=role.id, permission_id=permission.id)
    await roles.assign_to_user(user_id=user.id, role_id=role.id)
    return user


@pytest.fixture
def embeddings_token(embeddings_user: User) -> str:
    return create_access_token(
        user_id=embeddings_user.id, workspace_id=embeddings_user.workspace_id
    )


async def test_embed_and_search_returns_the_most_similar_document(
    belt_client: AsyncClient, embeddings_token: str
) -> None:
    docs = {
        "cat": "The cat sat on the mat and purred softly",
        "finance": "The stock market rallied after strong earnings reports",
        "space": "NASA launched a new rocket toward the moon",
    }
    for source_id, text in docs.items():
        response = await belt_client.post(
            "/api/v1/embeddings/documents",
            json={"source_type": "note", "source_id": source_id, "text": text},
            headers=_auth(embeddings_token),
        )
        assert response.status_code == 201

    searched = await belt_client.post(
        "/api/v1/embeddings/search",
        json={"query": "A kitten played with a ball of yarn", "k": 1},
        headers=_auth(embeddings_token),
    )
    assert searched.status_code == 200
    results = searched.json()
    assert len(results) == 1
    assert results[0]["source_id"] == "cat"


async def test_re_embedding_a_source_replaces_its_old_chunks(
    belt_client: AsyncClient, embeddings_token: str
) -> None:
    await belt_client.post(
        "/api/v1/embeddings/documents",
        json={"source_type": "note", "source_id": "doc-1", "text": "original content about cats"},
        headers=_auth(embeddings_token),
    )
    second = await belt_client.post(
        "/api/v1/embeddings/documents",
        json={
            "source_type": "note",
            "source_id": "doc-1",
            "text": "replaced content about finance",
        },
        headers=_auth(embeddings_token),
    )
    assert second.status_code == 201
    chunks = second.json()
    assert len(chunks) == 1
    assert "finance" in chunks[0]["chunk_text"]


async def test_embeddings_write_requires_permission(belt_client: AsyncClient, token: str) -> None:
    response = await belt_client.post(
        "/api/v1/embeddings/documents",
        json={"source_type": "note", "source_id": "x", "text": "hello"},
        headers=_auth(token),
    )
    assert response.status_code == 403
