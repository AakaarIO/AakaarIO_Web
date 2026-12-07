"""Embed a document, semantic-search over what's been embedded."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from apps.databelt_api.schemas.embedding import ChunkRead, EmbedDocumentRequest, SearchRequest
from apps.databelt_api.services.embedding import EmbeddingService
from shared.auth_rbac.dependencies import require_permission
from shared.auth_rbac.service import Principal
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/embeddings", tags=["embeddings"])


@router.post("/documents", response_model=list[ChunkRead], status_code=status.HTTP_201_CREATED)
async def embed_document(
    payload: EmbedDocumentRequest,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("embeddings", "write"))],
) -> list[ChunkRead]:
    chunks = await EmbeddingService(session, principal.workspace_id).embed_document(
        source_type=payload.source_type,
        source_id=payload.source_id,
        text=payload.text,
        metadata=payload.metadata,
        actor_id=principal.user_id,
    )
    return [ChunkRead.model_validate(c) for c in chunks]


@router.post("/search", response_model=list[ChunkRead])
async def search(
    payload: SearchRequest,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[Principal, Depends(require_permission("embeddings", "read"))],
) -> list[ChunkRead]:
    results = await EmbeddingService(session, principal.workspace_id).search(
        payload.query, k=payload.k
    )
    return [ChunkRead.model_validate(c) for c in results]


__all__ = ["router"]
