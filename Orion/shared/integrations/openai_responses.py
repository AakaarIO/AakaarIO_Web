"""OpenAI, and Sarvam, over the Responses API: streaming, with function calling.
Used by Nova.

Sarvam serves Sarvam 105B and a set of open-weight models behind the same
Responses dialect (https://api.sarvam.ai/v2/responses), so one integration
speaks to both: only the address and the key differ, chosen by the model's name.
Checked against Sarvam 105B on 26 Dec 2026 with Nova's own request: calls asked
for together, the reasoning sent back with the next turn, streaming, and the
shared prompt cache all behave as they do at OpenAI.

`gemini.stream()` sends every model whose name starts with "gpt-" here, so Nova
keeps one way of talking to a model: messages as Gemini shapes them (`contents`
of user and model `parts`), pieces of text and calls as they arrive, then a Turn.

Why the Responses API, not Chat Completions: on the GPT-6 models Chat
Completions turns reasoning off whenever tools are offered, and Nova always
offers tools. Requests are not stored at OpenAI (`store: false`); the model's
reasoning comes back encrypted and is sent back with the next turn, so it can
reason across lookups without OpenAI keeping the conversation.

Each part of an OpenAI turn keeps the item it came from under "openai", and is
sent back exactly as it came. Parts from anywhere else (an earlier answer saved
as text, a Gemini turn) are turned into plain messages and calls.
"""

from __future__ import annotations

import json
import logging
from collections.abc import AsyncGenerator
from typing import Any

from shared.config.settings import get_settings

log = logging.getLogger("orion.openai")
#: Nova's thinking levels, as the Responses API names them.
EFFORT = {"NONE": "none", "LOW": "low", "MEDIUM": "medium", "HIGH": "high", "XHIGH": "xhigh"}


#: Model names Sarvam serves: its own, and the open-weight ones it hosts.
SARVAM = ("sarvam-", "glm5", "gemma4", "deepseekv4", "qwen3", "kimi-")


def is_sarvam(model: str) -> bool:
    return model.startswith(SARVAM)


def is_openai(model: str) -> bool:
    return model.startswith(("gpt-", "o1", "o3", "o4"))


def handles(model: str) -> bool:
    """Does this model speak the Responses API (at OpenAI or at Sarvam)?"""
    return is_openai(model) or is_sarvam(model)


def sarvam_configured() -> bool:
    return bool(get_settings().sarvam_api_key.get_secret_value().strip())


def openai_configured() -> bool:
    return bool(get_settings().openai_api_key.get_secret_value().strip())


def configured(model: str | None = None) -> bool:
    """Is there a key for this model? With no model: for either provider."""
    if model is None:
        return openai_configured() or sarvam_configured()
    return sarvam_configured() if is_sarvam(model) else openai_configured()


def _where(model: str) -> tuple[str, str, str]:
    """(who, address, key) for a model."""
    s = get_settings()
    if is_sarvam(model):
        return "sarvam", s.sarvam_api_url, s.sarvam_api_key.get_secret_value()
    return "openai", s.openai_api_url, s.openai_api_key.get_secret_value()


