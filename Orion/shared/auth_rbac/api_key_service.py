"""`ApiKeyService` — generates, verifies, and revokes API keys.

global_rule 6: only a SHA-256 hash is ever persisted; `create()` returns
the plaintext key exactly once, in its return value, and nowhere else —
not logged, not re-derivable from a read endpoint afterward.
"""

from __future__ import annotations

import hashlib
import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from shared.audit.service import AuditService
from shared.auth_rbac.api_key_repository import ApiKeyRepository, find_by_hash
from shared.db.models.api_key import ApiKey, ApiKeyScope

_PREFIX_LENGTH = 8


def _hash_key(plaintext: str) -> str:
    return hashlib.sha256(plaintext.encode("utf-8")).hexdigest()


@dataclass(frozen=True, slots=True)
class CreatedApiKey:
    row: ApiKey
    plaintext_key: str


class ApiKeyService:
    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID) -> None:
        self._session = session
        self._workspace_id = workspace_id
        self._repo = ApiKeyRepository(session, workspace_id)
        self._audit = AuditService(session, workspace_id)

    async def create(
        self,
        *,
        name: str,
        scope: ApiKeyScope,
        rate_limit_per_minute: int = 60,
        actor_id: uuid.UUID | None,
    ) -> CreatedApiKey:
        secret = secrets.token_urlsafe(32)
        plaintext = f"orion_{secret}"
        row = await self._repo.create(
            name=name,
            key_prefix=plaintext[: _PREFIX_LENGTH + 6],
            hashed_key=_hash_key(plaintext),
            scope=scope,
            rate_limit_per_minute=rate_limit_per_minute,
            created_by=actor_id,
        )
        await self._audit.record(
            action="api_key.created",
            entity_type="api_key",
            entity_id=row.id,
            actor_id=actor_id,
            after={"name": name, "scope": scope.value},
        )
        return CreatedApiKey(row=row, plaintext_key=plaintext)

    async def revoke(self, key_id: uuid.UUID, *, actor_id: uuid.UUID | None) -> bool:
        updated = await self._repo.update(key_id, is_active=False)
        if updated is None:
            return False
        await self._audit.record(
            action="api_key.revoked", entity_type="api_key", entity_id=key_id, actor_id=actor_id
        )
        return True

    async def list(self) -> list[ApiKey]:
        return list(await self._repo.list(limit=500))


async def authenticate(session: AsyncSession, plaintext_key: str) -> ApiKey | None:
    """Verify a presented key and touch `last_used_at`. Returns `None` for
    an unknown, revoked key — the dependency layer turns that into 401,
    never leaking which of "unknown" vs "revoked" applies."""
    row = await find_by_hash(session, _hash_key(plaintext_key))
    if row is None or not row.is_active:
        return None
    row.last_used_at = datetime.now(UTC)
    await session.flush()
    return row


__all__ = ["ApiKeyService", "CreatedApiKey", "authenticate"]
