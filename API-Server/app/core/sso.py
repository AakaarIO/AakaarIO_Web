# app/core/sso.py
# Single sign-on hand-off from AakaarIO (the identity provider) to Orion.
#
# AakaarIO signs a 60-second, single-use Ed25519 JWT naming the user; Orion
# verifies it with the PUBLIC key only, provisions/loads the user's workspace,
# and issues its own session. Orion can therefore never mint an AakaarIO login,
# and a leaked hand-off token is useless after one use or one minute.
#
#   python -m app.core.sso            # prints a fresh keypair for .env files

import secrets
from datetime import datetime, timedelta, timezone

import jwt

from app.core.config import ORION_SSO_PRIVATE_KEY

AUDIENCE = "orion"
ISSUER = "aakaario"
TTL = timedelta(seconds=60)


class SSONotConfigured(RuntimeError):
    pass


def handoff_token(*, uid: str, email: str, name: str, plan: str, is_admin: bool = False,
                  entitlements: dict | None = None, plan_expires_at: datetime | None = None,
                  workspace: dict | None = None) -> str:
    if not ORION_SSO_PRIVATE_KEY:
        raise SSONotConfigured("ORION_SSO_PRIVATE_KEY is not set")
    now = datetime.now(timezone.utc)
    claims = {
        "iss": ISSUER, "aud": AUDIENCE, "sub": uid,
        "email": email, "name": name, "plan": plan, "admin": bool(is_admin),
        # What the ORION plan includes (seats, automation, connectors...);
        # Orion stores it on the workspace and enforces it.
        "ent": entitlements or {},
        # The AakaarIO data the CRM workspace starts from (counts only, no content).
        **({"ws": workspace} if workspace else {}),
        **({"plan_exp": int(plan_expires_at.replace(tzinfo=plan_expires_at.tzinfo or timezone.utc).timestamp())}
           if plan_expires_at else {}),
        "iat": now, "nbf": now, "exp": now + TTL,
        "jti": secrets.token_urlsafe(16),
    }
    return jwt.encode(claims, ORION_SSO_PRIVATE_KEY, algorithm="EdDSA")


STEP_UP_AUDIENCE = "orion-step-up"


def step_up_token(uid: str) -> str:
    """Says "this person just entered a correct 2FA code", for ORION's vault.
    A different audience from the sign-in token: neither works as the other."""
    if not ORION_SSO_PRIVATE_KEY:
        raise SSONotConfigured("ORION_SSO_PRIVATE_KEY is not set")
    now = datetime.now(timezone.utc)
    claims = {"iss": ISSUER, "aud": STEP_UP_AUDIENCE, "sub": uid, "iat": now, "exp": now + TTL, "jti": secrets.token_urlsafe(16)}
    return jwt.encode(claims, ORION_SSO_PRIVATE_KEY, algorithm="EdDSA")


def generate_keypair() -> tuple[str, str]:
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey

    key = Ed25519PrivateKey.generate()
    private_pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                    serialization.NoEncryption()).decode()
    public_pem = key.public_key().public_bytes(serialization.Encoding.PEM,
                                               serialization.PublicFormat.SubjectPublicKeyInfo).decode()
    return private_pem, public_pem


if __name__ == "__main__":  # pragma: no cover
    priv, pub = generate_keypair()
    one_line = lambda pem: pem.strip().replace("\n", "\\n")  # noqa: E731
    print("# AakaarIO API-Server/.env")
    print(f'ORION_SSO_PRIVATE_KEY="{one_line(priv)}"')
    print("# Orion .env")
    print(f'ORION_AAKAARIO_SSO_PUBLIC_KEY="{one_line(pub)}"')
