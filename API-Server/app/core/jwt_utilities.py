from datetime import datetime, timedelta, timezone

from jwt import ExpiredSignatureError, InvalidTokenError, decode, encode

from app.core.config import (
    ACCESS_TOKEN_TTL_MINUTES, JWT_HASH_ALGORITHM, JWT_ISSUER, SECRET_KEY,
)

ACCESS = "access"


def generate_token(
    data: dict,
    expires_delta: timedelta | None = None,
    *,
    token_version: int = 0,
    token_type: str = ACCESS,
) -> str:
    """
    Mint a signed token. `token_version` is checked against User.token_version
    on every request, so changing a password revokes every older token.
    """
    now = datetime.now(timezone.utc)
    to_encode = {
        **data,
        "iss": JWT_ISSUER,
        "iat": now,
        "exp": now + (expires_delta or timedelta(minutes=ACCESS_TOKEN_TTL_MINUTES)),
        "typ": token_type,
        "tv": int(token_version),
    }
    return encode(to_encode, SECRET_KEY, algorithm=JWT_HASH_ALGORITHM)


def verify_token(token: str, *, token_type: str = ACCESS) -> dict | None:
    """Decoded payload, or None on any invalid/expired/mis-typed token. Never raises."""
    try:
        payload = decode(
            token,
            SECRET_KEY,
            algorithms=[JWT_HASH_ALGORITHM],
            issuer=JWT_ISSUER,
            options={"require": ["exp", "iat", "iss"]},
        )
    except (ExpiredSignatureError, InvalidTokenError):
        return None
    if payload.get("typ", ACCESS) != token_type:
        return None
    return payload
