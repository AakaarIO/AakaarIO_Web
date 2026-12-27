"""Nova's models: Google Gemini over REST, and OpenAI's GPT models through
shared/integrations/openai_responses.py, both streaming, with function calling.

`stream()` takes a list of models. It starts with the first and moves to the next
when one is overloaded, out of quota or too slow to begin, as long as nothing has
been shown yet. It yields pieces of text (str) and function calls (dict) as they
arrive, and finally one `Turn`: the whole message, and which model wrote it.

A message's parts must go back to Gemini exactly as they came (they can carry a
`thoughtSignature`), so they are kept verbatim. Another model accepts them.

A model whose name starts with "gpt-" goes to OpenAI; any other to Google. Each
needs its own key; a model without one is passed over.
"""

from __future__ import annotations

import asyncio
import json
import logging
import time
from collections.abc import AsyncGenerator, AsyncIterator, Sequence
from dataclasses import dataclass, field
from typing import Any

import httpx

from shared.config.settings import get_settings
from shared.integrations import openai_responses as oai

log = logging.getLogger("orion.gemini")
TIMEOUT = httpx.Timeout(60.0, connect=10.0)
RETRY_AFTER: tuple[float, ...] = (1.5,)  # after every model failed, wait and go round again
PATIENCE = 12.0  # seconds to begin, while there is another model to try
PATIENCE_SMALL = 7.0  # the same for a small model, which normally begins in one or two
PATIENCE_REASONING = 25.0  # an OpenAI model thinks before its first word or call
COOL_OFF = 60.0  # seconds a failing model is passed over
_resting: dict[str, float] = {}


class NotConfiguredError(Exception):
    """This server has no AI key."""


class ModelError(Exception):
    """The model couldn't answer. The message is safe to show."""

    def __init__(self, message: str, gave_up: Sequence[str] = ()) -> None:
        super().__init__(message)
        self.gave_up = list(gave_up)


@dataclass(slots=True)
class Turn:
    parts: list[dict[str, Any]] = field(default_factory=list)
    finish: str = ""
    tokens_in: int = 0
    tokens_out: int = 0
    tokens_cached: int = 0
    model: str = ""
    ms: int = 0
    gave_up: list[str] = field(default_factory=list)  # models tried before this one

    @property
    def cut_off(self) -> bool:
        return not self.finish

    @property
    def text(self) -> str:
        return "".join(p.get("text", "") for p in self.parts if not p.get("thought"))

    @property
    def calls(self) -> list[dict[str, Any]]:
        return [p["functionCall"] for p in self.parts if "functionCall" in p]


def google_configured() -> bool:
    return bool(get_settings().gemini_api_key.get_secret_value().strip())


def configured() -> bool:
    """Is there a key for any of Nova's models?"""
    return google_configured() or oai.configured()


def _usable(model: str) -> bool:
    return oai.configured(model) if oai.handles(model) else google_configured()


def client() -> httpx.AsyncClient:  # replaced in tests
    return httpx.AsyncClient(timeout=TIMEOUT)


def _order(models: Sequence[str]) -> list[str]:
    now = time.monotonic()
    awake = [m for m in models if _resting.get(m, 0) <= now]
    return awake or list(models)


