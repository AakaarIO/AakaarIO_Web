# app/core/jwt_utilities.py
# Sign-in tokens (HS256 with SECRET_KEY).
#
# Security review F8: a token carries the account's token version ("tv").
# Changing or resetting the password, or "sign out everywhere", bumps the
# version, which revokes every token issued before. Tokens from before this
# change carry no version and count as version 0.

from datetime import datetime, timedelta, timezone
from uuid import UUID

from jwt import encode, decode, ExpiredSignatureError, InvalidTokenError

from app.core.config import SECRET_KEY, JWT_HASH_ALGORITHM

SESSION_TTL = timedelta(days=7)
REMEMBER_ME_TTL = timedelta(days=30)

_schema_checked = False


def token_version(uid: str) -> int | None:
    """The account's current token version, or None when there is no such account."""
    global _schema_checked
    from sqlmodel import Session, select

    from app.models import engine, migrate_user_columns
    from app.models.user import User

    try:
        key = UUID(str(uid))
    except (TypeError, ValueError):
        return None
    if not _schema_checked:   # an older database: add the column before the first read
        migrate_user_columns(engine)
        _schema_checked = True
    with Session(engine) as session:
        return session.exec(select(User.token_version).where(User.uid == key)).first()


def generate_token(data: dict, expires_delta: timedelta = SESSION_TTL) -> str:
    to_encode = data.copy()
    now = datetime.now(timezone.utc)
    to_encode.update({"iat": now, "exp": now + expires_delta})
    if "tv" not in to_encode and to_encode.get("uid"):
        version = token_version(to_encode["uid"])
        if version is not None:
            to_encode["tv"] = version
    return encode(to_encode, SECRET_KEY, algorithm=JWT_HASH_ALGORITHM)


def verify_token(token: str) -> dict | None:
    try:
        payload = decode(token, SECRET_KEY, algorithms=[JWT_HASH_ALGORITHM])
    except (ExpiredSignatureError, InvalidTokenError):
        return None
    if payload.get("uid"):
        try:
            current = token_version(payload["uid"])
        except Exception:  # noqa: BLE001 — can't check revocation: refuse rather than guess
            return None
        if current is None:
            return None    # the account no longer exists (deleted): its tokens die with it
        if int(payload.get("tv", 0)) != current:
            return None    # revoked: issued before a password change or "sign out everywhere"
    return payload


def revoke_all_tokens(session, user) -> None:
    """Invalidate every token issued so far for `user` (the caller commits)."""
    user.token_version = (user.token_version or 0) + 1
    session.add(user)


# ── Second step of a 2FA sign-in (Google) ─────────────────────────────
# Google proves the email, but an account with confirmed 2FA still needs a
# code (F8). The callback hands out this short ticket instead of a session.
# It is signed with a key derived from SECRET_KEY, so verify_token() — and so
# every authenticated route — rejects it: it can only be swapped for a session
# at POST /auth/google/2fa together with a valid TOTP code.
TWOFA_TICKET_TTL = timedelta(minutes=5)
_TICKET_PURPOSE = "google_2fa"


def _ticket_key() -> str:
    return f"{SECRET_KEY}:2fa-ticket"


def generate_2fa_ticket(uid: str) -> str:
    now = datetime.now(timezone.utc)
    payload = {"uid": str(uid), "purpose": _TICKET_PURPOSE, "iat": now, "exp": now + TWOFA_TICKET_TTL}
    version = token_version(uid)
    if version is not None:
        payload["tv"] = version
    return encode(payload, _ticket_key(), algorithm=JWT_HASH_ALGORITHM)


def verify_2fa_ticket(ticket: str) -> str | None:
    """The uid the ticket was issued for, or None (bad, expired or revoked)."""
    try:
        payload = decode(ticket, _ticket_key(), algorithms=[JWT_HASH_ALGORITHM])
    except (ExpiredSignatureError, InvalidTokenError):
        return None
    if payload.get("purpose") != _TICKET_PURPOSE or not payload.get("uid"):
        return None
    try:
        current = token_version(payload["uid"])
    except Exception:  # noqa: BLE001
        return None
    if current is None or int(payload.get("tv", 0)) != current:
        return None
    return str(payload["uid"])
