# app/sitehost/vault.py
#
# Encryption at rest for what the engine must keep but never show: project
# secrets (environment variables marked secret) and provider credentials
# (Cloudflare API tokens, GitHub tokens, webhook secrets).
#
# Fernet (AES-128-CBC + HMAC-SHA256, authenticated). The key comes from
# SITEHOST_SECRETS_KEY (any string; stretched with HKDF) and falls back to the
# app's SECRET_KEY, so a fresh install works — set a dedicated key in
# production so rotating the session key doesn't orphan stored secrets.
#
# Values are only ever decrypted where they're used (a build's environment, a
# provider API call); the API returns masked previews.

from __future__ import annotations

import base64
import os
from functools import lru_cache

from cryptography.fernet import Fernet, InvalidToken
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.kdf.hkdf import HKDF


class VaultError(Exception):
    pass


@lru_cache(maxsize=4)
def _fernet(secret: str) -> Fernet:
    key = HKDF(algorithm=hashes.SHA256(), length=32, salt=b"aakaar-sitehost-vault-v1", info=b"sitehost").derive(secret.encode("utf-8"))
    return Fernet(base64.urlsafe_b64encode(key))


def _key() -> str:
    secret = (os.getenv("SITEHOST_SECRETS_KEY") or os.getenv("SECRET_KEY") or "").strip()
    if not secret or secret == "None":
        raise VaultError("No encryption key: set SITEHOST_SECRETS_KEY (or SECRET_KEY) in the server's .env.")
    return secret


def seal(plain: str) -> str:
    return _fernet(_key()).encrypt(plain.encode("utf-8")).decode("ascii")


def open_(token: str) -> str:
    try:
        return _fernet(_key()).decrypt(token.encode("ascii")).decode("utf-8")
    except InvalidToken as exc:
        raise VaultError("A stored secret can't be decrypted — was SITEHOST_SECRETS_KEY changed?") from exc


def mask(value: str) -> str:
    """A preview that never reveals a short secret: '••••••3f9a' (last 4 only when long)."""
    if len(value) < 12:
        return "•" * 8
    return "•" * 8 + value[-4:]
