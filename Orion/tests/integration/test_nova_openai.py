"""Nova on OpenAI's GPT models, against a stand-in for the Responses API.

Checked from ORION's side: what is sent (no stored conversation, the right
effort for each kind of work, reasoning handed back between lookups), that the
answer and its lookups come through as they do with Gemini, and that a busy or
missing model, or a bad key, is handled the same way.
"""

from __future__ import annotations

# ruff: noqa: F811 — fixtures imported from other test modules
import json
from typing import Any

import httpx
import pytest
from httpx import AsyncClient, Response
from pydantic import SecretStr
from sqlalchemy import text

from apps.crm_api.services import nova_models
from shared.config.settings import get_settings
from shared.db.session import get_sessionmaker
from shared.integrations import gemini
from shared.integrations import openai_responses as oai
from tests.integration.test_access_levels import Company, co  # noqa: F401
from tests.integration.test_nova import ask, co_, words  # noqa: F401

pytestmark = [pytest.mark.integration, pytest.mark.live_db]


def reasoning(n: int) -> dict[str, Any]:
    return {"type": "reasoning", "id": f"rs_{n}", "summary": [], "encrypted_content": f"ENC{n}=="}


def tool(name: str, call_id: str, **args: Any) -> dict[str, Any]:
    return {"type": "function_call", "id": f"fc_{call_id}", "call_id": call_id, "name": name, "arguments": json.dumps(args)}  # fmt: skip


def message(text: str) -> dict[str, Any]:
    return {"type": "message", "id": "msg_1", "role": "assistant", "status": "completed",
            "content": [{"type": "output_text", "text": text, "annotations": []}]}  # fmt: skip


class FakeOpenAI:
    """Answers each request with the next scripted list of output items, streamed."""

    def __init__(self, url: str = "https://api.openai.com/v1/responses", key: str = "sk-test") -> None:
        self.script: list[list[dict[str, Any]]] = []
        self.sent: list[dict[str, Any]] = []
        self.status: dict[str, int] = {}  # model -> HTTP status to answer with
        self.models: list[str] = []
        self.url, self.key = url, key

    def __call__(self, r: httpx.Request) -> Response:
        assert str(r.url) == self.url
        assert r.headers["authorization"] == f"Bearer {self.key}"
        body = json.loads(r.content)
        self.models.append(body["model"])
        if body["model"] in self.status:
            return Response(self.status[body["model"]], text='{"error": {"code": "nope"}}')
        self.sent.append(body)
        events: list[dict[str, Any]] = [{"type": "response.created"}]
        for item in self.script.pop(0):
            if item["type"] == "message":
                for word in item["content"][0]["text"].split(" "):
                    events.append({"type": "response.output_text.delta", "delta": word + " "})
            events.append({"type": "response.output_item.done", "item": item})
        events.append({"type": "response.completed", "response": {"status": "completed", "usage": {
            "input_tokens": 1200, "input_tokens_details": {"cached_tokens": 1024}, "output_tokens": 40}}})  # fmt: skip
        return Response(
            200, text="".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n" for e in events)
        )


@pytest.fixture
def gpt(monkeypatch: pytest.MonkeyPatch) -> FakeOpenAI:
    fake = FakeOpenAI()
    monkeypatch.setattr(get_settings(), "gemini_api_key", SecretStr(""))
    monkeypatch.setattr(get_settings(), "sarvam_api_key", SecretStr(""))
    monkeypatch.setattr(get_settings(), "openai_api_key", SecretStr("sk-test"))
    monkeypatch.setattr(get_settings(), "nova_provider", "auto")
    monkeypatch.setattr(gemini, "RETRY_AFTER", (0.0,))
    gemini._resting.clear()
    monkeypatch.setattr(
        gemini, "client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(fake))
    )
    return fake


def test_the_openai_key_chooses_gpt_6_luna(monkeypatch: pytest.MonkeyPatch) -> None:
    s = get_settings()
    monkeypatch.setattr(s, "openai_api_key", SecretStr("sk-test"))
    monkeypatch.setattr(s, "gemini_api_key", SecretStr(""))
    monkeypatch.setattr(s, "sarvam_api_key", SecretStr(""))
    monkeypatch.setattr(s, "nova_provider", "auto")
    assert gemini.configured() and nova_models.provider() == "openai"
    assert nova_models.step("analysis.answer").models[0] == "gpt-6-luna"
    assert nova_models.step("analysis.answer").thinking == "MEDIUM"
    assert nova_models.step("quick.gather").thinking == "LOW"
    monkeypatch.setattr(s, "nova_provider", "google")
    assert nova_models.step("quick.gather").models[0].startswith("gemini")
    monkeypatch.setattr(s, "openai_api_key", SecretStr(""))
    monkeypatch.setattr(s, "nova_provider", "auto")
    assert not gemini.configured() and nova_models.provider() == "google"


