"""
Redis-backed context memory store.
Holds generation context between agent calls within the same project session.
TTLs prevent Redis OOM. SHA256-based deduplication skips redundant LLM calls.
"""
from __future__ import annotations

import hashlib
import json
import logging
from typing import Any, Optional

log = logging.getLogger(__name__)


class ContextMemoryStore:
    PROJECT_TTL = 7 * 24 * 3600   # 7 days — project-level context
    TASK_TTL    = 4 * 3600        # 4 hours — per-task context (blueprint, feedback)

    def __init__(self, redis_url: str):
        try:
            import redis.asyncio as aioredis
            self._redis = aioredis.from_url(redis_url, decode_responses=True)
            self._available = True
            log.info(f"ContextMemoryStore connected to Redis at {redis_url}")
        except ImportError:
            log.warning("redis package not installed — ContextMemoryStore running in NO-OP mode. "
                        "Run: pip install redis")
            self._redis = None
            self._available = False

    # ─── Project context ──────────────────────────────────────────

    async def set_project_context(self, project_id: str, context: dict[str, Any]) -> None:
        if not self._available:
            return
        key = f"project_ctx:{project_id}"
        await self._redis.setex(key, self.PROJECT_TTL, json.dumps(context, default=str))
        log.debug(f"Stored project context for {project_id} (TTL={self.PROJECT_TTL}s)")

    async def get_project_context(self, project_id: str) -> Optional[dict[str, Any]]:
        if not self._available:
            return None
        key = f"project_ctx:{project_id}"
        data = await self._redis.get(key)
        return json.loads(data) if data else None

    # ─── Task context ─────────────────────────────────────────────

    async def set_task_context(self, task_id: str, context: dict[str, Any]) -> None:
        if not self._available:
            return
        key = f"task_ctx:{task_id}"
        await self._redis.setex(key, self.TASK_TTL, json.dumps(context, default=str))

    async def get_task_context(self, task_id: str) -> Optional[dict[str, Any]]:
        if not self._available:
            return None
        key = f"task_ctx:{task_id}"
        data = await self._redis.get(key)
        return json.loads(data) if data else None

    # ─── Generic get/set (for dedup results) ─────────────────────

    async def get(self, key: str) -> Optional[str]:
        if not self._available:
            return None
        return await self._redis.get(key)

    async def set(self, key: str, value: str, ttl: int = TASK_TTL) -> None:
        if not self._available:
            return
        await self._redis.setex(key, ttl, value)

    # ─── Deduplication ───────────────────────────────────────────

    async def deduplicate_check(self, payload_hash: str) -> bool:
        """
        Returns True if this exact request was already processed (duplicate → skip LLM call).
        Returns False if it's a new request (marks it as in-progress atomically).
        Uses Redis SET NX (set-if-not-exists) — atomic, no race conditions.
        """
        if not self._available:
            return False  # no Redis = never deduplicate (safe fallback)
        key = f"dedup:{payload_hash}"
        result = await self._redis.set(key, "1", ex=self.TASK_TTL, nx=True)
        is_duplicate = result is None   # None = key already existed
        if is_duplicate:
            log.info(f"[dedup] Cache HIT for hash {payload_hash[:16]}… — skipping LLM call")
        return is_duplicate

    async def get_dedup_result(self, payload_hash: str) -> Optional[dict]:
        if not self._available:
            return None
        data = await self.get(f"dedup_result:{payload_hash}")
        return json.loads(data) if data else None

    async def set_dedup_result(self, payload_hash: str, result: dict) -> None:
        if not self._available:
            return
        await self.set(
            f"dedup_result:{payload_hash}",
            json.dumps(result, default=str),
            ttl=self.TASK_TTL,
        )

    # ─── Generation job state (for SSE status endpoint) ──────────

    async def set_job_state(self, task_id: str, state: str, message: str = "") -> None:
        if not self._available:
            return
        key = f"job_state:{task_id}"
        await self._redis.setex(
            key, self.TASK_TTL,
            json.dumps({"state": state, "message": message})
        )
        log.debug(f"Job {task_id} state → {state}")

    async def get_job_state(self, task_id: str) -> Optional[dict]:
        if not self._available:
            return None
        data = await self._redis.get(f"job_state:{task_id}")
        return json.loads(data) if data else None

    # ─── Utilities ────────────────────────────────────────────────

    @staticmethod
    def make_payload_hash(*parts: str) -> str:
        """Create a deterministic SHA256 hash from multiple string parts."""
        combined = ":".join(parts)
        return hashlib.sha256(combined.encode()).hexdigest()

    async def close(self) -> None:
        if self._available and self._redis:
            await self._redis.aclose()


# Module-level singleton — import this in agents and routes
def get_context_store() -> ContextMemoryStore:
    from app.core.config import REDIS_URL
    return ContextMemoryStore(redis_url=REDIS_URL)


context_store: ContextMemoryStore = get_context_store()