async def stream(
    *,
    models: Sequence[str],
    system: str,
    contents: list[dict[str, Any]],
    tools: list[dict[str, Any]],
    may_call: bool,
    temperature: float = 0.2,
    thinking: str | None = None,
    max_tokens: int = 4096,
    cache_key: str | None = None,
) -> AsyncIterator[str | dict[str, Any] | Turn]:
    """`cache_key`: requests that share it (one company, one kind of work) share
    OpenAI's prompt cache. Google caches without it."""
    models = [m for m in models if _usable(m)]
    if not models:
        raise NotConfiguredError("Nova isn't set up on this server yet")
    config: dict[str, Any] = {"temperature": temperature, "maxOutputTokens": max_tokens}
    body: dict[str, Any] = {
        "systemInstruction": {"parts": [{"text": system}]},
        "contents": contents,
        "generationConfig": config,
    }
    if tools:
        body["tools"] = [{"functionDeclarations": tools}]
        body["toolConfig"] = {"functionCallingConfig": {"mode": "AUTO" if may_call else "NONE"}}

    gave_up: list[str] = []
    busy = False
    for wait in (0.0, *RETRY_AFTER):
        if wait:
            await asyncio.sleep(wait)
        order = _order(models) if not gave_up else list(models)
        for i, model in enumerate(order):
            # The small models think too little for the setting to matter.
            lite = "lite" in model
            turn, shown, began = Turn(model=model), False, time.monotonic()
            if oai.handles(model):
                patience = PATIENCE_REASONING
                pieces = _openai(model, oai.request(
                    model=model, system=system, contents=contents, tools=tools, may_call=may_call,
                    thinking=thinking, max_tokens=max_tokens, cache_key=cache_key,
                ), turn)  # fmt: skip
            else:
                patience = PATIENCE_SMALL if lite else PATIENCE
                sent = {**body, "generationConfig": {**config, **({"thinkingConfig": {"thinkingLevel": thinking}} if thinking and not lite else {})}}  # fmt: skip
                pieces = _once(model, sent, turn)
            try:
                while True:
                    last = i == len(order) - 1
                    async with asyncio.timeout(None if shown or last else patience):
                        piece = await anext(pieces, None)
                    if piece is None:
                        break
                    shown = True
                    yield piece
            except (_BusyError, oai.BusyError) as exc:
                busy = busy or exc.status == 429
                why = str(exc.status)
            except (httpx.HTTPError, json.JSONDecodeError, TimeoutError) as exc:
                if shown:
                    raise ModelError("Nova lost its connection. Please try again", [*gave_up, model]) from exc
                why = type(exc).__name__
            else:
                # No finish reason: Google closed the line early. If something was already
                # shown the caller has to carry on from it (`turn.cut_off`).
                if turn.finish or shown:
                    turn.ms, turn.gave_up = round((time.monotonic() - began) * 1000), gave_up
                    _resting.pop(model, None)
                    yield turn
                    return
                why = "ended before it began"
            finally:
                await pieces.aclose()
            log.warning("gemini: %s gave up: %s", model, why)
            gave_up.append(model)
            _resting[model] = time.monotonic() + COOL_OFF
    raise ModelError(
        "Nova is busy right now. Please try again in a minute" if busy else "Nova couldn't answer just now. Please try again",
        gave_up,
    )  # fmt: skip


async def _openai(model: str, body: dict[str, Any], turn: Turn) -> AsyncGenerator[str | dict[str, Any]]:
    async with client() as http:
        try:
            async for piece in oai.once(http, model, body, turn):
                yield piece
        except oai.BadKeyError as exc:
            whose = "Sarvam" if oai.is_sarvam(model) else "OpenAI"
            raise ModelError(
                f"Nova's {whose} key on this server isn't valid or is out of credit. Ask whoever runs it", [model]
            ) from exc
        except oai.RequestError as exc:
            raise ModelError("Nova couldn't answer just now. Please try again", [model]) from exc


class _BusyError(Exception):
    def __init__(self, status: int) -> None:
        super().__init__(status)
        self.status = status


async def _once(model: str, body: dict[str, Any], turn: Turn) -> AsyncGenerator[str | dict[str, Any]]:
    s = get_settings()
    url = f"{s.gemini_api_url.rstrip('/')}/models/{model}:streamGenerateContent?alt=sse"
    # A header, not ?key=: a URL ends up in logs.
    headers = {"x-goog-api-key": s.gemini_api_key.get_secret_value().strip()}
    async with client() as http, http.stream("POST", url, json=body, headers=headers) as r:
        if not r.is_success:
            detail = (await r.aread()).decode(errors="replace")[:600]
            log.warning("gemini %s %s: %s", model, r.status_code, detail)
            if r.status_code in (401, 403) or (r.status_code == 400 and "API key" in detail):
                raise ModelError("Nova's AI key on this server isn't valid. Ask whoever runs it", [model])
            if r.status_code == 400:  # our request is wrong: another model won't help
                raise ModelError("Nova couldn't answer just now. Please try again", [model])
            raise _BusyError(r.status_code)
        async for line in r.aiter_lines():
            if line.startswith("data:"):
                for piece in _take(turn, json.loads(line[5:])):
                    yield piece


def _take(turn: Turn, data: dict[str, Any]) -> list[str | dict[str, Any]]:
    """Add one chunk to the turn; return the text and calls in it."""
    usage = data.get("usageMetadata") or {}
    turn.tokens_in = usage.get("promptTokenCount") or turn.tokens_in
    turn.tokens_cached = usage.get("cachedContentTokenCount") or turn.tokens_cached
    turn.tokens_out = (
        (usage.get("candidatesTokenCount") or 0) + (usage.get("thoughtsTokenCount") or 0)
    ) or turn.tokens_out
    out: list[str | dict[str, Any]] = []
    for candidate in (data.get("candidates") or [])[:1]:
        turn.finish = candidate.get("finishReason") or turn.finish
        for part in (candidate.get("content") or {}).get("parts") or []:
            turn.parts.append(part)
            if part.get("text") and not part.get("thought"):
                out.append(part["text"])
            elif "functionCall" in part:
                out.append(part["functionCall"])
    return out


__all__ = ["ModelError", "NotConfiguredError", "Turn", "client", "configured", "google_configured", "stream"]
