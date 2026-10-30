# app/agents/blueprint/intent_classifier.py
# BP-T01 — Intent Classifier.
# Classify the user's plain-English request into one SystemType BEFORE any
# expensive generation runs. Uses the CHEAP tier; result cached 24h on an
# input hash so identical input never re-calls the model.

import hashlib
import json
import logging
import time
from pathlib import Path

from app.core.llm.provider import llm, ModelTier, LLMError
from app.utils.prompt_safety import safe_user_block, BOUNDARY_INSTRUCTION
from .schemas import ClassificationResult, SystemType

log = logging.getLogger("aakaario.blueprint.intent")

CONFIDENCE_FLOOR = 0.6
CACHE_TTL_SECONDS = 86_400  # 24h

_SYSTEM_TYPES = ", ".join(t.value for t in SystemType)

SYSTEM_PROMPT = f"""You classify software requirements into exactly one system type.

Valid system types: {_SYSTEM_TYPES}

Return JSON ONLY, in this exact shape:
{{"system_type": "<one of the valid types>", "confidence": <float 0-1>, "reasoning": "<one sentence>"}}

Guidance:
- CRUD_APP: general record management (CRM, inventory, admin tool)
- MARKETPLACE: two-sided, listings plus bookings/transactions between users
- SAAS_DASHBOARD: metrics, charts, analytics, multi-tenant reporting
- E_COMMERCE: products, cart, checkout, orders, payment
- BOOKING_SYSTEM: calendars, time slots, appointments, availability
- FORM_HEAVY: surveys, applications, multi-step submissions, approvals
- REAL_TIME: chat, live collaboration, presence, websockets
- LOGISTICS: shipments, fleet, routing, tracking, warehouses
- SOCIAL_PLATFORM: profiles, feeds, follows, posts, reactions
- OTHER: only when genuinely none of the above fit

{BOUNDARY_INSTRUCTION}
"""

# ── cache ──────────────────────────────────────────────────────────────────
# Redis when reachable, in-process dict otherwise, so this works offline.
# In-memory entries expire after CACHE_TTL_SECONDS, matching the Redis TTL.
_MEMORY_CACHE_MAX = 512
_memory_cache: dict[str, tuple[float, dict]] = {}
_redis = None
_redis_checked = False


def _cache_key(text: str) -> str:
    # Collapse whitespace so "a  crm" and "a crm" share one cached classification.
    normalized = " ".join((text or "").split())
    return "intent:" + hashlib.sha256(normalized.encode()).hexdigest()


def _get_redis():
    global _redis, _redis_checked
    if _redis_checked:
        return _redis
    _redis_checked = True
    try:
        import redis as _r
        client = _r.Redis(host="localhost", port=6379, decode_responses=True, socket_connect_timeout=0.25)
        client.ping()
        _redis = client
    except Exception:
        _redis = None
        log.info("redis unavailable — intent cache falling back to in-process dict")
    return _redis


def _cache_get(key: str) -> dict | None:
    r = _get_redis()
    if r is not None:
        try:
            raw = r.get(key)
            return json.loads(raw) if raw else None
        except Exception:
            pass
    item = _memory_cache.get(key)
    if not item:
        return None
    expires, value = item
    if expires <= time.time():
        _memory_cache.pop(key, None)
        return None
    return value


def _cache_set(key: str, value: dict) -> None:
    r = _get_redis()
    if r is not None:
        try:
            r.setex(key, CACHE_TTL_SECONDS, json.dumps(value))
            return
        except Exception:
            pass
    # Reinsert so a refreshed key is the newest and eviction drops the oldest.
    _memory_cache.pop(key, None)
    _memory_cache[key] = (time.time() + CACHE_TTL_SECONDS, value)
    while len(_memory_cache) > _MEMORY_CACHE_MAX:
        _memory_cache.pop(next(iter(_memory_cache)))


def clear_cache() -> None:
    """Test helper — drops the in-process cache."""
    _memory_cache.clear()


# ── classifier ─────────────────────────────────────────────────────────────
async def classify_intent(user_input: str, *, user_id: str | None = None) -> ClassificationResult:
    """
    Returns a ClassificationResult. Never raises on low confidence — falls back
    to OTHER with a warning, because a weak classification must not block the
    pipeline.
    """
    key = _cache_key(user_input)
    cached = _cache_get(key)
    if cached:
        return ClassificationResult(**{**cached, "cached": True})

    prompt = (
        "Classify this software requirement.\n\n"
        f"{safe_user_block(user_input, user_id)}\n\n"
        "Return the JSON object now:"
    )

    try:
        data = await llm.complete_json(
            prompt,
            tier=ModelTier.CHEAP,
            system_instruction=SYSTEM_PROMPT,
            temperature=0.0,
            agent="blueprint.intent_classifier",
        )
    except LLMError as e:
        log.warning("intent classification failed, defaulting to OTHER: %s", e)
        return ClassificationResult(
            system_type=SystemType.OTHER, confidence=0.0,
            reasoning=f"classification unavailable: {e}",
        )

    raw_type = str(data.get("system_type", "OTHER")).upper().strip()
    try:
        system_type = SystemType(raw_type)
    except ValueError:
        log.warning("model returned unknown system_type %r — using OTHER", raw_type)
        system_type = SystemType.OTHER

    try:
        confidence = float(data.get("confidence", 0.0))
    except (TypeError, ValueError):
        confidence = 0.0
    confidence = min(max(confidence, 0.0), 1.0)

    reasoning = str(data.get("reasoning", ""))[:500]

    if confidence < CONFIDENCE_FLOOR:
        log.warning(
            "low-confidence intent (%.2f < %.2f) for %r — downgrading to OTHER",
            confidence, CONFIDENCE_FLOOR, system_type.value,
        )
        system_type = SystemType.OTHER

    result = ClassificationResult(
        system_type=system_type, confidence=confidence, reasoning=reasoning,
    )
    _cache_set(key, result.model_dump(mode="json", exclude={"cached"}))
    return result
