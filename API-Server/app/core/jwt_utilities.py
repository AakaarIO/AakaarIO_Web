from jwt import encode, decode, ExpiredSignatureError, InvalidTokenError

from app.core.config import SECRET_KEY, JWT_HASH_ALGORITHM

from datetime import datetime, timedelta, timezone



def generate_token(data: dict, expires_delta: timedelta = timedelta(days=30)) -> str:
    to_encode = data.copy()
    # PyJWT reads a naive datetime as UTC, so local time would shift every
    # expiry by the server's UTC offset.
    expire = datetime.now(timezone.utc) + expires_delta

    to_encode.update({"exp": expire})

    token = encode(to_encode, SECRET_KEY, algorithm=JWT_HASH_ALGORITHM)
    return token


def session_token(user) -> str:
    """A sign-in token that dies when the account's token_version is raised."""
    return generate_token({"uid": str(user.uid), "email": user.email, "tv": user.token_version})


def _current_version(uid: str) -> int | None:
    from uuid import UUID  # noqa: PLC0415

    from sqlmodel import Session, select  # noqa: PLC0415 — the models import this module's callers

    from app.models import engine  # noqa: PLC0415
    from app.models.user import User  # noqa: PLC0415

    try:
        with Session(engine) as s:
            return s.exec(select(User.token_version).where(User.uid == UUID(uid))).first()
    except Exception:  # noqa: BLE001 — a malformed uid is simply not a user
        return None


def verify_token(token: str) -> dict | None:
    try:
        payload = decode(token, SECRET_KEY, algorithms=[JWT_HASH_ALGORITHM])
    except (ExpiredSignatureError, InvalidTokenError):
        return None
    # Session tokens carry the account's token_version; one from before the
    # last "sign out everywhere" (or for a deleted account) is no longer valid.
    # Tokens without it predate versioning and simply run out.
    if "tv" in payload:
        current = _current_version(str(payload.get("uid", "")))
        if current is None or current != payload["tv"]:
            return None
    return payload


def revoke_sessions(session, user) -> None:
    """Sign the account out everywhere; the caller commits."""
    user.token_version = (user.token_version or 0) + 1
    session.add(user)
