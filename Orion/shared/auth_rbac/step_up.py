"""Proving it's really you, again, before something sensitive.

People who sign in through AakaarIO enter a 2FA code there. AakaarIO answers
with a one-minute, single-use token made for this and nothing else (its own
audience: it can't sign anyone in, and a sign-in token can't be used here).
Accounts made by an operator have no AakaarIO account, so they re-enter their
password.

Either way the result is a ticket for 15 minutes, tied to the person, the
workspace and their current sessions.
"""

from __future__ import annotations

import uuid
from datetime import timedelta

import jwt
from sqlalchemy.ext.asyncio import AsyncSession

from shared.auth_rbac.aakaario_sso import ISSUER, SSO_ONLY_PASSWORD
from shared.auth_rbac.keys import token_key
from shared.auth_rbac.password import verify_password
from shared.auth_rbac.rate_limit import shared_limiter
from shared.auth_rbac.service import Principal
from shared.auth_rbac.tokens import TokenError, create_ticket, decode_ticket
from shared.config.settings import get_settings
from shared.db.models.user import User

AUDIENCE = "orion-step-up"
TTL = timedelta(minutes=15)


class StepUpError(Exception):
    """The proof wasn't accepted (message is user-safe)."""


def method_for(user: User) -> str:
    return "aakaario" if user.external_ref else "password"


async def _check_token(user: User, token: str) -> None:
    key = (get_settings().aakaario_sso_public_key or "").replace("\\n", "\n").strip()
    if not key:
        raise StepUpError("AakaarIO isn't connected to this server")
    try:
        claims = jwt.decode(
            token,
            token_key(key, "EdDSA"),
            algorithms=["EdDSA"],
            audience=AUDIENCE,
            issuer=ISSUER,
            options={"require": ["exp", "iat", "sub", "jti"]},
            leeway=5,
        )
    except jwt.PyJWTError as exc:
        raise StepUpError("That confirmation expired. Please try again") from exc
    if user.external_ref != f"aakaario:user:{claims['sub']}":
        raise StepUpError("You confirmed with a different AakaarIO account than this one")
    if not await shared_limiter().once(f"step-up:{claims['jti']}", ttl_seconds=90):
        raise StepUpError("That confirmation was already used. Please try again")


async def confirm(
    db: AsyncSession, p: Principal, *, purpose: str, token: str | None, password: str | None
) -> str:
    """Check the proof and return a ticket for `purpose`."""
    user = await db.get(User, p.user_id)
    assert user is not None  # the principal was just loaded from it
    if method_for(user) == "aakaario":
        if not token:
            raise StepUpError("Confirm with your 2FA code in AakaarIO")
        await _check_token(user, token)
    else:
        if not await shared_limiter().hit(f"step-up-password:{user.id}", limit=5):
            raise StepUpError("Too many tries. Wait a minute and try again")
        if user.hashed_password == SSO_ONLY_PASSWORD or not verify_password(
            password or "", user.hashed_password
        ):
            raise StepUpError("That password isn't right")
    return create_ticket(
        user_id=user.id,
        workspace_id=user.workspace_id,
        purpose=purpose,
        ttl=TTL,
        token_version=user.token_version,
    )


async def holds(db: AsyncSession, p: Principal, purpose: str, ticket: str | None) -> bool:
    if not ticket:
        return False
    try:
        claims = decode_ticket(ticket, purpose=purpose)
    except TokenError:
        return False
    user = await db.get(User, p.user_id)
    return (
        user is not None
        and claims.user_id == p.user_id
        and claims.workspace_id == uuid.UUID(str(p.workspace_id))
        and claims.token_version == user.token_version
    )


__all__ = ["AUDIENCE", "TTL", "StepUpError", "confirm", "holds", "method_for"]
