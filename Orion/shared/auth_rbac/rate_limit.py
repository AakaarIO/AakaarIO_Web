"""Rate limiting: a pure token bucket, plus the Redis-backed limiter every
process actually uses.

`InMemoryRateLimiter` is the algorithm (burst-then-refill, injectable clock,
proven by the unit tests). On its own it only limits per process, which at N
API replicas means N times the advertised limit — so production goes through
`SharedRateLimiter`, which keeps a fixed-window counter in Redis (one atomic
INCR + EXPIRE per check) and falls back to the in-memory bucket if Redis is
unreachable, so a Redis blip degrades the limit instead of failing requests.
"""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass

log = logging.getLogger("orion.rate_limit")


@dataclass
class _Bucket:
    tokens: float
    last_refill: float


class InMemoryRateLimiter:
    def __init__(self) -> None:
        self._buckets: dict[str, _Bucket] = {}

    def allow(self, key: str, *, limit_per_minute: int, now: float) -> bool:
        """`True` and consumes one token if `key` has capacity remaining
        this window; `False` (no token consumed) otherwise."""
        capacity = float(limit_per_minute)
        refill_rate = capacity / 60.0  # tokens per second

        bucket = self._buckets.get(key)
        if bucket is None:
            bucket = _Bucket(tokens=capacity, last_refill=now)
            self._buckets[key] = bucket
        else:
            elapsed = max(0.0, now - bucket.last_refill)
            bucket.tokens = min(capacity, bucket.tokens + elapsed * refill_rate)
            bucket.last_refill = now

        if bucket.tokens >= 1.0:
            bucket.tokens -= 1.0
            return True
        return False


class SharedRateLimiter:
    """Cross-process limiter over Redis with an in-process fallback."""

    def __init__(self, redis_url: str | None = None) -> None:
        self._redis_url = redis_url
        self._redis = None
        self._fallback = InMemoryRateLimiter()
        self._redis_down_until = 0.0
        # This process's own fixed-window counts: what count() reports when
        # Redis is down, instead of 0 (security review F11).
        self._local_counts: dict[str, int] = {}

    def _client(self):  # type: ignore[no-untyped-def]
        if self._redis is None and self._redis_url:
            import redis.asyncio as aioredis

            self._redis = aioredis.from_url(
                self._redis_url, socket_timeout=0.25, socket_connect_timeout=0.25
            )
        return self._redis

    def _local_hit(self, key: str, window_seconds: int) -> None:
        bucket = f"{key}:{int(time.time() // window_seconds)}"
        if len(self._local_counts) > 50_000:
            self._local_counts.clear()
        self._local_counts[bucket] = self._local_counts.get(bucket, 0) + 1

    async def hit(self, key: str, *, limit: int, window_seconds: int = 60) -> bool:
        """Count one event for `key`; True while within `limit` per window."""
        self._local_hit(key, window_seconds)
        client = self._client()
        if client is not None and time.monotonic() >= self._redis_down_until:
            bucket = f"rl:{key}:{int(time.time() // window_seconds)}"
            try:
                pipe = client.pipeline()
                pipe.incr(bucket)
                pipe.expire(bucket, window_seconds + 1)
                count, _ = await pipe.execute()
                return int(count) <= limit
            except Exception as exc:
                log.warning("rate limiter: redis unavailable (%s); using in-process fallback", exc)
                self._redis_down_until = time.monotonic() + 5.0
        per_minute = max(1, int(limit * 60 / window_seconds))
        return self._fallback.allow(key, limit_per_minute=per_minute, now=time.monotonic())

    async def count(self, key: str, *, window_seconds: int) -> int:
        """Current count for `key` in this window. Without Redis it is this
        process's own count — never 0 just because Redis is unreachable, which
        would switch login lockout off (security review F11)."""
        local = self._local_counts.get(f"{key}:{int(time.time() // window_seconds)}", 0)
        client = self._client()
        if client is None or time.monotonic() < self._redis_down_until:
            return local
        try:
            value = await client.get(f"rl:{key}:{int(time.time() // window_seconds)}")
            return max(int(value or 0), local)
        except Exception as exc:
            log.warning("lockout count: redis unavailable (%s); using this process's count", exc)
            return local

    async def once(self, key: str, *, ttl_seconds: int) -> bool:
        """True the first time `key` is seen within ttl (single-use tokens)."""
        client = self._client()
        if client is not None:
            try:
                return bool(await client.set(f"once:{key}", "1", nx=True, ex=max(1, ttl_seconds)))
            except Exception as exc:
                # Fail closed (security review F11): a per-process set can't stop a
                # replay on another replica, so a token whose use can't be recorded
                # centrally is refused. The caller asks the user to try again.
                log.error("single-use check refused: redis unavailable (%s)", exc)
                return False
        # No Redis configured at all: a single process (development/tests), where
        # this set is the whole truth. Production requires Redis (settings).
        now = time.monotonic()
        self._seen = {k: v for k, v in getattr(self, "_seen", {}).items() if v > now}
        if key in self._seen:
            return False
        self._seen[key] = now + ttl_seconds
        return True


_shared: SharedRateLimiter | None = None


def shared_limiter() -> SharedRateLimiter:
    global _shared
    if _shared is None:
        from shared.config.settings import get_settings

        settings = get_settings()
        url = None if settings.environment == "test" else settings.redis_url
        _shared = SharedRateLimiter(url)
    return _shared


__all__ = ["InMemoryRateLimiter", "SharedRateLimiter", "shared_limiter"]
