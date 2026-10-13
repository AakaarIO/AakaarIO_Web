"""Audit redaction (global_rule 6).

Acceptance: credentials never reach an audit row, at any nesting depth, even
if a Service forgets to strip them first.
"""

from __future__ import annotations

from typing import Any

import pytest

from shared.audit.service import MAX_REDACT_DEPTH, REDACTED, redact


@pytest.mark.parametrize(
    "key",
    [
        "password",
        "Password",
        "PASSWORD",
        "hashed_password",
        "api_key",
        "apiKey",
        "secret",
        "client_secret",
        "access_token",
        "refresh_token",
        "private_key",
        "credential",
        "Authorization",
        "connection_string",
        "dsn",
    ],
)
def test_sensitive_keys_are_redacted(key: str) -> None:
    assert redact({key: "super-secret-value"})[key] == REDACTED


def test_ordinary_keys_survive_untouched() -> None:
    payload = {"email": "a@b.com", "row_count": 42, "state": "SUCCESS", "enabled": True}
    assert redact(payload) == payload


def test_redaction_reaches_nested_structures() -> None:
    payload: dict[str, Any] = {
        "connector": {
            "host": "db.internal",
            "credentials": {"username": "orion", "password": "hunter2"},
        },
        "attempts": [
            {"n": 1, "api_key": "ak_live_123"},
            {"n": 2, "note": "fine"},
        ],
    }
    cleaned = redact(payload)

    assert cleaned["connector"]["credentials"] == REDACTED  # whole subtree keyed as secret
    assert cleaned["connector"]["host"] == "db.internal"
    assert cleaned["attempts"][0]["api_key"] == REDACTED
    assert cleaned["attempts"][0]["n"] == 1
    assert cleaned["attempts"][1]["note"] == "fine"


def test_no_secret_value_survives_anywhere_in_output() -> None:
    """Belt-and-braces: serialise the result and grep it."""
    payload = {
        "outer": {"inner": {"deep": {"password": "leaked-value-xyz"}}},
        "list": [{"token": "leaked-value-xyz"}],
    }
    assert "leaked-value-xyz" not in repr(redact(payload))


def test_deeply_nested_payload_terminates() -> None:
    """A pathological payload must not blow the stack."""
    depth = MAX_REDACT_DEPTH + 10
    payload: dict[str, Any] = {"v": "leaf"}
    for _ in range(depth):
        payload = {"nested": payload}

    result = redact(payload)  # must not raise RecursionError

    # Descend until the walker stops expanding; it must cut off at the cap
    # rather than following the payload all the way down.
    cursor: Any = result
    levels = 0
    while isinstance(cursor, dict) and "nested" in cursor:
        cursor = cursor["nested"]
        levels += 1

    assert cursor == REDACTED, "depth cap was never applied"
    assert levels <= MAX_REDACT_DEPTH + 1
    assert levels < depth


def test_scalars_and_none_pass_through() -> None:
    assert redact(None) is None
    assert redact(7) == 7
    assert redact("plain") == "plain"
