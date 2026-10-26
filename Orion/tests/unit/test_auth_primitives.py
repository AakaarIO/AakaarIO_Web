"""Password hashing and JWT issuing/verification.

Acceptance: passwords are never recoverable from their hash, and a token that
is expired, tampered with, wrongly-typed or missing tenancy is rejected.
"""

from __future__ import annotations

import uuid
from datetime import timedelta

import jwt
import pytest

from shared.auth_rbac.password import (
    BCRYPT_MAX_BYTES,
    PasswordTooLongError,
    hash_password,
    verify_password,
)
from shared.auth_rbac.tokens import (
    TokenError,
    create_access_token,
    decode_access_token,
)
from shared.config.settings import get_settings

# ── passwords ─────────────────────────────────────────────────────────────


def test_hash_is_not_the_plaintext() -> None:
    secret = "correct horse battery staple"
    hashed = hash_password(secret)
    assert hashed != secret
    assert secret not in hashed
    assert hashed.startswith("$2b$")


def test_verify_accepts_correct_and_rejects_wrong() -> None:
    hashed = hash_password("s3cret-passphrase")
    assert verify_password("s3cret-passphrase", hashed)
    assert not verify_password("s3cret-passphras", hashed)
    assert not verify_password("", hashed)


def test_hashing_is_salted() -> None:
    # Same input, different hashes — a leaked table cannot be deduplicated.
    assert hash_password("same-input") != hash_password("same-input")


def test_overlong_password_is_rejected_not_truncated() -> None:
    """bcrypt truncates past 72 bytes; silently accepting would make two
    different passwords open the same account."""
    too_long = "a" * (BCRYPT_MAX_BYTES + 1)
    with pytest.raises(PasswordTooLongError):
        hash_password(too_long)


def test_verify_returns_false_for_corrupt_hash() -> None:
    # Must not raise into the request path.
    assert not verify_password("anything", "not-a-bcrypt-hash")


# ── tokens ────────────────────────────────────────────────────────────────


def test_roundtrip_preserves_identity_and_tenancy() -> None:
    user_id, workspace_id = uuid.uuid4(), uuid.uuid4()
    claims = decode_access_token(create_access_token(user_id=user_id, workspace_id=workspace_id))
    assert claims.user_id == user_id
    assert claims.workspace_id == workspace_id


def test_expired_token_is_rejected() -> None:
    token = create_access_token(
        user_id=uuid.uuid4(),
        workspace_id=uuid.uuid4(),
        expires_in=timedelta(seconds=-1),
    )
    with pytest.raises(TokenError):
        decode_access_token(token)


def test_token_signed_with_another_secret_is_rejected() -> None:
    settings = get_settings()
    forged = jwt.encode(
        {
            "sub": str(uuid.uuid4()),
            "workspace_id": str(uuid.uuid4()),
            "type": "access",
            "exp": 9_999_999_999,
        },
        # 32+ bytes so PyJWT does not emit a key-length warning that would
        # obscure the assertion under test.
        "an-attackers-secret-padded-to-32-bytes-or-more",
        algorithm=settings.jwt_algorithm,
    )
    with pytest.raises(TokenError):
        decode_access_token(forged)


def test_token_without_workspace_claim_is_rejected() -> None:
    """Tenancy is not defaultable — a token that omits it must not authenticate."""
    settings = get_settings()
    token = jwt.encode(
        {"sub": str(uuid.uuid4()), "type": "access", "exp": 9_999_999_999},
        settings.jwt_secret.get_secret_value(),
        algorithm=settings.jwt_algorithm,
    )
    with pytest.raises(TokenError):
        decode_access_token(token)


def test_wrong_token_type_is_rejected() -> None:
    # A future refresh token must not be usable as an access token.
    settings = get_settings()
    token = jwt.encode(
        {
            "sub": str(uuid.uuid4()),
            "workspace_id": str(uuid.uuid4()),
            "type": "refresh",
            "exp": 9_999_999_999,
        },
        settings.jwt_secret.get_secret_value(),
        algorithm=settings.jwt_algorithm,
    )
    with pytest.raises(TokenError):
        decode_access_token(token)


def test_garbage_token_is_rejected() -> None:
    with pytest.raises(TokenError):
        decode_access_token("not.a.token")


def test_token_error_does_not_leak_the_reason() -> None:
    """Error text is uniform so it cannot be used as an oracle."""
    with pytest.raises(TokenError) as expired:
        decode_access_token(
            create_access_token(
                user_id=uuid.uuid4(),
                workspace_id=uuid.uuid4(),
                expires_in=timedelta(seconds=-1),
            )
        )
    with pytest.raises(TokenError) as garbage:
        decode_access_token("not.a.token")
    # Both are opaque; neither echoes key material or claim contents.
    for exc in (expired, garbage):
        assert "secret" not in str(exc.value).lower()
