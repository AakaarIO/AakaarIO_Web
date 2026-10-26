"""`ApiKey` — a workspace-scoped credential for machine-to-machine access,
distinct from the user JWT flow `shared.auth_rbac.tokens` handles. Only a
SHA-256 hash of the key is ever persisted (global_rule 6's "credentials
never logged/echoed, redacted-by-default reads" applies to this credential
exactly as it does to a `DataSource`'s); the full key is returned to the
caller exactly once, at creation, in `ApiKeyService.create`'s response.
"""

from __future__ import annotations

import enum
from datetime import datetime

from sqlalchemy import Boolean, DateTime, Enum, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class ApiKeyScope(str, enum.Enum):
    READ = "READ"
    WRITE = "WRITE"
    DELETE = "DELETE"
    ADMIN = "ADMIN"


#: Ordering, lowest to highest — a key's own scope must be at or above the
#: level a route requires. ADMIN implies every lower scope; READ implies
#: only itself.
SCOPE_ORDER: tuple[ApiKeyScope, ...] = (
    ApiKeyScope.READ,
    ApiKeyScope.WRITE,
    ApiKeyScope.DELETE,
    ApiKeyScope.ADMIN,
)


def scope_satisfies(have: ApiKeyScope, need: ApiKeyScope) -> bool:
    return SCOPE_ORDER.index(have) >= SCOPE_ORDER.index(need)


class ApiKey(WorkspaceEntity):
    __tablename__ = "api_keys"

    name: Mapped[str] = mapped_column(String(200), nullable=False)
    # First 8 characters of the actual key, for display/audit purposes
    # only ("orion_ab12cd34...") — never enough to reconstruct the key or
    # narrow a brute-force search meaningfully.
    key_prefix: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    hashed_key: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    scope: Mapped[ApiKeyScope] = mapped_column(
        Enum(ApiKeyScope, name="api_key_scope", native_enum=True, validate_strings=True),
        nullable=False,
    )
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")
    rate_limit_per_minute: Mapped[int] = mapped_column(Integer, nullable=False, server_default="60")
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<ApiKey {self.name} ({self.scope.value})>"


__all__ = ["SCOPE_ORDER", "ApiKey", "ApiKeyScope", "scope_satisfies"]
