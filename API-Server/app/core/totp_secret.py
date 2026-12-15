# app/core/totp_secret.py
#
# Two-step verification secrets are encrypted at rest: a copy of the database
# alone must not be enough to generate anyone's codes.
#
# Fernet (AES-128-CBC + HMAC-SHA256), key stretched with HKDF from
# TWOFA_SECRETS_KEY, falling back to the app's SECRET_KEY. Stored values carry
# an "enc1:" prefix; a value without it is a secret saved before encryption
# (migration 0009 seals those) and is still read as it is.

from __future__ import annotations

import base64
import os
from functools import lru_cache

from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

PREFIX = "enc1:"


class TotpSecretError(Exception):
    pass


@lru_cache(maxsize=4)
def _fernet(secret: str) -> Fernet:
    key = HKDF(algorithm=hashes.SHA256(), length=32, salt=b"aakaar-2fa-secret-v1", info=b"totp").derive(secret.encode("utf-8"))
    return Fernet(base64.urlsafe_b64encode(key))


def _key() -> str:
    secret = (os.getenv("TWOFA_SECRETS_KEY") or os.getenv("SECRET_KEY") or "").strip()
    if not secret or secret == "None":
        # The app's own key: the one set for the server, or, when nothing is
        # set (a local run, CI), the random key it made for this process.
        from app.core.config import SECRET_KEY

        secret = SECRET_KEY
    if not secret or secret == "None":
        raise TotpSecretError("No encryption key: set TWOFA_SECRETS_KEY (or SECRET_KEY).")
    return secret


def seal(plain: str) -> str:
    """The value to store for a new base32 secret."""
    return PREFIX + _fernet(_key()).encrypt(plain.encode("ascii")).decode("ascii")


def reveal(stored: str | None) -> str | None:
    """The base32 secret behind a stored value (None stays None)."""
    if not stored or not stored.startswith(PREFIX):
        return stored
    try:
        return _fernet(_key()).decrypt(stored[len(PREFIX):].encode("ascii")).decode("ascii")
    except InvalidToken as exc:
        raise TotpSecretError("A 2FA secret can't be decrypted: was TWOFA_SECRETS_KEY or SECRET_KEY changed?") from exc
