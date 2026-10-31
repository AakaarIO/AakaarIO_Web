# app/ace/adapters.py
# Turn each provider's usage report into ACE's token categories.
#
#   Gemini      usage_metadata.prompt_token_count includes cached_content_token_count;
#               output = candidates_token_count + thoughts_token_count (thinking is billed as output)
#   OpenRouter  usage.prompt_tokens (incl. prompt_tokens_details.cached_tokens),
#               usage.completion_tokens (incl. reasoning)
#
# When a provider returns no usage, the caller's estimate is recorded and marked
# ESTIMATED — never presented as provider-confirmed.

from __future__ import annotations

import asyncio
from datetime import datetime
from typing import Any, Optional

from .metering import ESTIMATED, FAILED, NONE, PROVIDER, SUCCEEDED, UNCERTAIN, estimate_tokens, record_invocation


def _int(x: Any) -> int:
    try:
        return max(0, int(x or 0))
    except (TypeError, ValueError):
        return 0


def gemini_usage(meta: Any, prompt_text: str = "", output_text: str = "") -> tuple[int, int, int, str]:
    """(fresh input, cached input, output, source) from a Gemini usage_metadata."""
    if meta is not None and getattr(meta, "prompt_token_count", None) is not None:
        prompt = _int(getattr(meta, "prompt_token_count", 0))
        cached = min(prompt, _int(getattr(meta, "cached_content_token_count", 0)))
        out = _int(getattr(meta, "candidates_token_count", 0)) + _int(getattr(meta, "thoughts_token_count", 0))
        return prompt - cached, cached, out, PROVIDER
    return estimate_tokens(prompt_text), 0, estimate_tokens(output_text), ESTIMATED


def openrouter_usage(usage: Optional[dict], prompt_text: str = "", output_text: str = "") -> tuple[int, int, int, str]:
    if isinstance(usage, dict) and usage.get("prompt_tokens") is not None:
        prompt = _int(usage.get("prompt_tokens"))
        cached = min(prompt, _int((usage.get("prompt_tokens_details") or {}).get("cached_tokens")))
        return prompt - cached, cached, _int(usage.get("completion_tokens")), PROVIDER
    return estimate_tokens(prompt_text), 0, estimate_tokens(output_text), ESTIMATED


def is_uncertain(err: BaseException) -> bool:
    """A timeout means the provider may have processed (and billed) the call."""
    if isinstance(err, (asyncio.TimeoutError, TimeoutError)):
        return True
    name = type(err).__name__.lower()
    text = str(err).lower()
    return "timeout" in name or "timed out" in text or "deadline" in text


def report_success(provider: str, model: str, agent: str, fresh: int, cached: int, out: int, source: str,
                   *, request_id: Optional[str] = None, started_at: Optional[datetime] = None) -> None:
    record_invocation(provider=provider, model=model, agent=agent, fresh_input_tokens=fresh, cached_input_tokens=cached,
                      output_tokens=out, usage_source=source, status=SUCCEEDED, provider_request_id=request_id,
                      started_at=started_at)


def report_failure(provider: str, model: str, agent: str, err: BaseException, *, started_at: Optional[datetime] = None) -> None:
    record_invocation(provider=provider, model=model, agent=agent, usage_source=NONE,
                      status=UNCERTAIN if is_uncertain(err) else FAILED, error=f"{type(err).__name__}: {err}",
                      started_at=started_at)


def report_openrouter(model: str, agent: str, prompt_text: str, *, response: Any = None, error: Optional[BaseException] = None,
                      started_at: Optional[datetime] = None) -> None:
    """One OpenRouter chat call: the httpx response (any status) or the exception it raised."""
    if error is not None:
        report_failure("openrouter", model, agent, error, started_at=started_at)
        return
    if response is None or response.status_code >= 400:
        record_invocation(provider="openrouter", model=model, agent=agent, usage_source=NONE, status=FAILED,
                          error=f"HTTP {getattr(response, 'status_code', '?')}", started_at=started_at)
        return
    try:
        body = response.json()
    except ValueError:
        body = {}
    text = ""
    try:
        text = body["choices"][0]["message"].get("content") or ""
    except (KeyError, IndexError, TypeError):
        pass
    fresh, cached, out, source = openrouter_usage(body.get("usage") if isinstance(body, dict) else None, prompt_text, text)
    report_success("openrouter", str(body.get("model") or model) if isinstance(body, dict) else model, agent, fresh, cached, out,
                   source, request_id=body.get("id") if isinstance(body, dict) else None, started_at=started_at)
