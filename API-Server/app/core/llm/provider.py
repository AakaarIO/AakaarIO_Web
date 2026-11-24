# app/core/llm/provider.py
# The single interface every agent uses to reach an LLM.
# No agent or sub-module may call the Gemini SDK directly.
#
# Provides: model tiering, token guard, exponential backoff on rate limits,
# structured (JSON) output parsing with retry, and per-agent cost tracking.

import asyncio
import contextlib
import json
import re
import logging
from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Callable, Awaitable

from app.core.config import GEMINI_API_KEY
from app.core.llm.prompt_cache import prompt_cache, split_static_prefix
from app.utils.prompt_safety import apply_output_guardrail, ensure_user_request_wrapped

from app.ace import adapters as ace_adapters  # noqa: E402 - usage metering (app/ace)
from app.ace.models import now as _ace_now  # noqa: E402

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
    cached_tokens: int = 0


@dataclass
class CostTracker:
    """In-memory per-agent usage tally. Swap for Prometheus in production."""
    calls: list[dict] = field(default_factory=list)

    def record(
        self,
        *,
        agent: str,
        model: str,
        input_tokens: int,
        output_tokens: int,
        cached_tokens: int = 0,
    ) -> None:
        self.calls.append({
            "agent": agent,
            "model": model,
            "input_tokens": input_tokens,
            "output_tokens": output_tokens,
            "cached_tokens": cached_tokens,
        })

    def totals(self) -> dict:
        return {
            "calls": len(self.calls),
            "input_tokens": sum(c["input_tokens"] for c in self.calls),
            "output_tokens": sum(c["output_tokens"] for c in self.calls),
            "cached_tokens": sum(c.get("cached_tokens", 0) for c in self.calls),
        }


cost_tracker = CostTracker()


