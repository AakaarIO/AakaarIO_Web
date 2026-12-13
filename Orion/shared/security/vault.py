"""Envelope-encrypted credential vault (global_rule 6).

Envelope encryption: a random per-secret Data Encryption Key (DEK) encrypts
the plaintext; the DEK itself is then encrypted ("wrapped") by a master key.
Only the wrapped DEK and the ciphertext are ever persisted — the master key
never touches storage, and rotating it only requires re-wrapping DEKs, not
re-encrypting every secret.

AES-256-GCM throughout: authenticated encryption, so a corrupted or tampered
ciphertext fails to decrypt rather than silently returning garbage.

The master key comes from `MasterKeyProvider`, an interface so a KMS-backed
provider (AWS KMS, GCP KMS, Vault) can replace `LocalMasterKeyProvider` in
deployed environments without any caller change — the same swappable-adapter
shape as the Warehouse interface named in the architecture doc.
"""

from __future__ import annotations

import base64
import os
from abc import ABC, abstractmethod
from collections.abc import Iterable
from dataclasses import dataclass

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from shared.config.settings import get_settings

NONCE_BYTES = 12  # AES-GCM standard nonce size
KEY_BYTES = 32  # AES-256
_LENGTH_HEADER_BYTES = 4  # per length-prefixed field in EncryptedSecret.to_bytes

#: What a redacted credential reads as wherever it must not appear in the
#: clear — API responses, logs, audit rows. Distinct from `shared.audit
#: .service.REDACTED` since this module has no dependency on shared.audit.
REDACTED_CREDENTIAL = "***REDACTED***"


class VaultError(Exception):
    """Base for vault failures. Message text never includes key material or
    plaintext — only what step failed."""


class MasterKeyProvider(ABC):
    @abstractmethod
    def get_key(self) -> bytes:
        """Return the 32-byte AES-256 master key."""


class LocalMasterKeyProvider(MasterKeyProvider):
    """Reads a base64-encoded 32-byte key from `Settings.vault_master_key`.

    Dev/local only. Every deployed environment must supply a KMS-backed
    `MasterKeyProvider` instead — see the module docstring.
    """

    def get_key(self) -> bytes:
        settings = get_settings()
        raw = settings.vault_master_key.get_secret_value()
        try:
            key = base64.b64decode(raw, validate=True)
        except Exception as exc:
            raise VaultError("vault master key is not valid base64") from exc
        if len(key) != KEY_BYTES:
            raise VaultError(f"vault master key must decode to exactly {KEY_BYTES} bytes")
        return key


@dataclass(frozen=True, slots=True)
class EncryptedSecret:
    """The envelope. Every field is ciphertext or a nonce — safe to persist,
    log, or include in a repr; none of it reveals the plaintext."""

    wrapped_dek: bytes
    dek_nonce: bytes
    ciphertext: bytes
    ciphertext_nonce: bytes

    def to_bytes(self) -> bytes:
        """Serialise to one blob for storage in a single bytea column."""
        parts = (self.wrapped_dek, self.dek_nonce, self.ciphertext, self.ciphertext_nonce)
        header = b"".join(len(part).to_bytes(_LENGTH_HEADER_BYTES, "big") for part in parts)
        return header + b"".join(parts)

    @classmethod
    def from_bytes(cls, blob: bytes) -> EncryptedSecret:
        header_size = _LENGTH_HEADER_BYTES * 4
        if len(blob) < header_size:
            raise VaultError("encrypted secret blob is truncated")

        lengths = [
            int.from_bytes(blob[i * _LENGTH_HEADER_BYTES : (i + 1) * _LENGTH_HEADER_BYTES], "big")
            for i in range(4)
        ]
        offset = header_size
        fields: list[bytes] = []
        for length in lengths:
            chunk = blob[offset : offset + length]
            if len(chunk) != length:
                raise VaultError("encrypted secret blob is truncated")
            fields.append(chunk)
            offset += length

        return cls(*fields)