def test_calls_from_elsewhere_still_pair_with_their_answers() -> None:
    items = oai._input([
        {"role": "user", "parts": [{"text": "Hi"}]},
        {"role": "model", "parts": [{"functionCall": {"name": "find_tasks", "args": {}}},
                                    {"functionCall": {"name": "find_tasks", "args": {"overdue": True}}}]},
        {"role": "user", "parts": [{"functionResponse": {"name": "find_tasks", "response": {"a": 1}}},
                                   {"functionResponse": {"name": "find_tasks", "response": {"b": 2}}}]},
    ])  # fmt: skip
    calls = [i["call_id"] for i in items if i.get("type") == "function_call"]
    answers = [i["call_id"] for i in items if i.get("type") == "function_call_output"]
    assert calls == answers == ["call_find_tasks_1", "call_find_tasks_2"]
    assert items[0] == {"role": "user", "content": "Hi"}


async def test_it_looks_things_up_and_answers_with_gpt(
    crm_client: AsyncClient, co_: Company, gpt: FakeOpenAI
) -> None:
    gpt.script = [
        [reasoning(1), tool("find_tasks", "call_a", overdue=True), tool("calendar", "call_b")],
        [reasoning(2), message("**Emp late** is 3 days late.")],
    ]
    got = await ask(crm_client, co_, "owner", "What is late?", page="Tasks")
    assert got[1] == {"doing": ["Looking at tasks", "Looking at the calendar"]}
    assert words(got).strip() == "**Emp late** is 3 days late."
    assert got[-1]["done"]

    first, second = gpt.sent
    assert first["model"] == "gpt-6-luna" and first["store"] is False
    assert first["include"] == ["reasoning.encrypted_content"]
    assert first["reasoning"] == {"effort": "low"} and "temperature" not in first
    assert first["tool_choice"] == "auto" and first["prompt_cache_key"].startswith("nova:")
    assert {t["name"] for t in first["tools"]} >= {"find_tasks", "calendar", "attendance", "leave"}
    assert all(
        t["type"] == "function" and t["parameters"]["type"] == "object" and t["strict"] is False for t in first["tools"]
    )
    # the model's reasoning and calls go back exactly as they came, each answered by its call_id
    kinds = [(i.get("type") or i.get("role"), i.get("call_id")) for i in second["input"]]
    assert kinds == [
        ("user", None), ("reasoning", None), ("function_call", "call_a"), ("function_call", "call_b"),
        ("function_call_output", "call_a"), ("function_call_output", "call_b"),
    ]  # fmt: skip
    assert second["input"][1]["encrypted_content"] == "ENC1=="
    tasks = json.loads(second["input"][4]["output"])["result"]
    assert [t["title"] for t in tasks["tasks"]] == ["Emp late", "Emp2 secret"]

    # what each model used is counted, the cache included
    async with get_sessionmaker()() as db:
        row = (await db.execute(text(
            "SELECT model, calls, tokens_in, tokens_cached FROM nova_model_usage WHERE workspace_id = :w"
        ), {"w": co_.workspace_id})).all()  # fmt: skip
    assert [(r.model, r.calls, r.tokens_in, r.tokens_cached) for r in row] == [
        ("gpt-6-luna", 2, 2400, 2048)
    ]


async def test_a_busy_or_missing_model_hands_over_and_a_bad_key_says_so(
    crm_client: AsyncClient, co_: Company, gpt: FakeOpenAI
) -> None:
    gpt.status = {"gpt-6-luna": 429}
    gpt.script = [[message("Nothing is late.")]]
    got = await ask(crm_client, co_, "owner", "Is anything late?")
    assert words(got).strip() == "Nothing is late."
    assert gpt.models == ["gpt-6-luna", "gpt-5.6-luna"]

    gemini._resting.clear()
    gpt.models, gpt.status = [], {"gpt-6-luna": 401}
    got = await ask(crm_client, co_, "owner", "Is anything late?")
    assert got[-1] == {
        "error": "Nova's OpenAI key on this server isn't valid or is out of credit. Ask whoever runs it"
    }
    assert gpt.models == ["gpt-6-luna"]  # another model won't help with a bad key


