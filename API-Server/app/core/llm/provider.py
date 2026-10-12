# app/core/llm/provider.py
# The single interface every agent uses to reach an LLM.
# No agent or sub-module may call the Gemini SDK directly.
#
# Provides: model tiering, token guard, exponential backoff on rate limits,
# structured (JSON) output parsing with retry, and per-agent cost tracking.

import asyncio
import json
import re
import logging
from collections import deque
from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Callable, Awaitable

from app.core.config import GEMINI_API_KEY

log = logging.getLogger("aakaario.llm")


class ModelTier(str, Enum):
    """Cheap / mid / premium. Route simple work to CHEAP to control spend."""
    CHEAP = "cheap"
    MID = "mid"
    PREMIUM = "premium"


# Gemini model IDs per tier. Swap here, not at call sites.
#
# Google retires model versions: the 2.5 family this originally pinned now
# returns 404 "no longer available to new users". Prefer the floating
# "-latest" aliases so a retirement does not break the pipeline; pin a version
# only where an alias is unreliable.
TIER_MODELS: dict[ModelTier, str] = {
    ModelTier.CHEAP: "gemini-flash-lite-latest",
    # The full flash models are the natural choice here, but on a free-tier key
    # gemini-3.8-flash is capped at 5 requests/minute and gemini-flash-latest
    # returns 503 under load — a single pipeline run exhausts both. flash-lite
    # has far more headroom. Override with GEMINI_MODEL_MID on a paid key.
    ModelTier.MID: "gemini-flash-lite-latest",
    # Pro is quota-limited on free-tier keys (429 RESOURCE_EXHAUSTED).
    # Nothing routes here by default.
    ModelTier.PREMIUM: "gemini-pro-latest",
}

# Env override, so a retirement can be worked around without a code change.
import os as _os

for _tier, _env in (
    (ModelTier.CHEAP, "GEMINI_MODEL_CHEAP"),
    (ModelTier.MID, "GEMINI_MODEL_MID"),
    (ModelTier.PREMIUM, "GEMINI_MODEL_PREMIUM"),
):
    _override = _os.getenv(_env)
    if _override:
        TIER_MODELS[_tier] = _override.strip()

# Conservative context ceilings; we reject before dispatch at 90% of these.
TIER_CONTEXT_LIMIT: dict[ModelTier, int] = {
    ModelTier.CHEAP: 1_000_000,
    ModelTier.MID: 1_000_000,
    ModelTier.PREMIUM: 2_000_000,
}

MAX_RETRIES = 4
BASE_BACKOFF_SECONDS = 2


class LLMError(RuntimeError):
    """Raised when a call cannot be completed after all retries."""


class TokenBudgetExceeded(LLMError):
    """Raised before dispatch when the prompt is too large for the model."""


class StructuredOutputError(LLMError):
    """Raised when the model will not return parseable JSON."""


@dataclass
class LLMResponse:
    text: str
    model: str
    tier: ModelTier
    input_tokens: int
    output_tokens: int
    attempts: int


@dataclass
class CostTracker:
    """
    Per-call usage. The durable record is the llm.usage integration event
    (IP-50 / P5), written to the outbox and attributed to the calling user;
    the relay rolls those up per user per minute before they reach Orion.
    The in-memory window is bounded (it used to grow forever) and is only a
    local debugging aid.
    """
    calls: deque = field(default_factory=lambda: deque(maxlen=10_000))

    def record(self, *, agent: str, model: str, input_tokens: int, output_tokens: int) -> None:
        call = {
            "agent": agent,
            "model": model,
            "input_tokens": input_tokens,
            "output_tokens": output_tokens,
        }
        self.calls.append(call)

        from app.core.context import current_project_id, current_user_id

        uid = current_user_id.get()
        if uid:
            from app.services.outbox import emit_standalone

            emit_standalone("llm.usage", tenant_key=uid, subject=("user", uid),
                            payload={**call, "project_id": current_project_id.get()})

    def totals(self) -> dict:
        return {
            "calls": len(self.calls),
            "input_tokens": sum(c["input_tokens"] for c in self.calls),
            "output_tokens": sum(c["output_tokens"] for c in self.calls),
        }


cost_tracker = CostTracker()


