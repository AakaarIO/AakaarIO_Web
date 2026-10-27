from __future__ import annotations

from shared.auth_rbac.rate_limit import InMemoryRateLimiter


def test_allows_up_to_the_limit_then_blocks() -> None:
    limiter = InMemoryRateLimiter()
    allowed = [limiter.allow("k", limit_per_minute=5, now=0.0) for _ in range(6)]
    assert allowed == [True, True, True, True, True, False]


def test_refills_over_time() -> None:
    limiter = InMemoryRateLimiter()
    for _ in range(5):
        limiter.allow("k", limit_per_minute=5, now=0.0)
    assert limiter.allow("k", limit_per_minute=5, now=0.0) is False
    assert limiter.allow("k", limit_per_minute=5, now=60.0) is True


def test_partial_refill_is_proportional() -> None:
    limiter = InMemoryRateLimiter()
    for _ in range(5):
        limiter.allow("k", limit_per_minute=5, now=0.0)
    # Half a minute later, roughly half the bucket (2-3 tokens) has refilled.
    assert limiter.allow("k", limit_per_minute=5, now=30.0) is True


def test_different_keys_are_independent() -> None:
    limiter = InMemoryRateLimiter()
    for _ in range(5):
        limiter.allow("k1", limit_per_minute=5, now=0.0)
    assert limiter.allow("k1", limit_per_minute=5, now=0.0) is False
    assert limiter.allow("k2", limit_per_minute=5, now=0.0) is True
