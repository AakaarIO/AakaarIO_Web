"""ApiKey repository.

`find_by_hash` is deliberately **not** workspace-scoped: authenticating a
request is the one moment the workspace isn't known yet — it's what the
key itself determines. Every other operation (list/revoke) goes through
the ordinary `WorkspaceScopedRepository` surface once a caller is already
authenticated into a workspace.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from shared.db.models.api_key import ApiKey
from shared.db.repository import WorkspaceScopedRepository


class ApiKeyRepository(WorkspaceScopedRepository[ApiKey]):
    model = ApiKey


async def find_by_hash(session: AsyncSession, hashed_key: str) -> ApiKey | None:
    result = await session.execute(select(ApiKey).where(ApiKey.hashed_key == hashed_key))
    return result.scalars().first()


__all__ = ["ApiKeyRepository", "find_by_hash"]
