# app/core/llm/prompt_cache.py
# Explicit prompt-prefix caching.
#
# Gemini: a stable system instruction and/or the static prefix before
# "=== USER REQUEST ===" is stored with the CachedContent API and reused for
# the TTL. If the provider rejects the cache (model unsupported, prefix under
# the provider minimum, network error) the caller sends the original prompt
# exactly as before.
#
# OpenRouter: Anthropic-style cache_control breakpoints are attached only when
# the configured model is one that accepts them. Other models keep the
# original message list, including the default Cohere model Arix uses.

import hashlib
import logging
import os
import re
import time
from typing import Any

log = logging.getLogger("aakaario.llm.cache")

# Below this, explicit Gemini caches are rejected. Skipping the create call
# keeps small agent prompts on the original request path.
MIN_CACHE_CHARS = 4096
DEFAULT_TTL_SECONDS = 3600

_CACHEABLE_CHAT_MODEL = re.compile(r"anthropic|claude|gemini", re.IGNORECASE)


def cache_enabled() -> bool:
    return os.getenv("PROMPT_CACHE_ENABLED", "1").strip().lower() not in ("0", "false", "no", "off")


def split_static_prefix(prompt: str) -> tuple[str | None, str]:
    """
    Split a prompt into a cacheable static prefix and a dynamic suffix.

    Only the trailing USER REQUEST section is treated as dynamic, because that
    is the part that changes per call. Prompts without that section are not
    split, so the request body stays one string.
    """
    marker = "=== USER REQUEST ==="
    idx = (prompt or "").find(marker)
    if idx <= 0:
        return None, prompt or ""
    return prompt[:idx], prompt[idx:]


def with_provider_cache(messages: list[dict], model: str) -> list[dict]:
    """
    Attach an ephemeral cache breakpoint to system messages when the model
    supports it. Otherwise return the same list.
    """
    if not cache_enabled() or not _CACHEABLE_CHAT_MODEL.search(model or ""):
        return messages
    rewritten: list[dict] = []
    changed = False
    for message in messages:
        content = message.get("content")
        if message.get("role") == "system" and isinstance(content, str) and content.strip():
            rewritten.append({
                **message,
                "content": [{
                    "type": "text",
                    "text": content,
                    "cache_control": {"type": "ephemeral"},
                }],
            })
            changed = True
        else:
            rewritten.append(message)
    return rewritten if changed else messages


class PromptPrefixCache:
    """Process-local map of (model, prefix) -> Gemini cached-content name."""

    def __init__(self, ttl_seconds: int = DEFAULT_TTL_SECONDS):
        self.ttl_seconds = ttl_seconds
        self._entries: dict[str, tuple[float, str]] = {}
        self._names: dict[str, str] = {}
        self._negative: set[str] = set()
        self._unsupported_models: set[str] = set()
        self.hits = 0
        self.misses = 0
        self.bypassed = 0
        self._lock = None

    def stats(self) -> dict[str, int]:
        return {
            "hits": self.hits,
            "misses": self.misses,
            "bypassed": self.bypassed,
            "stored": len(self._entries),
        }

    def reset(self) -> None:
        """Test helper."""
        self._entries.clear()
        self._names.clear()
        self._negative.clear()
        self._unsupported_models.clear()
        self.hits = self.misses = self.bypassed = 0

    def drop_name(self, name: str) -> None:
        key = self._names.pop(name, None)
        if key:
            self._entries.pop(key, None)

    def _lock_for(self):
        if self._lock is None:
            import asyncio
            self._lock = asyncio.Lock()
        return self._lock

    def _key(self, model: str, system_instruction: str | None, prefix: str | None) -> str:
        blob = (model or "") + "\n" + (system_instruction or "") + "\n" + (prefix or "")
        return hashlib.sha256(blob.encode()).hexdigest()

    def _fresh(self, key: str) -> str | None:
        item = self._entries.get(key)
        if not item:
            return None
        expires, name = item
        if expires <= time.monotonic():
            self._entries.pop(key, None)
            self._names.pop(name, None)
            return None
        return name

    async def get_or_create(
        self,
        client: Any,
        model: str,
        *,
        system_instruction: str | None,
        prefix: str | None,
    ) -> str | None:
        """
        Return a cached-content resource name, or None when this call should
        send the original prompt unchanged.
        """
        if not cache_enabled():
            self.bypassed += 1
            return None
        blob = (system_instruction or "") + (prefix or "")
        if len(blob.strip()) < MIN_CACHE_CHARS:
            self.bypassed += 1
            return None
        if model in self._unsupported_models:
            self.bypassed += 1
            return None
        key = self._key(model, system_instruction, prefix)
        if key in self._negative:
            self.bypassed += 1
            return None

        async with self._lock_for():
            fresh = self._fresh(key)
            if fresh:
                self.hits += 1
                return fresh
            self.misses += 1
            try:
                name = await self._create(client, model, system_instruction, prefix)
            except Exception as exc:  # noqa: BLE001 - fall back to the uncached call
                self._remember_failure(model, key, exc)
                return None
            # Refresh a minute early so a request never races the provider TTL.
            self._entries[key] = (time.monotonic() + max(60, self.ttl_seconds - 60), name)
            self._names[name] = key
            return name

    async def _create(self, client, model: str, system_instruction: str | None, prefix: str | None) -> str:
        from google.genai import types

        config_kwargs: dict[str, Any] = {
            "ttl": f"{self.ttl_seconds}s",
            "display_name": "aakaario-prompt-prefix",
        }
        if system_instruction:
            config_kwargs["system_instruction"] = system_instruction
        if prefix:
            config_kwargs["contents"] = [prefix]
        cache = await client.aio.caches.create(
            model=model,
            config=types.CreateCachedContentConfig(**config_kwargs),
        )
        name = getattr(cache, "name", None)
        if not name:
            raise RuntimeError("cache create returned no name")
        return str(name)

    def _remember_failure(self, model: str, key: str, exc: Exception) -> None:
        message = str(exc).lower()
        if any(token in message for token in ("not supported", "unsupported", "not found", "404", "unknown model")):
            self._unsupported_models.add(model)
        else:
            self._negative.add(key)
        log.info("prompt cache bypass (%s): %s", model, exc)


prompt_cache = PromptPrefixCache()
