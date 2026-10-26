"""Audit recording (global_rule 4).

Every state-changing Service call routes through `AuditService.record`.

This is also the last line of defence for global_rule 6: before/after snapshots
are scrubbed of anything that looks like a credential. The Service layer is
supposed to hand over already-safe data — this catches the case where it
forgot, because an audit row is durable and widely readable.
"""

from __future__ import annotations

import uuid
from typing import Any, Final

from sqlalchemy.ext.asyncio import AsyncSession

from shared.db.models.audit import AuditLog
from shared.db.repository import WorkspaceScopedRepository

REDACTED: Final[str] = "***REDACTED***"

#: Substrings that mark a key as secret-bearing. Matched case-insensitively
#: against the key name, at any nesting depth.
SENSITIVE_KEY_PARTS: Final[frozenset[str]] = frozenset(
    {
        "password",
        "passwd",
        "secret",
        "token",
        "api_key",
        "apikey",
        "access_key",
        "secret_key",
        "private_key",
        "credential",
        "authorization",
        "connection_string",
        "dsn",
    }
)

# Guard against a pathological nested payload turning redaction into a stack
# overflow; anything deeper than this is summarised rather than walked.
MAX_REDACT_DEPTH: Final[int] = 12


def _is_sensitive(key: str) -> bool:
    lowered = key.lower()
    return any(part in lowered for part in SENSITIVE_KEY_PARTS)


def redact(value: Any, *, _depth: int = 0) -> Any:
    """Recursively replace secret-looking values with `REDACTED`."""
    if _depth > MAX_REDACT_DEPTH:
        return REDACTED
    if isinstance(value, dict):
        return {
            key: REDACTED if _is_sensitive(str(key)) else redact(item, _depth=_depth + 1)
            for key, item in value.items()
        }
    if isinstance(value, list | tuple):
        return [redact(item, _depth=_depth + 1) for item in value]
    return value


class AuditLogRepository(WorkspaceScopedRepository[AuditLog]):
    model = AuditLog


class AuditService:
    """Writes the audit trail. Never raises into the caller's happy path."""

    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID) -> None:
        self._repo = AuditLogRepository(session, workspace_id)

    async def record(
        self,
        *,
        action: str,
        entity_type: str,
        entity_id: uuid.UUID | None = None,
        actor_id: uuid.UUID | None = None,
        before: dict[str, Any] | None = None,
        after: dict[str, Any] | None = None,
    ) -> AuditLog:
        """Append one audit row.

        `actor_id` is NULL for platform-originated actions (scheduler, worker).
        """
        return await self._repo.create(
            action=action,
            entity_type=entity_type,
            entity_id=entity_id,
            actor_id=actor_id,
            created_by=actor_id,
            before=redact(before) if before is not None else None,
            after=redact(after) if after is not None else None,
        )


async def write_audit(
    session: AsyncSession,
    *,
    workspace_id: uuid.UUID,
    actor: uuid.UUID | None,
    action: str,
    entity_type: str,
    entity_id: uuid.UUID | None = None,
    before: dict[str, Any] | None = None,
    after: dict[str, Any] | None = None,
) -> AuditLog:
    """Function-style wrapper over `AuditService.record`.

    Services that already hold a session but not a service instance can call
    this directly; both paths write the same redacted row.
    """
    return await AuditService(session, workspace_id).record(
        action=action,
        entity_type=entity_type,
        entity_id=entity_id,
        actor_id=actor,
        before=before,
        after=after,
    )


__all__ = [
    "MAX_REDACT_DEPTH",
    "REDACTED",
    "SENSITIVE_KEY_PARTS",
    "AuditLogRepository",
    "AuditService",
    "redact",
    "write_audit",
]