def estimate_tokens(text: str) -> int:
    """~4 chars per token. Good enough for a pre-dispatch budget guard."""
    return max(1, len(text or "") // 4)


def _is_rate_limit(err: Exception) -> bool:
    msg = str(err).lower()
    return "429" in msg or "rate" in msg or "quota" in msg or "resource_exhausted" in msg


def _is_cache_error(err: Exception) -> bool:
    msg = str(err).lower()
    return "cachedcontent" in msg or "cached content" in msg or "cached_content" in msg or "cache" in msg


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

    def _guard_budget(self, prompt: str, system_instruction: str | None, tier: ModelTier) -> tuple[str, int]:
        """Fence a raw user-request block, then reject an oversized prompt."""
        guarded = ensure_user_request_wrapped(prompt)
        input_tokens = estimate_tokens(guarded) + estimate_tokens(system_instruction or "")
        limit = TIER_CONTEXT_LIMIT[tier]
        if input_tokens > limit * 0.9:
            raise TokenBudgetExceeded(
                f"prompt is ~{input_tokens} tokens, over 90% of the {tier.value} limit ({limit})"
            )
        return guarded, input_tokens

    async def _prepare_call(
        self,
        client: Any,
        model: str,
        prompt: str,
        system_instruction: str | None,
    ) -> tuple[str, str | None, str | None]:
        """
        Return (contents, system_instruction, cache_name).

        A cache hit moves the stable prefix into the cached content and sends
        only the dynamic suffix. Any cache miss returns the original prompt
        and system instruction unchanged.
        """
        prefix, suffix = split_static_prefix(prompt)
        cache_name = await prompt_cache.get_or_create(
            client,
            model,
            system_instruction=system_instruction,
            prefix=prefix,
        )
        if not cache_name:
            return prompt, system_instruction, None
        # The cache already holds the system instruction and the static prefix.
        contents = suffix if prefix else prompt
        return contents, None, cache_name

    def _config(self, temperature: float, system_instruction: str | None, cache_name: str | None):
        from google.genai import types

        config_kwargs: dict[str, Any] = {"temperature": temperature}
        if cache_name:
            config_kwargs["cached_content"] = cache_name
        elif system_instruction:
            config_kwargs["system_instruction"] = system_instruction
        return types.GenerateContentConfig(**config_kwargs)

    @staticmethod
    def _cached_tokens(response: Any) -> int:
        meta = getattr(response, "usage_metadata", None)
        if meta is None:
            return 0
        value = getattr(meta, "cached_content_token_count", None)
        return int(value or 0)

    async def complete(
        self,
        prompt: str,
        *,
        tier: ModelTier = ModelTier.MID,
        system_instruction: str | None = None,
        temperature: float = 0.4,
        agent: str = "unknown",
    ) -> LLMResponse:
        """Single completion with a token guard, prompt cache and backoff."""
        prompt, input_tokens = self._guard_budget(prompt, system_instruction, tier)
        model = TIER_MODELS[tier]
        client = self._get_client()
        contents, sys_inst, cache_name = await self._prepare_call(
            client, model, prompt, system_instruction,
        )

        last_err: Exception | None = None
        cache_fallback_used = False

        for attempt in range(MAX_RETRIES):
            started = _ace_now()
            try:
                response = await client.aio.models.generate_content(
                    model=model,
                    contents=contents,
                    config=self._config(temperature, sys_inst, cache_name),
                )
                raw = str(response.text or "")
                text = apply_output_guardrail(raw)
                output_tokens = estimate_tokens(text)
                cached_tokens = self._cached_tokens(response)
                # ACE: the provider's own usage report (estimates only when it has none).
                fresh, cached, out, source = ace_adapters.gemini_usage(getattr(response, "usage_metadata", None), prompt, raw)
                ace_adapters.report_success("google", model, agent, fresh, cached, out, source,
                                            request_id=getattr(response, "response_id", None), started_at=started)
                cost_tracker.record(
                    agent=agent, model=model,
                    input_tokens=input_tokens, output_tokens=output_tokens,
                    cached_tokens=cached_tokens,
                )
                return LLMResponse(
                    text=text, model=model, tier=tier,
                    input_tokens=input_tokens, output_tokens=output_tokens,
                    attempts=attempt + 1, cached_tokens=cached_tokens,
                )
            except Exception as e:  # noqa: BLE001 - we classify then re-raise
                last_err = e
                ace_adapters.report_failure("google", model, agent, e, started_at=started)
                if cache_name and not cache_fallback_used and _is_cache_error(e):
                    prompt_cache.drop_name(cache_name)
                    contents, sys_inst, cache_name = prompt, system_instruction, None
                    cache_fallback_used = True
                    log.info("prompt cache unusable, retrying with the original prompt: %s", e)
                    continue
                if _is_transient(e) and attempt < MAX_RETRIES - 1:
                    wait = BASE_BACKOFF_SECONDS * (2 ** attempt)
                    log.warning("llm transient error (attempt %s), waiting %ss: %s",
                                attempt + 1, wait, e)
                    await asyncio.sleep(wait)
                    continue
                raise LLMError(f"{agent}: LLM call failed after {attempt + 1} attempt(s): {e}") from e

        raise LLMError(f"{agent}: exhausted retries: {last_err}")

    async def stream(
        self,
        prompt: str,
        *,
        tier: ModelTier = ModelTier.MID,
        system_instruction: str | None = None,
        temperature: float = 0.7,
        agent: str = "unknown",
    ):
        """
        Stream text chunks. Uses the same budget guard, user-request fence
        and prompt cache as complete(). Chunks are rejoined with a small
        overlap so a credential split across two chunks is still redacted.
        The concatenated text matches the uncached stream when nothing is redacted.
        """
        prompt, input_tokens = self._guard_budget(prompt, system_instruction, tier)
        model = TIER_MODELS[tier]
        client = self._get_client()
        contents, sys_inst, cache_name = await self._prepare_call(
            client, model, prompt, system_instruction,
        )

        async def _open(contents_, sys_inst_, cache_name_):
            return await client.aio.models.generate_content_stream(
                model=model,
                contents=contents_,
                config=self._config(temperature, sys_inst_, cache_name_),
            )

        try:
            chunks = await _open(contents, sys_inst, cache_name)
        except Exception as e:  # noqa: BLE001
            if not cache_name:
                raise LLMError(f"{agent}: LLM stream failed: {e}") from e
            prompt_cache.drop_name(cache_name)
            log.info("prompt cache unusable for stream, sending the original prompt: %s", e)
            try:
                chunks = await _open(prompt, system_instruction, None)
            except Exception as err:  # noqa: BLE001
                raise LLMError(f"{agent}: LLM stream failed: {err}") from err

        carry = ""
        emitted: list[str] = []
        last_meta = None
        started = _ace_now()
        failure: BaseException | None = None
        try:
            async for chunk in chunks:
                last_meta = getattr(chunk, "usage_metadata", None) or last_meta
                piece = getattr(chunk, "text", None) or ""
                if not piece:
                    continue
                combined = carry + piece
                if len(combined) > 200:
                    emit, carry = combined[:-200], combined[-200:]
                    safe = apply_output_guardrail(emit)
                    if safe:
                        emitted.append(safe)
                        yield safe
                else:
                    carry = combined
            tail = apply_output_guardrail(carry)
            if tail:
                emitted.append(tail)
                yield tail
        except BaseException as e:  # noqa: BLE001 - recorded, then re-raised
            failure = e
            raise
        finally:
            text = "".join(emitted)
            cost_tracker.record(
                agent=agent, model=model,
                input_tokens=input_tokens, output_tokens=estimate_tokens(text),
            )
            # ACE: a stream the client abandoned still consumed what was generated.
            if failure is not None and not text and not isinstance(failure, GeneratorExit):
                ace_adapters.report_failure("google", model, agent, failure, started_at=started)
            else:
                fresh, cached, out, source = ace_adapters.gemini_usage(last_meta, prompt, text + carry)
                ace_adapters.report_success("google", model, agent, fresh, cached, out, source, started_at=started)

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

        from app.ace.metering import internal_retry

        for parse_attempt in range(max_parse_retries + 1):
            # A re-prompt after our own parse/validation rejected the answer is an
            # internal retry: recorded, absorbed by AakaarIO, not billed.
            ctx = internal_retry("output_format") if parse_attempt else contextlib.nullcontext()
            with ctx:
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
