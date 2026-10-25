"""Password hashing.

bcrypt via passlib, per the pinned stack. Nothing here ever logs or returns the
plaintext (global_rule 6).
"""

from __future__ import annotations

from passlib.context import CryptContext

# bcrypt silently truncates at 72 bytes; rejecting longer input is safer than
# letting two different passwords authenticate the same account.
BCRYPT_MAX_BYTES = 72

_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


class PasswordTooLongError(ValueError):
    """Raised when a password exceeds bcrypt's 72-byte input limit."""


def hash_password(plaintext: str) -> str:
    _reject_overlong(plaintext)
    return str(_context.hash(plaintext))


def verify_password(plaintext: str, hashed: str) -> bool:
    """Constant-time-ish verification; never raises on a malformed hash."""
    if len(plaintext.encode("utf-8")) > BCRYPT_MAX_BYTES:
        return False
    try:
        return bool(_context.verify(plaintext, hashed))
    except ValueError:
        # Unknown/corrupt hash format is an auth failure, not a 500.
        return False


def _reject_overlong(plaintext: str) -> None:
    if len(plaintext.encode("utf-8")) > BCRYPT_MAX_BYTES:
        raise PasswordTooLongError(f"password exceeds bcrypt's {BCRYPT_MAX_BYTES}-byte limit")


__all__ = ["BCRYPT_MAX_BYTES", "PasswordTooLongError", "hash_password", "verify_password"]
