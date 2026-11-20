"""What every "connect your account" integration (Google Calendar, Zoom) shares.

- The OAuth `state`: HMAC-signed, expiring, and bound to the workspace, the
  user and the redirect URI. Its nonce is single-use; the caller marks it used
  (SEC-004, the same scheme as the HubSpot connection).
- Tokens: kept only as vault ciphertext in `integration_connections`.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import secrets
import time
import uuid
from dataclasses import dataclass

from shared.config.settings import get_settings
from shared.security.vault import CredentialVault, EncryptedSecret

STATE_TTL = 600


class StateError(ValueError):
    """The sign-in state is forged, expired, or belongs to someone else."""


@dataclass(frozen=True, slots=True)
class Credentials:
    access_token: str
    refresh_token: str | None
    expires_at: int


def _sign(purpose: str, body: bytes) -> str:
    key = f"{purpose}-oauth-state:{get_settings().jwt_secret.get_secret_value()}".encode()
    return hmac.new(key, body, hashlib.sha256).hexdigest()


def make_state(purpose: str, workspace_id: uuid.UUID, user_id: uuid.UUID, redirect_uri: str) -> str:
    body = json.dumps(
        {
            "ws": str(workspace_id),
            "u": str(user_id),
            "n": secrets.token_urlsafe(16),
            "exp": int(time.time()) + STATE_TTL,
            "r": redirect_uri,
        },
        separators=(",", ":"),
    ).encode()
    return base64.urlsafe_b64encode(body).decode().rstrip("=") + "." + _sign(purpose, body)


def read_state(
    purpose: str, state: str, workspace_id: uuid.UUID, user_id: uuid.UUID, redirect_uri: str
) -> str:
    """Validate the state and return its nonce (the caller marks it used)."""
    try:
        b64, sig = state.rsplit(".", 1)
        body = base64.urlsafe_b64decode(b64 + "=" * (-len(b64) % 4))
        claims = json.loads(body)
    except (ValueError, json.JSONDecodeError) as exc:
        raise StateError("Invalid sign-in state") from exc
    if not hmac.compare_digest(sig, _sign(purpose, body)):
        raise StateError("Invalid sign-in state")
    if claims.get("exp", 0) < time.time():
        raise StateError("This connection attempt expired — start again")
    if (
        claims.get("ws") != str(workspace_id)
        or claims.get("u") != str(user_id)
        or claims.get("r") != redirect_uri
    ):
        raise StateError("This connection was started by someone else or for another workspace")
    return str(claims["n"])


def seal(creds: Credentials) -> bytes:
    payload = json.dumps(
        {
            "access_token": creds.access_token,
            "refresh_token": creds.refresh_token,
            "expires_at": creds.expires_at,
        }
    )
    return CredentialVault().encrypt(payload).to_bytes()


def unseal(blob: bytes) -> Credentials:
    d = json.loads(CredentialVault().decrypt(EncryptedSecret.from_bytes(blob)))
    return Credentials(d["access_token"], d.get("refresh_token"), int(d.get("expires_at", 0)))


__all__ = ["STATE_TTL", "Credentials", "StateError", "make_state", "read_state", "seal", "unseal"]
