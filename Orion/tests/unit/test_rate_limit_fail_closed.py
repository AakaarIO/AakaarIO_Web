"""Security review F11: when Redis is configured but down, single-use checks
refuse and lockout counts don't drop to zero."""

from __future__ import annotations

import asyncio

from shared.auth_rbac.rate_limit import SharedRateLimiter


class _DeadRedis:
    def pipeline(self):
        raise ConnectionError("redis down")

    async def get(self, key):
        raise ConnectionError("redis down")

    async def set(self, *a, **k):
        raise ConnectionError("redis down")


def _limiter():
    lim = SharedRateLimiter("redis://unreachable:6379/0")
    lim._redis = _DeadRedis()
    return lim


def test_single_use_check_fails_closed_when_redis_is_down():
    lim = _limiter()
    assert asyncio.run(lim.once("sso:jti-1", ttl_seconds=60)) is False
    assert asyncio.run(lim.once("sso:jti-1", ttl_seconds=60)) is False


def test_lockout_count_survives_a_redis_outage():
    lim = _limiter()
    for _ in range(4):
        asyncio.run(lim.hit("login:ada@example.com", limit=5, window_seconds=900))
    assert asyncio.run(lim.count("login:ada@example.com", window_seconds=900)) == 4


def test_without_redis_configured_single_use_still_works_in_process():
    lim = SharedRateLimiter(None)
    assert asyncio.run(lim.once("k", ttl_seconds=60)) is True
    assert asyncio.run(lim.once("k", ttl_seconds=60)) is False


def test_unset_environment_means_production_and_refuses_dev_secrets(monkeypatch):
    """Security review F14."""
    import pytest

    from shared.config.settings import Settings

    monkeypatch.delenv("ORION_ENVIRONMENT", raising=False)
    with pytest.raises(ValueError, match="refusing to start in production"):
        Settings(_env_file=None)