# ── to OpenAI ─────────────────────────────────────────────────────────────
def _tools(declarations: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [
        {
            "type": "function",
            "name": d["name"],
            "description": d.get("description", ""),
            "parameters": d.get("parameters") or {"type": "object", "properties": {}},
            # The Responses API makes every argument required unless told otherwise,
            # and a filter the model is forced to fill in narrows the lookup.
            "strict": False,
        }
        for d in declarations
    ]


def _input(contents: list[dict[str, Any]], reasoning: bool = True) -> list[dict[str, Any]]:
    """Gemini-shaped messages as Responses API input items. `reasoning`: hand
    the model's own thinking back to it (OpenAI), or leave it out (Sarvam)."""
    items: list[dict[str, Any]] = []
    # A call from elsewhere may have no id. The nth call to a tool and the nth
    # answer from it get the same made-up one, so they still pair up.
    calls: dict[str, int] = {}
    answers: dict[str, int] = {}

    def made_up(name: str, seen: dict[str, int]) -> str:
        seen[name] = seen.get(name, 0) + 1
        return f"call_{name}_{seen[name]}"[:64]

    for message in contents:
        model = message.get("role") == "model"
        for part in message.get("parts") or []:
            if "openai" in part:  # one of ours: back exactly as it came
                if reasoning or not part.get("thought"):
                    items.append(part["openai"])
            elif "functionCall" in part:
                call = part["functionCall"]
                name = str(call.get("name", ""))
                items.append({
                    "type": "function_call",
                    "call_id": call.get("id") or made_up(name, calls),
                    "name": name,
                    "arguments": json.dumps(call.get("args") or {}),
                })  # fmt: skip
            elif "functionResponse" in part:
                answer = part["functionResponse"]
                name = str(answer.get("name", ""))
                output = json.dumps(
                    answer.get("response") or {},
                    ensure_ascii=False,
                    default=str,
                    separators=(",", ":"),  # no padding: the model reads it either way
                )
                items.append({
                    "type": "function_call_output",
                    "call_id": answer.get("id") or made_up(name, answers),
                    "output": output,
                })  # fmt: skip
            elif part.get("text") and not part.get("thought"):
                items.append({"role": "assistant" if model else "user", "content": part["text"]})
    return items


def request(
    *,
    model: str,
    system: str,
    contents: list[dict[str, Any]],
    tools: list[dict[str, Any]],
    may_call: bool,
    thinking: str | None,
    max_tokens: int,
    cache_key: str | None,
) -> dict[str, Any]:
    # Sarvam refuses its own sealed reasoning about half the time it is handed
    # back ("not issued by this endpoint", measured 26 Dec 2026), and answers
    # correctly every time without it. So there it is neither asked for nor
    # returned: the model thinks afresh from the lookups each turn.
    sealed = not is_sarvam(model)
    body: dict[str, Any] = {
        "model": model,
        "instructions": system,
        "input": _input(contents, reasoning=sealed),
        "stream": True,
        "store": False,
        **({"include": ["reasoning.encrypted_content"]} if sealed else {}),
        # Reasoning counts against this too, so leave it room.
        "max_output_tokens": max_tokens + (4096 if thinking and thinking != "NONE" else 0),
        "reasoning": {"effort": EFFORT.get((thinking or "LOW").upper(), "low")},
    }
    if tools:
        # Offered even when it may not call them: earlier turns name them.
        body["tools"] = _tools(tools)
        body["tool_choice"] = "auto" if may_call else "none"
        body["parallel_tool_calls"] = True
    if cache_key:
        # Requests with the same instructions and tools share OpenAI's prompt cache.
        body["prompt_cache_key"] = cache_key[:64]
    return body


# ── from OpenAI ───────────────────────────────────────────────────────────
class BusyError(Exception):
    def __init__(self, status: int) -> None:
        super().__init__(status)
        self.status = status


class BadKeyError(Exception):
    """The key is wrong or out of credit: another model won't help."""


class RequestError(Exception):
    """OpenAI refused the request itself: another model won't help."""


def take(turn: Any, event: dict[str, Any]) -> list[str | dict[str, Any]]:
    """Add one streamed event to the turn; return the text and calls in it."""
    kind = event.get("type", "")
    if kind == "response.output_text.delta":
        return [event["delta"]] if event.get("delta") else []
    if kind == "response.output_item.done":
        item = event.get("item") or {}
        if item.get("type") == "function_call":
            try:
                args = json.loads(item.get("arguments") or "{}")
            except json.JSONDecodeError:
                args = {}
            call = {"id": item.get("call_id"), "name": item.get("name", ""), "args": args}
            turn.parts.append({"functionCall": call, "openai": item})
            return [call]
        if item.get("type") == "message":
            text = "".join(
                c.get("text", "")
                for c in item.get("content") or []
                if c.get("type") == "output_text"
            )
            turn.parts.append({"text": text, "openai": item})
        elif item.get("type") == "reasoning":
            turn.parts.append({"thought": True, "openai": item})
        return []
    if kind in ("response.completed", "response.incomplete"):
        response = event.get("response") or {}
        usage = response.get("usage") or {}
        turn.tokens_in = usage.get("input_tokens") or turn.tokens_in
        turn.tokens_cached = (usage.get("input_tokens_details") or {}).get(
            "cached_tokens"
        ) or turn.tokens_cached
        turn.tokens_out = usage.get("output_tokens") or turn.tokens_out
        # Incomplete (out of room): like a line closed early, the caller carries on.
        turn.finish = "STOP" if kind == "response.completed" else ""
        return []
    if kind in ("response.failed", "error"):
        error = (event.get("response") or {}).get("error") or event.get("error") or event
        code = str(error.get("code") or "")
        log.warning("openai %s: %s %s", turn.model, code, str(error.get("message", ""))[:300])
        if code in ("rate_limit_exceeded", "server_error", "server_is_overloaded", "slow_down"):
            raise BusyError(429 if code == "rate_limit_exceeded" else 503)
        raise RequestError(code or "failed")
    return []


async def once(
    http: Any, model: str, body: dict[str, Any], turn: Any
) -> AsyncGenerator[str | dict[str, Any]]:
    who, base, key = _where(model)
    url = f"{base.rstrip('/')}/responses"
    headers = {"Authorization": f"Bearer {key.strip()}"}
    async with http.stream("POST", url, json=body, headers=headers) as r:
        if not r.is_success:
            detail = (await r.aread()).decode(errors="replace")[:600]
            log.warning("%s %s %s: %s", who, model, r.status_code, detail)
            # 402 is Sarvam's "no credits left".
            if r.status_code in (401, 402, 403) or "insufficient_quota" in detail:
                raise BadKeyError(detail)
            if r.status_code == 404:  # no such model for this key: try the next one
                raise BusyError(404)
            if r.status_code in (400, 422):
                raise RequestError(detail)
            raise BusyError(r.status_code)
        async for line in r.aiter_lines():
            if line.startswith("data:") and line[5:].strip() not in ("", "[DONE]"):
                for piece in take(turn, json.loads(line[5:])):
                    yield piece


__all__ = [
    "EFFORT",
    "BadKeyError",
    "BusyError",
    "RequestError",
    "configured",
    "handles",
    "is_openai",
    "is_sarvam",
    "once",
    "openai_configured",
    "request",
    "sarvam_configured",
    "take",
]