# ── Sarvam: the same dialect, at another address ──────────────────────────
@pytest.fixture
def sarvam(monkeypatch: pytest.MonkeyPatch) -> FakeOpenAI:
    """Sarvam's key is set next to OpenAI's: Sarvam is the one used."""
    fake = FakeOpenAI("https://api.sarvam.ai/v2/responses", "sv-test")
    monkeypatch.setattr(get_settings(), "gemini_api_key", SecretStr(""))
    monkeypatch.setattr(get_settings(), "openai_api_key", SecretStr("sk-test"))
    monkeypatch.setattr(get_settings(), "sarvam_api_key", SecretStr("sv-test"))
    monkeypatch.setattr(get_settings(), "nova_provider", "auto")
    monkeypatch.setattr(gemini, "RETRY_AFTER", (0.0,))
    gemini._resting.clear()
    monkeypatch.setattr(
        gemini, "client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(fake))
    )
    return fake


def test_the_sarvam_key_chooses_sarvam_105b(monkeypatch: pytest.MonkeyPatch) -> None:
    s = get_settings()
    monkeypatch.setattr(s, "sarvam_api_key", SecretStr("sv-test"))
    monkeypatch.setattr(s, "openai_api_key", SecretStr("sk-test"))
    monkeypatch.setattr(s, "gemini_api_key", SecretStr(""))
    monkeypatch.setattr(s, "nova_provider", "auto")
    assert gemini.configured() and nova_models.provider() == "sarvam"
    # One model for every kind of work, and nothing from another company behind it.
    assert {step.models for step in nova_models.SARVAM_STEPS.values()} == {("sarvam-105b",)}
    assert nova_models.step("analysis.answer").thinking == "MEDIUM"
    assert nova_models.step("quick.gather").thinking == "LOW"
    # Naming a provider still wins.
    monkeypatch.setattr(s, "nova_provider", "openai")
    assert nova_models.step("quick.gather").models[0] == "gpt-6-luna"
    # Without OpenAI's key Sarvam alone is enough, and its models need its key.
    monkeypatch.setattr(s, "nova_provider", "auto")
    monkeypatch.setattr(s, "openai_api_key", SecretStr(""))
    assert gemini.configured() and nova_models.provider() == "sarvam"
    assert oai.configured("sarvam-105b") and not oai.configured("gpt-6-luna")
    assert oai.handles("sarvam-105b") and oai.handles("glm5.3-flash") and not oai.handles("gemini-4")


async def test_nova_answers_through_sarvam(
    crm_client: AsyncClient, co_: Company, sarvam: FakeOpenAI
) -> None:
    sarvam.script = [
        [reasoning(1), tool("find_tasks", "call_a", overdue=True)],
        [reasoning(2), message("**Emp late** is 3 days late.")],
    ]
    got = await ask(crm_client, co_, "owner", "What is late?", page="Tasks")
    assert words(got).strip() == "**Emp late** is 3 days late." and got[-1]["done"]
    # Sent to Sarvam's address with Sarvam's key (the stand-in checks both), never OpenAI's.
    assert sarvam.models == ["sarvam-105b", "sarvam-105b"]
    first, second = sarvam.sent
    assert first["store"] is False and first["reasoning"] == {"effort": "low"}
    # Its sealed reasoning is neither asked for nor handed back: Sarvam often refuses it.
    assert "include" not in first
    assert [i.get("type") or i.get("role") for i in second["input"]] == [
        "user", "function_call", "function_call_output",
    ]  # fmt: skip
    async with get_sessionmaker()() as db:
        row = (await db.execute(text(
            "SELECT model, calls FROM nova_model_usage WHERE workspace_id = :w"
        ), {"w": co_.workspace_id})).all()  # fmt: skip
    assert [(r.model, r.calls) for r in row] == [("sarvam-105b", 2)]

    # No credits (402) or a bad key: said plainly, naming Sarvam.
    gemini._resting.clear()
    sarvam.status = {"sarvam-105b": 402}
    got = await ask(crm_client, co_, "owner", "Is anything late?")
    assert got[-1] == {
        "error": "Nova's Sarvam key on this server isn't valid or is out of credit. Ask whoever runs it"
    }
