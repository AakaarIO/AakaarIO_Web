"""Secrets inside automations: a Slack channel's webhook address, the headers of
an HTTP Request (where API keys go).

They are stored encrypted with the vault, never sent back to the browser — it is
given MASK in their place and sends MASK back to mean "unchanged" — and opened
only by the step that uses them, as it runs.
"""

from __future__ import annotations

import base64
import copy
from typing import Any

from shared.security.vault import CredentialVault, EncryptedSecret, VaultError

MASK = "•••• saved"
PREFIX = "enc:v1:"
#: Step kind -> the settings of it that are secret.
FIELDS: dict[str, tuple[str, ...]] = {"Send Slack Notification": ("url",), "HTTP Request": ("headers",)}


def sealed(value: Any) -> bool:
    return isinstance(value, str) and value.startswith(PREFIX)


def _seal(text: str) -> str:
    return PREFIX + base64.b64encode(CredentialVault().encrypt(text).to_bytes()).decode()


def reveal(value: Any) -> str:
    """The secret itself, for the step about to use it. One saved before secrets
    were encrypted comes back as it is; one that can't be opened comes back empty."""
    if not sealed(value):
        return "" if value == MASK else str(value or "")
    try:
        return CredentialVault().decrypt(EncryptedSecret.from_bytes(base64.b64decode(value[len(PREFIX):])))
    except (VaultError, ValueError):
        return ""


def _nodes(document: dict[str, Any]) -> dict[tuple[Any, Any], dict[str, Any]]:
    found = {}
    for a in document.get("automations") or []:
        for n in (a.get("nodes") or []) if isinstance(a, dict) else []:
            if isinstance(n, dict) and n.get("type") in FIELDS and isinstance(n.get("config"), dict):
                found[(a.get("id"), n.get("id"))] = n
    return found


def seal(document: dict[str, Any], before: dict[str, Any]) -> None:
    """Encrypt what the browser sent, in place. MASK — or anything already
    encrypted — means "the one you have": only the server's own copy, for the same
    step of the same automation, is ever put back."""
    old = _nodes(before)
    for key, n in _nodes(document).items():
        was = (old.get(key) or {}).get("config") or {}
        for field in FIELDS[n["type"]]:
            value = n["config"].get(field)
            if value == MASK or sealed(value):
                kept = was.get(field) if (old.get(key) or {}).get("type") == n["type"] else ""
                value = kept if isinstance(kept, str) else ""
            if isinstance(value, str) and value.strip() and not sealed(value):
                value = _seal(value)
            if value is not None or field in n["config"]:
                n["config"][field] = value


def masked(document: dict[str, Any]) -> dict[str, Any]:
    """The document as the browser may see it: every stored secret replaced by MASK."""
    if not any(n["config"].get(f) for n in _nodes(document).values() for f in FIELDS[n["type"]]):
        return document
    shown = copy.deepcopy(document)
    for n in _nodes(shown).values():
        for field in FIELDS[n["type"]]:
            if n["config"].get(field):
                n["config"][field] = MASK
    return shown


__all__ = ["FIELDS", "MASK", "PREFIX", "masked", "reveal", "seal", "sealed"]
