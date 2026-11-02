"""A daily-quota error must stop at once, not be retried (security review T6-6).

Run from the API-Server folder:  python -m pytest tests/test_llm_daily_quota.py -q
"""
import asyncio
import os

os.environ["BLUEPRINT_PROVIDER"] = "gemini"
os.environ.setdefault("GEMINI_API_KEY", "AIza-test-key")

import utils.llm_provider as llm

DAILY = ("429 RESOURCE_EXHAUSTED. Quota exceeded: Generate content requests per day "
         "limit exceeded on Free Tier. quotaId GenerateRequestsPerDayPerProjectPerModel-FreeTier")
PER_MINUTE = "429 RESOURCE_EXHAUSTED. Too many requests per minute, retry shortly."


class _FakeModels:
    def __init__(self, message):
        self.message, self.calls = message, 0

    async def generate_content(self, **kwargs):
        self.calls += 1
        raise Exception(self.message)


def _run(message):
    provider = llm.LLMProviderInterface()
    fake = _FakeModels(message)
    provider.client = type("C", (), {"aio": type("A", (), {"models": fake})()})()
    llm.ace_adapters.report_failure = lambda *a, **k: None   # no metering in this test

    async def no_wait(_seconds):
        return None

    llm.asyncio.sleep = no_wait                                # no real waiting
    try:
        asyncio.run(provider.generate("hello"))
    except Exception as exc:                                   # noqa: BLE001
        return fake.calls, str(exc)
    return fake.calls, ""


def test_daily_quota_is_not_retried():
    calls, message = _run(DAILY)
    assert calls == 1
    assert "daily" in message.lower()


def test_per_minute_limit_is_still_retried():
    calls, _ = _run(PER_MINUTE)
    assert calls == llm.MAX_RETRIES
