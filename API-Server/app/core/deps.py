# app/core/deps.py
# Shared authentication dependencies.
#
# IMPORTANT: verify_token() returns None on an invalid/expired token — it does
# NOT raise. Wrapping it in try/except therefore catches nothing and lets a
# forged token through. Every caller must check the return value, which is what
# these dependencies exist to enforce.

from typing import Annotated, Any

from fastapi import Depends, HTTPException, Request, status

from app.core.jwt_utilities import verify_token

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


def require_user(request: Request) -> dict[str, Any]:
    """
    Resolve the authenticated principal from the Bearer token, or 401.

    Returns the decoded JWT payload, which carries 'uid' and 'email'.
    """
    payload = verify_token(bearer_token(request))
    if not payload:                      # None on expired/invalid/tampered
        raise UNAUTHORIZED
    if not payload.get("uid"):
        raise UNAUTHORIZED
    return payload


CurrentUser = Annotated[dict, Depends(require_user)]


def require_self(payload: dict, uid: str) -> None:
    """
    Authorization check for routes keyed by a path uid: the caller may only act
    on their own account. Returns 404 rather than 403 so the endpoint cannot be
    used to probe which uids exist.
    """
    if str(payload.get("uid")) != str(uid):
        raise HTTPException(status_code=404, detail="User not found")