def estimate_tokens(text: str) -> int:
    """~4 chars per token. Good enough for a pre-dispatch budget guard."""
    return max(1, len(text or "") // 4)


def _is_rate_limit(err: Exception) -> bool:
    msg = str(err).lower()
    return "429" in msg or "rate" in msg or "quota" in msg or "resource_exhausted" in msg


def _is_transient(err: Exception) -> bool:
    msg = str(err).lower()
    return (
        _is_rate_limit(err)
        or "503" in msg
        or "500" in msg
        or "unavailable" in msg
        or "deadline" in msg
        or "timeout" in msg
    )


def extract_json(raw: str) -> Any:
    """
    Pull a JSON value out of a model response that may be fenced, prefixed with
    prose, or both. Raises StructuredOutputError if nothing parses.
    """
    if raw is None:
        raise StructuredOutputError("empty response")

    text = raw.strip()

    # Prefer a fenced block when present.
    fence = re.search(r"```(?:json|JSON)?\s*(.*?)```", text, re.DOTALL)
    if fence:
        text = fence.group(1).strip()

    try:
        return json.loads(text)
    except json.JSONDecodeError:
        pass

    # Fall back to the outermost {...} or [...] span.
    for opener, closer in (("{", "}"), ("[", "]")):
        start, end = text.find(opener), text.rfind(closer)
        if start != -1 and end > start:
            try:
                return json.loads(text[start:end + 1])
            except json.JSONDecodeError:
                continue

    raise StructuredOutputError(f"no parseable JSON in response: {text[:200]}")


class LLMProviderInterface:
    """
    Every LLM call in the pipeline goes through .complete() or .complete_json().

    The SDK client is constructed lazily so importing this module never requires
    a configured API key — that keeps unit tests and CI runnable offline.
    """

    def __init__(self, api_key: str | None = None):
        self._api_key = api_key or GEMINI_API_KEY
        self._client = None

    def _get_client(self):
        if self._client is None:
            from google.genai import Client  # imported lazily on first real call
            if not self._api_key or self._api_key == "None":
                raise LLMError("GEMINI_API_KEY is not configured")
            self._client = Client(api_key=self._api_key)
        return self._client

    async def complete(
        self,
        prompt: str,
        *,
        tier: ModelTier = ModelTier.MID,
        system_instruction: str | None = None,
        temperature: float = 0.4,
        agent: str = "unknown",
    ) -> LLMResponse:
        """Single completion with a token guard and exponential backoff."""
        from google.genai import types

        input_tokens = estimate_tokens(prompt) + estimate_tokens(system_instruction or "")
        limit = TIER_CONTEXT_LIMIT[tier]
        if input_tokens > limit * 0.9:
            raise TokenBudgetExceeded(
                f"prompt is ~{input_tokens} tokens, over 90% of the {tier.value} limit ({limit})"
            )

        model = TIER_MODELS[tier]
        config_kwargs: dict[str, Any] = {"temperature": temperature}
        if system_instruction:
            config_kwargs["system_instruction"] = system_instruction

        last_err: Exception | None = None

        for attempt in range(MAX_RETRIES):
            try:
                response = await self._get_client().aio.models.generate_content(
                    model=model,
                    contents=prompt,
                    config=types.GenerateContentConfig(**config_kwargs),
                )
                text = str(response.text or "")
                output_tokens = estimate_tokens(text)
                cost_tracker.record(
                    agent=agent, model=model,
                    input_tokens=input_tokens, output_tokens=output_tokens,
                )
                return LLMResponse(
                    text=text, model=model, tier=tier,
                    input_tokens=input_tokens, output_tokens=output_tokens,
                    attempts=attempt + 1,
                )
            except Exception as e:  # noqa: BLE001 - we classify then re-raise
                last_err = e
                if _is_transient(e) and attempt < MAX_RETRIES - 1:
                    wait = BASE_BACKOFF_SECONDS * (2 ** attempt)
                    log.warning("llm transient error (attempt %s), waiting %ss: %s",
                                attempt + 1, wait, e)
                    await asyncio.sleep(wait)
                    continue
                raise LLMError(f"{agent}: LLM call failed after {attempt + 1} attempt(s): {e}") from e

        raise LLMError(f"{agent}: exhausted retries: {last_err}")

    async def complete_json(
        self,
        prompt: str,
        *,
        tier: ModelTier = ModelTier.MID,
        system_instruction: str | None = None,
        temperature: float = 0.2,
        agent: str = "unknown",
        validator: Callable[[Any], Any] | None = None,
        max_parse_retries: int = 1,
    ) -> Any:
        """
        Completion that MUST return JSON. On unparseable output it re-prompts
        once with a stricter instruction before giving up.

        `validator` may raise to reject a structurally valid but semantically
        wrong payload; that also triggers the retry.
        """
        attempt_prompt = prompt
        last_err: Exception | None = None

        for parse_attempt in range(max_parse_retries + 1):
            response = await self.complete(
                attempt_prompt, tier=tier, system_instruction=system_instruction,
                temperature=temperature, agent=agent,
            )
            try:
                parsed = extract_json(response.text)
                return validator(parsed) if validator else parsed
            except Exception as e:  # noqa: BLE001
                last_err = e
                log.warning("%s: structured parse failed (attempt %s): %s",
                            agent, parse_attempt + 1, e)
                attempt_prompt = (
                    f"{prompt}\n\n"
                    "YOUR PREVIOUS RESPONSE WAS REJECTED. "
                    f"Reason: {e}\n"
                    "Return ONLY valid JSON. No prose, no markdown fences, no commentary."
                )

        raise StructuredOutputError(f"{agent}: could not obtain valid JSON: {last_err}")


# Module-level singleton used across agents.
llm = LLMProviderInterface()
