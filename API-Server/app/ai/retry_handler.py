"""
Retry handler for LLM API calls.
- Exponential backoff + jitter for 429 / 503 / 500
- Circuit breaker: 5 failures in 60s → provider marked DEGRADED for 5 min
- Never retries 400 / 401 / 403 — these are code bugs, not transient errors
"""
from __future__ import annotations

import asyncio
import logging
import random
import time
from collections import deque
from functools import wraps
from typing import Callable

log = logging.getLogger(__name__)


# ─────────────────────────────────────────────────────────────────
# Simple in-process circuit breaker
# ─────────────────────────────────────────────────────────────────

class CircuitBreaker:
    """
    Per-provider circuit breaker.
    After `failure_threshold` errors within `window_seconds`,
    the provider is DEGRADED and all calls raise immediately for `recovery_seconds`.
    """

    def __init__(
        self,
        failure_threshold: int = 5,
        window_seconds: float = 60.0,
        recovery_seconds: float = 300.0,
    ):
        self.failure_threshold = failure_threshold
        self.window_seconds = window_seconds
        self.recovery_seconds = recovery_seconds
        # Ring buffer of recent failure timestamps per provider
        self._failures: dict[str, deque[float]] = {}
        self._degraded_until: dict[str, float] = {}

    def record_failure(self, provider: str) -> None:
        now = time.monotonic()
        if provider not in self._failures:
            self._failures[provider] = deque()

        buf = self._failures[provider]
        buf.append(now)
        # Evict timestamps older than the window
        while buf and buf[0] < now - self.window_seconds:
            buf.popleft()

        if len(buf) >= self.failure_threshold:
            self._degraded_until[provider] = now + self.recovery_seconds
            log.warning(
                f"[CircuitBreaker] Provider '{provider}' DEGRADED for "
                f"{self.recovery_seconds}s after {self.failure_threshold} failures."
            )

    def is_degraded(self, provider: str) -> bool:
        until = self._degraded_until.get(provider)
        if until is None:
            return False
        if time.monotonic() >= until:
            # Recovery window passed — reset
            self._degraded_until.pop(provider, None)
            self._failures.pop(provider, None)
            log.info(f"[CircuitBreaker] Provider '{provider}' recovered.")
            return False
        return True


# Module-level singleton — shared across all providers in this process
_circuit_breaker = CircuitBreaker()


class ProviderDegradedError(Exception):
    """Raised immediately when circuit breaker is OPEN (provider degraded)."""
    pass


class FallbackProviderError(Exception):
    """Raised after repeated 503s — caller should switch to fallback provider."""
    pass


# ─────────────────────────────────────────────────────────────────
# Retry decorator
# ─────────────────────────────────────────────────────────────────

def llm_retry(max_attempts: int = 5, provider_name: str = "unknown"):
    """
    Decorator for LLM API calls.

    Handles:
      - 429 RateLimitError    → exponential backoff + jitter (respects Retry-After when available)
      - 503 ServiceUnavailable → after 2 consecutive 503s, raises FallbackProviderError
      - 500 InternalServerError → up to max_attempts, then re-raises
      - 400 / 401 / 403       → raises IMMEDIATELY (these are code bugs, not transient)

    Usage:
        @llm_retry(max_attempts=5, provider_name="gemini")
        async def my_llm_call(...):
            ...
    """
    def decorator(func: Callable):
        @wraps(func)
        async def wrapper(*args, **kwargs):
            # Check circuit breaker before first attempt
            if _circuit_breaker.is_degraded(provider_name):
                raise ProviderDegradedError(
                    f"Provider '{provider_name}' is currently DEGRADED. "
                    f"Try again in a few minutes or switch LLM_PROVIDER in .env."
                )

            consecutive_503 = 0
            last_error: Exception | None = None

            for attempt in range(max_attempts):
                try:
                    return await func(*args, **kwargs)

                except Exception as exc:
                    exc_type = type(exc).__name__
                    status = _extract_status_code(exc)

                    # ── Non-retriable errors → raise immediately ──────────
                    if status in (400, 401, 403):
                        log.error(
                            f"[llm_retry] Non-retriable {status} from '{provider_name}': {exc}. "
                            f"This is a code bug — fix the prompt or API key."
                        )
                        raise

                    # ── Rate limit (429) ──────────────────────────────────
                    if status == 429:
                        retry_after = _extract_retry_after(exc)
                        wait = retry_after if retry_after else _backoff(attempt)
                        log.warning(
                            f"[llm_retry] 429 from '{provider_name}' — "
                            f"attempt {attempt+1}/{max_attempts}, waiting {wait:.1f}s"
                        )
                        _circuit_breaker.record_failure(provider_name)
                        await asyncio.sleep(wait)
                        last_error = exc
                        continue

                    # ── Service unavailable (503) ─────────────────────────
                    if status == 503:
                        consecutive_503 += 1
                        _circuit_breaker.record_failure(provider_name)
                        if consecutive_503 >= 2:
                            raise FallbackProviderError(
                                f"Provider '{provider_name}' returned two consecutive 503s. "
                                f"Switch to fallback provider."
                            ) from exc
                        wait = _backoff(attempt)
                        log.warning(f"[llm_retry] 503 from '{provider_name}', waiting {wait:.1f}s")
                        await asyncio.sleep(wait)
                        last_error = exc
                        continue

                    # ── Server error (500) ────────────────────────────────
                    if status == 500 or status is None:
                        _circuit_breaker.record_failure(provider_name)
                        if attempt >= max_attempts - 1:
                            raise
                        wait = _backoff(attempt)
                        log.warning(
                            f"[llm_retry] {exc_type} from '{provider_name}' — "
                            f"attempt {attempt+1}/{max_attempts}, waiting {wait:.1f}s"
                        )
                        await asyncio.sleep(wait)
                        last_error = exc
                        continue

                    # Unknown error — do not retry
                    raise

            if last_error:
                raise last_error
            raise RuntimeError(f"llm_retry: exhausted {max_attempts} attempts")

        return wrapper
    return decorator


# ─────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────

def _backoff(attempt: int, base: float = 2.0, max_wait: float = 60.0) -> float:
    """Full jitter exponential backoff: random(0, min(max_wait, base^attempt))."""
    return random.uniform(0, min(max_wait, base ** attempt))


def _extract_status_code(exc: Exception) -> int | None:
    """Try to pull an HTTP status code out of common SDK exceptions."""
    for attr in ("status_code", "status", "code", "http_status"):
        val = getattr(exc, attr, None)
        if isinstance(val, int):
            return val
    # anthropic puts it here
    if hasattr(exc, "response") and hasattr(exc.response, "status_code"):
        return exc.response.status_code
    return None


def _extract_retry_after(exc: Exception) -> float | None:
    """Extract Retry-After header value if present in the exception."""
    headers = getattr(exc, "response", None)
    if headers and hasattr(headers, "headers"):
        ra = headers.headers.get("retry-after") or headers.headers.get("Retry-After")
        try:
            return float(ra)
        except (TypeError, ValueError):
            pass
    return None
