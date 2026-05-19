"""
LLM Provider abstraction layer.
All agents call LLMProviderInterface — never the SDK directly.
Switch provider: set LLM_PROVIDER=gemini|anthropic in .env — zero agent code changes.
"""
from __future__ import annotations

import json
import logging
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from enum import Enum
from typing import AsyncGenerator, Optional

log = logging.getLogger(__name__)


# ─────────────────────────────────────────────────────────────────
# Tier & Options
# ─────────────────────────────────────────────────────────────────

class ModelTier(Enum):
    TIER1 = "tier1"   # Gemini Flash / Claude Haiku  — cheap, fast (routing, compression, docs)
    TIER2 = "tier2"   # Gemini Pro   / Claude Sonnet — main generation tasks
    TIER3 = "tier3"   # Gemini Ultra / Claude Opus   — complex fallback only


# Edit model names HERE only — never in agent files
PROVIDER_CONFIG: dict[ModelTier, dict[str, str]] = {
    ModelTier.TIER1: {
        "gemini":    "gemini-2.0-flash",
        "anthropic": "claude-haiku-4-5-20251001",
    },
    ModelTier.TIER2: {
        "gemini":    "gemini-2.5-pro",
        "anthropic": "claude-sonnet-4-20250514",
    },
    ModelTier.TIER3: {
        "gemini":    "gemini-2.5-ultra",
        "anthropic": "claude-opus-4-6",
    },
}

MODEL_CONTEXT_LIMITS: dict[str, int] = {
    "gemini-2.0-flash":           1_000_000,
    "gemini-2.5-pro":             1_000_000,
    "gemini-2.5-ultra":           1_000_000,
    "claude-haiku-4-5-20251001":    200_000,
    "claude-sonnet-4-20250514":     200_000,
    "claude-opus-4-6":              200_000,
}

MAX_CONTEXT_FRACTION = 0.90     # reject requests that would exceed 90% of context window


@dataclass
class LLMOptions:
    tier: ModelTier = ModelTier.TIER2
    max_tokens: int = 4096
    temperature: float = 0.3
    json_mode: bool = False         # enforce JSON output; raises ValueError on non-JSON
    use_cache: bool = True          # Anthropic: add cache_control blocks to system prompt
    system_prompt: Optional[str] = None
    blueprint_context: Optional[str] = None  # second cache block (per-project blueprint JSON)


@dataclass
class LLMResponse:
    content: str
    model: str
    provider: str
    usage: dict = field(default_factory=dict)
    # usage keys: input_tokens, output_tokens, cache_read_tokens, cache_write_tokens


# ─────────────────────────────────────────────────────────────────
# Abstract interface
# ─────────────────────────────────────────────────────────────────

class ContextLimitExceededError(Exception):
    pass


class LLMProviderInterface(ABC):
    """Every agent calls this. Never import google.genai or anthropic directly in agents."""

    @abstractmethod
    async def complete(self, messages: list[dict], options: LLMOptions) -> LLMResponse:
        """Single completion — returns full response."""
        pass

    @abstractmethod
    async def complete_streaming(
        self, messages: list[dict], options: LLMOptions
    ) -> AsyncGenerator[str, None]:
        """Streaming completion — yields text chunks."""
        pass

    @abstractmethod
    def count_tokens(self, content: str) -> int:
        """Rough token count (4 chars ≈ 1 token heuristic when SDK not available)."""
        pass

    def _select_model(self, provider: str, tier: ModelTier) -> str:
        return PROVIDER_CONFIG[tier][provider]

    def _guard_context(self, model: str, messages: list[dict], options: LLMOptions) -> None:
        """Raise before sending if request would exceed 90 % of context window."""
        total = sum(self.count_tokens(str(m.get("content", ""))) for m in messages)
        if options.system_prompt:
            total += self.count_tokens(options.system_prompt)
        if options.blueprint_context:
            total += self.count_tokens(options.blueprint_context)
        limit = MODEL_CONTEXT_LIMITS.get(model, 200_000)
        if total > int(limit * MAX_CONTEXT_FRACTION):
            raise ContextLimitExceededError(
                f"Request would use ~{total} tokens, exceeds {int(limit * MAX_CONTEXT_FRACTION)} "
                f"({int(MAX_CONTEXT_FRACTION*100)}% of {model} limit). Compress context first."
            )

    def _validate_json_output(self, content: str) -> str:
        """If json_mode=True this is called — raises ValueError on invalid JSON."""
        try:
            json.loads(content)
            return content
        except json.JSONDecodeError as e:
            raise ValueError(
                f"LLM returned non-JSON output in json_mode. "
                f"Parse error: {e}. First 200 chars: {content[:200]}"
            ) from e


# ─────────────────────────────────────────────────────────────────
# Gemini Provider
# ─────────────────────────────────────────────────────────────────