class CredentialVault:
    """Encrypts and decrypts connector credentials.

    `decrypt` is the only path back to plaintext. Nothing else in this class
    exposes it, so a credential cannot leak through an accidental repr/log of
    an `EncryptedSecret` — its fields are already ciphertext.
    """

    def __init__(self, key_provider: MasterKeyProvider | None = None) -> None:
        self._key_provider = key_provider or LocalMasterKeyProvider()

    def encrypt(self, plaintext: str) -> EncryptedSecret:
        dek = AESGCM.generate_key(256)
        ciphertext_nonce = os.urandom(NONCE_BYTES)
        ciphertext = AESGCM(dek).encrypt(ciphertext_nonce, plaintext.encode("utf-8"), None)

        master_key = self._key_provider.get_key()
        dek_nonce = os.urandom(NONCE_BYTES)
        wrapped_dek = AESGCM(master_key).encrypt(dek_nonce, dek, None)

        return EncryptedSecret(
            wrapped_dek=wrapped_dek,
            dek_nonce=dek_nonce,
            ciphertext=ciphertext,
            ciphertext_nonce=ciphertext_nonce,
        )

    def decrypt(self, secret: EncryptedSecret) -> str:
        master_key = self._key_provider.get_key()
        try:
            dek = AESGCM(master_key).decrypt(secret.dek_nonce, secret.wrapped_dek, None)
            plaintext = AESGCM(dek).decrypt(secret.ciphertext_nonce, secret.ciphertext, None)
        except InvalidTag as exc:
            # Wrong key or tampered ciphertext. Message names neither key nor
            # plaintext — only that the integrity check failed.
            raise VaultError("failed to decrypt credential: authentication tag mismatch") from exc
        return plaintext.decode("utf-8")


def seal_file(data: bytes, *, context: str) -> tuple[bytes, bytes]:
    """Encrypt a file with its own key. Returns (wrapped key, ciphertext).

    `context` (which workspace, which file) is authenticated with the data, so
    bytes or keys moved to another row no longer open.
    """
    dek, nonce = AESGCM.generate_key(256), os.urandom(NONCE_BYTES)
    ciphertext = nonce + AESGCM(dek).encrypt(nonce, data, context.encode())
    key_nonce = os.urandom(NONCE_BYTES)
    master = LocalMasterKeyProvider().get_key()
    return key_nonce + AESGCM(master).encrypt(key_nonce, dek, context.encode()), ciphertext


def open_file(wrapped_key: bytes, ciphertext: bytes, *, context: str) -> bytes:
    master, aad = LocalMasterKeyProvider().get_key(), context.encode()
    try:
        dek = AESGCM(master).decrypt(wrapped_key[:NONCE_BYTES], wrapped_key[NONCE_BYTES:], aad)
        return AESGCM(dek).decrypt(ciphertext[:NONCE_BYTES], ciphertext[NONCE_BYTES:], aad)
    except InvalidTag as exc:
        raise VaultError("failed to open file: wrong key, or it was changed") from exc


def scrub_secret_values(text: str, secrets: Iterable[str]) -> str:
    """Replace every occurrence of any known plaintext secret in `text` with
    `REDACTED_CREDENTIAL`.

    Unlike `shared.audit.service.redact` (which redacts by *key name* in a
    structured payload), this is exact-value scrubbing of free text — the
    connector's own error/log messages, where a driver or stdlib exception
    may embed the raw credential (e.g. a DSN in a connection-refused error).
    Every connector's `test_connection` and `read_chunks` failure paths must
    route their message through this before it reaches a Run row or a log
    line (global_rule 6).
    """
    for secret in secrets:
        if secret:  # an empty string would match everywhere; skip it
            text = text.replace(secret, REDACTED_CREDENTIAL)
    return text


__all__ = [
    "KEY_BYTES",
    "NONCE_BYTES",
    "REDACTED_CREDENTIAL",
    "CredentialVault",
    "EncryptedSecret",
    "LocalMasterKeyProvider",
    "MasterKeyProvider",
    "VaultError",
    "open_file",
    "scrub_secret_values",
    "seal_file",
]
