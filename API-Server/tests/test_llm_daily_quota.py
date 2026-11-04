"""A daily-quota error must stop at once, not be retried (security review T6-6).

Covers both providers: Gemini and OpenRouter. Per-minute limits still retry.
Run from the API-Server folder:  python -m pytest tests/test_llm_daily_quota.py -q
"""
import asyncio

import pytest

import utils.llm_provider as llm

GEMINI_DAILY = ("429 RESOURCE_EXHAUSTED. Quota exceeded: Generate content requests per day "
                "limit exceeded on Free Tier. quotaId GenerateRequestsPerDayPerProjectPerModel-FreeTier")
GEMINI_PER_MINUTE = "429 RESOURCE_EXHAUSTED. Too many requests per minute, retry shortly."
OPENROUTER_DAILY = '{"error":{"message":"Rate limit exceeded: free-models-per-day","code":429}}'
OPENROUTER_PER_MINUTE = '{"error":{"message":"Rate limit exceeded: too many requests","code":429}}'


@pytest.fixture(autouse=True)
def quiet(monkeypatch):
    """No metering and no real waiting. monkeypatch puts everything back after each test."""
    async def no_wait(_seconds):
        return None
    monkeypatch.setattr(llm.asyncio, "sleep", no_wait)
    monkeypatch.setattr(llm.ace_adapters, "report_failure", lambda *a, **k: None)
    monkeypatch.setattr(llm.ace_adapters, "report_openrouter", lambda *a, **k: None)


def _run(provider, message):
    calls = {"n": 0}
    if provider == "gemini":
        class Models:
            async def generate_content(self, **kwargs):
                calls["n"] += 1
                raise Exception(message)
        p = llm.LLMProviderInterface.__new__(llm.LLMProviderInterface)
        p.provider, p.model = "gemini", "test-model"
        p.client = type("C", (), {"aio": type("A", (), {"models": Models()})()})()
    else:
        class Resp:
            status_code, text = 429, message
        class Client:
            def __init__(self, *a, **k): pass
            async def __aenter__(self): return self
            async def __aexit__(self, *a): return False
            async def post(self, *a, **k):
                calls["n"] += 1
                return Resp()
        llm.httpx.AsyncClient = Client  # restored below by the caller's monkeypatch
        p = llm.LLMProviderInterface.__new__(llm.LLMProviderInterface)
        p.provider, p.model, p.client = "openrouter", "test-model", None
    try:
        asyncio.run(p.generate("hello"))
    except Exception as exc:  # noqa: BLE001
        return calls["n"], str(exc)
    return calls["n"], ""


@pytest.fixture(autouse=True)
def restore_httpx(monkeypatch):
    monkeypatch.setattr(llm.httpx, "AsyncClient", llm.httpx.AsyncClient)


def test_gemini_daily_quota_is_not_retried():
    calls, message = _run("gemini", GEMINI_DAILY)
    assert calls == 1 and "daily" in message.lower()


def test_gemini_per_minute_limit_is_still_retried():
    calls, _ = _run("gemini", GEMINI_PER_MINUTE)
    assert calls == llm.MAX_RETRIES


def test_openrouter_daily_quota_is_not_retried():
    calls, message = _run("openrouter", OPENROUTER_DAILY)
    assert calls == 1 and "daily" in message.lower()


def test_openrouter_per_minute_limit_is_still_retried():
    calls, _ = _run("openrouter", OPENROUTER_PER_MINUTE)
    assert calls == llm.MAX_RETRIES
