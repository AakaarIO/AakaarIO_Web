# app/core/deps.py
# Shared authentication dependencies.
#
# IMPORTANT: verify_token() returns None on an invalid/expired token — it does
# NOT raise. Wrapping it in try/except therefore catches nothing and lets a
# forged token through. Every caller must check the return value, which is what
# these dependencies exist to enforce.
#
# These are plain `def` dependencies on purpose: FastAPI runs them in the
# threadpool, so the (sync) user lookup never blocks the event loop.

from typing import Annotated, Any

from fastapi import Depends, HTTPException, Request, status
from sqlmodel import Session

from app.core.jwt_utilities import verify_token
from app.models import engine, get_user_by_id

UNAUTHORIZED = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Unauthorized",
    headers={"WWW-Authenticate": "Bearer"},
)


def bearer_token(request: Request) -> str:
    """Extract the Bearer token, or 401."""
    header = request.headers.get("Authorization") or ""
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise UNAUTHORIZED
    return token.strip()


def resolve_principal(token: str) -> dict[str, Any] | None:
    """
    Verify a token AND that it is still current for its user: the account must
    exist and the token's version must match (password changes revoke).
    Returns the payload enriched with the live plan/admin flags, or None.
    """
    payload = verify_token(token)
    if not payload or not payload.get("uid"):
        return None
    with Session(engine) as session:
        user = get_user_by_id(payload["uid"], session)
        if user is None or int(payload.get("tv", 0)) != int(user.token_version or 0):
            return None
        from app.services.billing import has_crm

        return {
            **payload,
            "email": user.email,
            "fullname": user.fullname,
            "plan": user.plan,
            "plan_expires_at": user.plan_expires_at,
            "crm": has_crm(user.plan, user.plan_expires_at),
            "is_admin": bool(user.is_admin),
        }


def require_user(request: Request) -> dict[str, Any]:
    """
    Resolve the authenticated principal from the Bearer token, or 401.

    Returns the decoded JWT payload, which carries 'uid' and 'email', plus the
    live 'plan' and 'is_admin' flags read from the database.
    """
    principal = resolve_principal(bearer_token(request))
    if principal is None:
        raise UNAUTHORIZED
    return principal


CurrentUser = Annotated[dict, Depends(require_user)]


def require_premium(current: CurrentUser) -> dict[str, Any]:
    """The ORION CRM needs an active ORION plan (trial, Basic or Pro)."""
    if not current.get("crm") and not current.get("is_admin"):
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail="The CRM needs an ORION plan — start a free 14-day trial or subscribe",
        )
    return current


PremiumUser = Annotated[dict, Depends(require_premium)]


def require_admin(current: CurrentUser) -> dict[str, Any]:
    if not current.get("is_admin"):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
    return current


AdminUser = Annotated[dict, Depends(require_admin)]


def require_self(payload: dict, uid: str) -> None:
    """
    Authorization check for routes keyed by a path uid: the caller may only act
    on their own account. Returns 404 rather than 403 so the endpoint cannot be
    used to probe which uids exist.
    """
    if str(payload.get("uid")) != str(uid):
        raise HTTPException(status_code=404, detail="User not found")
