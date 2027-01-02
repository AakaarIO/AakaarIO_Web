"""JWT issuing and verification.

The token carries the workspace the caller is acting in. Everything downstream
— repository scoping included — derives tenancy from this claim, so it is
validated strictly: a token missing `sub` or `workspace_id` is rejected rather
than defaulted.
"""

from __future__ import annotations

import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt

from shared.auth_rbac.keys import token_key
from shared.config.settings import get_settings

ACCESS_TOKEN_TYPE = "access"
REFRESH_TOKEN_TYPE = "refresh"

# Back-compat alias for the original single-token API.
TOKEN_TYPE = ACCESS_TOKEN_TYPE


class TokenError(Exception):
    """Raised when a token is absent, malformed, expired, or mis-claimed."""


@dataclass(frozen=True, slots=True)
class TokenClaims:
    """The validated subset of a token we actually act on."""

    user_id: uuid.UUID
    workspace_id: uuid.UUID
    expires_at: datetime
    # Must equal User.token_version, or the token has been revoked (password
    # change, "sign out everywhere", refresh-token reuse).
    token_version: int = 0
    # Unique per token; refresh tokens are single-use by jti (rotation).
    jti: str = ""


def _create_token(
    *,
    user_id: uuid.UUID,
    workspace_id: uuid.UUID,
    token_type: str,
    ttl: timedelta,
    token_version: int = 0,
) -> str:
    settings = get_settings()
    issued_at = datetime.now(UTC)
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "workspace_id": str(workspace_id),
        "type": token_type,
        "iat": issued_at,
        "exp": issued_at + ttl,
        "tv": int(token_version),
        "jti": secrets.token_urlsafe(16),
    }
    return jwt.encode(
        payload,
        token_key(settings.jwt_secret.get_secret_value(), settings.jwt_algorithm),
        algorithm=settings.jwt_algorithm,
    )


def create_access_token(
    *,
    user_id: uuid.UUID,
    workspace_id: uuid.UUID,
    expires_in: timedelta | None = None,
    token_version: int = 0,
) -> str:
    settings = get_settings()
    return _create_token(
        user_id=user_id,
        workspace_id=workspace_id,
        token_type=ACCESS_TOKEN_TYPE,
        ttl=expires_in or timedelta(seconds=settings.access_token_ttl_seconds),
        token_version=token_version,
    )


def create_refresh_token(
    *,
    user_id: uuid.UUID,
    workspace_id: uuid.UUID,
    expires_in: timedelta | None = None,
    token_version: int = 0,
) -> str:
    """Longer-lived token whose only power is minting new access tokens.

    It is deliberately NOT accepted by `decode_access_token`, so a stolen
    refresh token cannot be replayed against the API directly.
    """
    settings = get_settings()
    return _create_token(
        user_id=user_id,
        workspace_id=workspace_id,
        token_type=REFRESH_TOKEN_TYPE,
        ttl=expires_in or timedelta(seconds=settings.refresh_token_ttl_seconds),
        token_version=token_version,
    )


def create_ticket(
    *,
    user_id: uuid.UUID,
    workspace_id: uuid.UUID,
    purpose: str,
    ttl: timedelta,
    token_version: int,
) -> str:
    """Short-lived proof that someone just confirmed who they are, for one
    purpose. Its own type, so it is never accepted as an access token."""
    return _create_token(
        user_id=user_id,
        workspace_id=workspace_id,
        token_type=f"ticket:{purpose}",
        ttl=ttl,
        token_version=token_version,
    )


def decode_ticket(token: str, *, purpose: str) -> TokenClaims:
    return _decode(token, expected_type=f"ticket:{purpose}")


def _decode(token: str, *, expected_type: str) -> TokenClaims:
    settings = get_settings()
    try:
        payload = jwt.decode(
            token,
            token_key(settings.jwt_secret.get_secret_value(), settings.jwt_algorithm),
            algorithms=[settings.jwt_algorithm],
            options={"require": ["exp", "sub"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise TokenError("token has expired") from exc
    except jwt.InvalidTokenError as exc:
        # Deliberately opaque: never echo back why a token failed.
        raise TokenError("token is invalid") from exc

    if payload.get("type") != expected_type:
        raise TokenError("token is invalid")

    try:
        user_id = uuid.UUID(str(payload["sub"]))
        workspace_id = uuid.UUID(str(payload["workspace_id"]))
    except (KeyError, ValueError) as exc:
        raise TokenError("token is invalid") from exc

    try:
        token_version = int(payload.get("tv", 0))
    except (TypeError, ValueError) as exc:
        raise TokenError("token is invalid") from exc

    return TokenClaims(
        user_id=user_id,
        workspace_id=workspace_id,
        expires_at=datetime.fromtimestamp(float(payload["exp"]), tz=UTC),
        token_version=token_version,
        jti=str(payload.get("jti", "")),
    )


def decode_access_token(token: str) -> TokenClaims:
    return _decode(token, expected_type=ACCESS_TOKEN_TYPE)


def decode_refresh_token(token: str) -> TokenClaims:
    return _decode(token, expected_type=REFRESH_TOKEN_TYPE)


__all__ = [
    "ACCESS_TOKEN_TYPE",
    "REFRESH_TOKEN_TYPE",
    "TOKEN_TYPE",
    "TokenClaims",
    "TokenError",
    "create_access_token",
    "create_refresh_token",
    "create_ticket",
    "decode_access_token",
    "decode_refresh_token",
    "decode_ticket",
]
