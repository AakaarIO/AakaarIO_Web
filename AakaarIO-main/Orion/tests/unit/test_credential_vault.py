"""The envelope-encryption credential vault (global_rule 6).

Acceptance: a credential round-trips through encrypt/decrypt; the ciphertext
never contains the plaintext in any recognisable form; tampering is detected
rather than silently decrypted; and a wrong master key cannot decrypt.
"""

from __future__ import annotations

import base64

import pytest

from shared.security.vault import (
    KEY_BYTES,
    CredentialVault,
    EncryptedSecret,
    LocalMasterKeyProvider,
    MasterKeyProvider,
    VaultError,
)


class _FixedKeyProvider(MasterKeyProvider):
    """A deterministic key for tests — no dependency on Settings."""

    def __init__(self, key: bytes) -> None:
        self._key = key

    def get_key(self) -> bytes:
        return self._key


def _vault(key: bytes | None = None) -> CredentialVault:
    return CredentialVault(_FixedKeyProvider(key or b"0" * KEY_BYTES))


# ── round-trip ────────────────────────────────────────────────────────────


def test_encrypt_then_decrypt_returns_the_original_plaintext() -> None:
    vault = _vault()
    secret = "sk_live_super_secret_api_key_123"

    encrypted = vault.encrypt(secret)
    assert vault.decrypt(encrypted) == secret


def test_encrypting_the_same_plaintext_twice_produces_different_ciphertext() -> None:
    """A fresh DEK and fresh nonces per call — no two envelopes should match,
    which also means ciphertext can't be used to detect duplicate secrets."""
    vault = _vault()
    a = vault.encrypt("same-value")
    b = vault.encrypt("same-value")

    assert a.ciphertext != b.ciphertext
    assert a.wrapped_dek != b.wrapped_dek
    assert vault.decrypt(a) == vault.decrypt(b) == "same-value"


def test_round_trip_survives_serialisation() -> None:
    """The to_bytes/from_bytes path is what actually gets persisted."""
    vault = _vault()
    secret = "postgres://admin:hunter2@prod-db:5432/main"

    blob = vault.encrypt(secret).to_bytes()
    restored = EncryptedSecret.from_bytes(blob)
    assert vault.decrypt(restored) == secret


@pytest.mark.parametrize("plaintext", ["", "a", "x" * 10_000, "unicode: héllo wörld 🔑"])
def test_round_trip_handles_edge_case_plaintexts(plaintext: str) -> None:
    vault = _vault()
    assert vault.decrypt(vault.encrypt(plaintext)) == plaintext


# ── the plaintext never survives in the ciphertext ─────────────────────────


def test_plaintext_does_not_appear_in_ciphertext_or_serialised_blob() -> None:
    vault = _vault()
    secret = "a-very-recognisable-secret-string-xyz789"

    encrypted = vault.encrypt(secret)
    assert secret.encode() not in encrypted.ciphertext
    assert secret.encode() not in encrypted.wrapped_dek
    assert secret.encode() not in encrypted.to_bytes()
    assert secret not in repr(encrypted)


# ── tampering and wrong keys are rejected, not silently decrypted ─────────


def test_tampered_ciphertext_is_rejected() -> None:
    vault = _vault()
    encrypted = vault.encrypt("original-value")

    corrupted_byte = encrypted.ciphertext[0] ^ 0xFF
    tampered = EncryptedSecret(
        wrapped_dek=encrypted.wrapped_dek,
        dek_nonce=encrypted.dek_nonce,
        ciphertext=bytes([corrupted_byte]) + encrypted.ciphertext[1:],
        ciphertext_nonce=encrypted.ciphertext_nonce,
    )
    with pytest.raises(VaultError):
        vault.decrypt(tampered)


def test_tampered_wrapped_dek_is_rejected() -> None:
    vault = _vault()
    encrypted = vault.encrypt("original-value")

    corrupted_byte = encrypted.wrapped_dek[0] ^ 0xFF
    tampered = EncryptedSecret(
        wrapped_dek=bytes([corrupted_byte]) + encrypted.wrapped_dek[1:],
        dek_nonce=encrypted.dek_nonce,
        ciphertext=encrypted.ciphertext,
        ciphertext_nonce=encrypted.ciphertext_nonce,
    )
    with pytest.raises(VaultError):
        vault.decrypt(tampered)


def test_wrong_master_key_cannot_decrypt() -> None:
    encrypted = _vault(b"1" * KEY_BYTES).encrypt("secret-value")
    wrong_key_vault = _vault(b"2" * KEY_BYTES)

    with pytest.raises(VaultError):
        wrong_key_vault.decrypt(encrypted)


def test_truncated_blob_is_rejected_not_crashed_on() -> None:
    vault = _vault()
    blob = vault.encrypt("value").to_bytes()

    with pytest.raises(VaultError):
        EncryptedSecret.from_bytes(blob[:10])

    with pytest.raises(VaultError):
        EncryptedSecret.from_bytes(b"")


# ── LocalMasterKeyProvider ──────────────────────────────────────────────


def test_local_provider_rejects_wrong_length_key(monkeypatch: pytest.MonkeyPatch) -> None:
    from shared.config.settings import get_settings

    get_settings.cache_clear()
    monkeypatch.setenv("ORION_VAULT_MASTER_KEY", base64.b64encode(b"too-short").decode())
    try:
        with pytest.raises(VaultError, match="32 bytes"):
            LocalMasterKeyProvider().get_key()
    finally:
        get_settings.cache_clear()


def test_local_provider_rejects_invalid_base64(monkeypatch: pytest.MonkeyPatch) -> None:
    from shared.config.settings import get_settings

    get_settings.cache_clear()
    monkeypatch.setenv("ORION_VAULT_MASTER_KEY", "not valid base64!!!")
    try:
        with pytest.raises(VaultError, match="base64"):
            LocalMasterKeyProvider().get_key()
    finally:
        get_settings.cache_clear()


def test_local_provider_default_key_round_trips() -> None:
    """The dev default in Settings must itself be a valid 32-byte key."""
    vault = CredentialVault(LocalMasterKeyProvider())
    assert vault.decrypt(vault.encrypt("dev-default-check")) == "dev-default-check"
