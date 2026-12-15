"""AEGIS policy evaluation: deny wins, grants never carry wildcards."""

from __future__ import annotations

from shared.aegis.pdp import apply_policies, matches


def test_matches_exact_resource_wildcard_and_star() -> None:
    assert matches("leads:write", "leads:write")
    assert matches("leads:*", "leads:read")
    assert matches("*", "deals:write")
    assert not matches("leads:*", "deals:read")
    assert not matches("leads:read", "leads:write")


def test_deny_beats_role_and_grant() -> None:
    out = apply_policies({"leads:read", "leads:write"}, {"deals:write"}, {"leads:*", "deals:write"})
    assert out == frozenset()


def test_grant_adds_but_wildcard_grant_is_ignored() -> None:
    out = apply_policies({"leads:read"}, {"deals:read", "*", "tasks:*"}, set())
    assert out == {"leads:read", "deals:read"}