class GeminiProvider(LLMProviderInterface):
    """
    Wraps google-genai async client.
    Caching: Gemini does not support prompt caching the same way Anthropic does,
    so use_cache is accepted but ignored for Gemini calls.
    """

    def __init__(self, api_key: str):
        from google.genai import Client
        self._client = Client(api_key=api_key)

    def count_tokens(self, content: str) -> int:
        # Rough heuristic: 4 chars ≈ 1 token
        return max(1, len(content) // 4)

    async def complete(self, messages: list[dict], options: LLMOptions) -> LLMResponse:
        from google.genai import types

        model_name = self._select_model("gemini", options.tier)
        self._guard_context(model_name, messages, options)

        # Build contents — only user/model turns (no system in content list)
        contents = [
            {"role": m["role"], "parts": [{"text": m["content"]}]}
            for m in messages
        ]

        config_kwargs: dict = {
            "temperature": options.temperature,
            "max_output_tokens": options.max_tokens,
        }
        if options.system_prompt:
            config_kwargs["system_instruction"] = options.system_prompt

        response = await self._client.aio.models.generate_content(
            model=model_name,
            contents=contents,
            config=types.GenerateContentConfig(**config_kwargs),
        )

        raw = str(response.text or "")
        if options.json_mode:
            # Strip markdown fences if model wrapped JSON
            import re
            raw = re.sub(r"^```(?:json)?\s*", "", raw.strip())
            raw = re.sub(r"\s*```$", "", raw)
            self._validate_json_output(raw)

        usage: dict = {}
        if response.usage_metadata:
            usage = {
                "input_tokens":  getattr(response.usage_metadata, "prompt_token_count", 0),
                "output_tokens": getattr(response.usage_metadata, "candidates_token_count", 0),
            }

        return LLMResponse(content=raw, model=model_name, provider="gemini", usage=usage)

    async def complete_streaming(
        self, messages: list[dict], options: LLMOptions
    ) -> AsyncGenerator[str, None]:
        from google.genai import types

        model_name = self._select_model("gemini", options.tier)
        contents = [{"role": m["role"], "parts": [{"text": m["content"]}]} for m in messages]
        config_kwargs: dict = {"temperature": options.temperature}
        if options.system_prompt:
            config_kwargs["system_instruction"] = options.system_prompt

        async for chunk in await self._client.aio.models.generate_content_stream(
            model=model_name,
            contents=contents,
            config=types.GenerateContentConfig(**config_kwargs),
        ):
            if chunk.text:
                yield chunk.text


# ─────────────────────────────────────────────────────────────────
# Anthropic Provider
# ─────────────────────────────────────────────────────────────────

class AnthropicProvider(LLMProviderInterface):
    """
    Wraps anthropic async client with prompt caching.
    Cache hit = 10% of normal input token price.
    Target hit rates: system_prompt 95-99%, blueprint_context 85-95%.
    """

    def __init__(self, api_key: str):
        from anthropic import AsyncAnthropic
        self._client = AsyncAnthropic(api_key=api_key)

    def count_tokens(self, content: str) -> int:
        return max(1, len(content) // 4)

    def _build_system_blocks(self, options: LLMOptions) -> list[dict] | str:
        """Build system prompt with cache_control blocks when use_cache=True."""
        if not options.use_cache:
            return options.system_prompt or ""

        blocks: list[dict] = []
        if options.system_prompt:
            blocks.append({
                "type": "text",
                "text": options.system_prompt,
                "cache_control": {"type": "ephemeral"},  # ~8K token system doc — 95-99% hit rate
            })
        if options.blueprint_context:
            blocks.append({
                "type": "text",
                "text": options.blueprint_context,
                "cache_control": {"type": "ephemeral"},  # per-project blueprint — 85-95% hit rate
            })
        return blocks if blocks else (options.system_prompt or "")

    async def complete(self, messages: list[dict], options: LLMOptions) -> LLMResponse:
        model_name = self._select_model("anthropic", options.tier)
        self._guard_context(model_name, messages, options)

        system = self._build_system_blocks(options)

        kwargs: dict = {
            "model":      model_name,
            "max_tokens": options.max_tokens,
            "messages":   messages,
        }
        if system:
            kwargs["system"] = system

        response = await self._client.messages.create(**kwargs)

        raw = response.content[0].text if response.content else ""
        if options.json_mode:
            import re
            raw = re.sub(r"^```(?:json)?\s*", "", raw.strip())
            raw = re.sub(r"\s*```$", "", raw)
            self._validate_json_output(raw)

        usage = {
            "input_tokens":       response.usage.input_tokens,
            "output_tokens":      response.usage.output_tokens,
            "cache_read_tokens":  getattr(response.usage, "cache_read_input_tokens", 0),
            "cache_write_tokens": getattr(response.usage, "cache_creation_input_tokens", 0),
        }

        return LLMResponse(content=raw, model=model_name, provider="anthropic", usage=usage)

    async def complete_streaming(
        self, messages: list[dict], options: LLMOptions
    ) -> AsyncGenerator[str, None]:
        model_name = self._select_model("anthropic", options.tier)
        system = self._build_system_blocks(options)
        kwargs: dict = {"model": model_name, "max_tokens": options.max_tokens, "messages": messages}
        if system:
            kwargs["system"] = system

        async with self._client.messages.stream(**kwargs) as stream:
            async for text in stream.text_stream:
                yield text


# ─────────────────────────────────────────────────────────────────
# Factory — returns the right provider based on LLM_PROVIDER env var
# ─────────────────────────────────────────────────────────────────

def get_llm_provider() -> LLMProviderInterface:
    from app.core.config import LLM_PROVIDER, GEMINI_API_KEY, ANTHROPIC_API_KEY

    if LLM_PROVIDER == "anthropic":
        if not ANTHROPIC_API_KEY:
            raise RuntimeError("ANTHROPIC_API_KEY is not set in .env")
        log.info("LLM provider: Anthropic (prompt caching enabled)")
        return AnthropicProvider(api_key=ANTHROPIC_API_KEY)

    try:
        # Default: Gemini
        if not GEMINI_API_KEY:
            raise RuntimeError("GEMINI_API_KEY is not set in .env")
        log.info("LLM provider: Gemini")
        return GeminiProvider(api_key=GEMINI_API_KEY)
    except:
        print("gemini key is not available")
        

# Singleton — import this in agents
llm_provider: LLMProviderInterface = get_llm_provider()
