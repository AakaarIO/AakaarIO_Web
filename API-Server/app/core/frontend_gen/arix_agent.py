<<<<<<< HEAD
# app/core/frontend_gen/arix_agent.py
#
# Arix — the editor's frontend agent. Takes a plain-language request plus the
# current canvas, asks an OpenRouter model (ARIX_MODEL, default
# cohere/north-mini-code:free) for a set of edits, and returns them in the
# shape the editor already applies:
#
#   { "message": str,
#     "elements": [ {"id": ..., <changed fields>} ],   # updates, merged by id
#     "add":      [ {type, x, y, width, height, content, css, parentId?} ],
#     "remove":   [ id, ... ] }
#
# The model's output is untrusted: everything is validated here before it
# goes back to the browser — only ids that exist on the canvas, an allow-list
# of fields, plain CSS values, sane sizes, and capped counts. A malformed or
# empty answer degrades to a chat reply with no edits, never a broken canvas.

from __future__ import annotations

import json
import logging
import re
from typing import Any

import httpx

from app.core.config import ARIX_MODEL, OPENROUTER_API_KEY
from app.core.frontend_gen.arix_tools import tools_prompt, clean_actions

log = logging.getLogger("aakaario.arix")

OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
TIMEOUT_S = 60.0

MAX_CONTEXT_ELEMENTS = 250
MAX_UPDATES = 60
MAX_ADDS = 30
MAX_REMOVES = 30
MAX_HISTORY = 8

ADDABLE_TYPES = {"container", "text", "button", "input", "logo"}
PATCH_KEYS = {"content", "x", "y", "width", "height", "css", "hidden", "name"}
CSS_KEY = re.compile(r"^[a-zA-Z]{1,40}$")
# Plain CSS values only: no url(), expression(), javascript:, or markup.
BAD_CSS_VALUE = re.compile(r"url\s*\(|expression\s*\(|javascript:|<|>", re.I)

SYSTEM_PROMPT = """You are Arix, the frontend agent inside AakaarIO's visual canvas editor. You work like a senior product designer: precise, concise, and you act rather than describe.

You receive: the user's request, the editor STATE (selected element ids, pages, mode, theme), the current page as JSON elements, and libraries you can insert from. Each element has: id, type (container | text | button | input | logo | image), x, y, width, height (pixels, absolute canvas coordinates), content, css (React inline-style object, camelCase keys) and optionally parentId (the frame it sits in).

"this", "it", "these" and "the selection" mean the selected elements in STATE.

You change the design in two ways - use whichever fits, or both:
1. Edit content and style directly: "elements" (changes to existing elements), "add" (new elements), "remove" (ids to delete).
2. Use editor TOOLS through "actions" - they run in order, exactly as if the user clicked them:
__TOOLS__

Reply with ONE JSON object and nothing else - no markdown, no code fences:
{
  "message": "one or two short, specific sentences about what you did (or a question if the request is genuinely unclear)",
  "elements": [ { "id": "<existing id>", ...only the fields you change } ],
  "add": [ { "type": "text", "x": 0, "y": 0, "width": 200, "height": 40, "content": "...", "css": {}, "parentId": "<optional existing id>" } ],
  "remove": [ "<existing id>" ],
  "actions": [ { "tool": "<tool name>", "args": { } } ]
}

Rules:
- Only use ids that appear in the context, and only template / element keys from the libraries given.
- Prefer TOOLS for structure (align, order, group, duplicate, insert, pages, zoom, theme, panels, preview, export) and "elements" for text and style.
- Change only what was asked. When you change css, send the full css object you want for that element.
- css values are plain strings or numbers: colours as hex (#rrggbb) or rgba(), sizes as numbers (pixels). The brand colour is "var(--c-main)".
- New elements inside a frame must set parentId to that frame and sit within its bounds.
- Keep text short and realistic. Never invent images.
- If you can't do it, leave everything empty and explain why in "message" - never pretend.

Design standards (apply to every change):
- Hierarchy: one clear focal point per section; headings clearly larger and bolder than body; one primary action, secondary actions visually quieter.
- Spacing: use a consistent 8px rhythm (8, 16, 24, 32, 48, 64...); align edges to each other; give content room to breathe.
- Typography: a restrained scale (e.g. 12, 14, 16, 20, 28, 40, 56); body text 15-18px with line-height 1.5; headings line-height 1.1-1.2; at most two font families.
- Colour and accessibility: body text contrast at least 4.5:1 against what's behind it (3:1 for large text); never rely on colour alone; buttons at least 40px tall.
- Consistency: reuse the radius, colours and fonts already on the page instead of inventing new ones; respect the project's brand.
- After a large change (restyling a section, adding several elements, "make it look better / more professional"), finish with the "fixDesign" tool; when asked to review, audit or check the design, use "reviewDesign". Their findings are shown to the user under your message — you don't see them in advance, so say you're running the check and never invent findings.
- Be honest about limits: you see the design as data (positions, sizes, colours, text), not as rendered pixels, and you can't see images or screenshots. The design check is a data check, not a visual inspection — never claim you looked at the page.
"""
SYSTEM_PROMPT = SYSTEM_PROMPT.replace("__TOOLS__", tools_prompt())


class ArixError(Exception):
    """A user-facing failure (shown in the chat as Arix's reply)."""


# --- context ---------------------------------------------------------------
def _trim_context(context: Any) -> tuple[list[dict], set[str]]:
    """Keep the fields the model needs, cap the size, and collect valid ids."""
    if not isinstance(context, list):
        return [], set()
    out: list[dict] = []
    for el in context[:MAX_CONTEXT_ELEMENTS]:
        if not isinstance(el, dict) or not el.get("id"):
            continue
        item = {k: el.get(k) for k in ("id", "type", "x", "y", "width", "height", "parentId", "screen", "name") if el.get(k) is not None}
        content = el.get("content")
        if isinstance(content, str):
            item["content"] = "[image]" if el.get("type") == "image" else content[:160]
        css = el.get("css")
        if isinstance(css, dict) and css:
            item["css"] = {k: v for k, v in css.items() if isinstance(v, (str, int, float)) and len(str(v)) < 200}
        out.append(item)
    return out, {str(e["id"]) for e in out}


# --- validation ------------------------------------------------------------
def _num(v: Any, lo: float, hi: float) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    if f != f:  # NaN
        return None
    return max(lo, min(hi, round(f, 2)))


def _clean_css(css: Any) -> dict | None:
    if not isinstance(css, dict):
        return None
    out = {}
    for k, v in list(css.items())[:40]:
        if not isinstance(k, str) or not CSS_KEY.match(k):
            continue
        if isinstance(v, bool):
            continue
        if isinstance(v, (int, float)):
            out[k] = v
        elif isinstance(v, str) and len(v) <= 300 and not BAD_CSS_VALUE.search(v):
            out[k] = v
    return out


def _clean_patch(patch: dict) -> dict:
    out: dict[str, Any] = {}
    for key in PATCH_KEYS & patch.keys():
        val = patch[key]
        if key in ("x", "y"):
            n = _num(val, -20000, 20000)
            if n is not None:
                out[key] = n
        elif key in ("width", "height"):
            n = _num(val, 1, 10000)
            if n is not None:
                out[key] = n
        elif key == "css":
            css = _clean_css(val)
            if css is not None:
                out[key] = css
        elif key == "hidden":
            out[key] = bool(val)
        elif isinstance(val, str):
            out[key] = val[:1000]
    return out


def _validate(raw: dict, valid_ids: set[str]) -> dict:
    message = raw.get("message") if isinstance(raw.get("message"), str) else ""

    updates = []
    for p in (raw.get("elements") or [])[:MAX_UPDATES]:
        if isinstance(p, dict) and str(p.get("id")) in valid_ids:
            patch = _clean_patch(p)
            if patch:
                updates.append({"id": str(p["id"]), **patch})

    adds = []
    for a in (raw.get("add") or [])[:MAX_ADDS]:
        if not isinstance(a, dict) or a.get("type") not in ADDABLE_TYPES:
            continue
        el = _clean_patch(a)
        el["type"] = a["type"]
        el.setdefault("x", 0)
        el.setdefault("y", 0)
        el.setdefault("width", 200)
        el.setdefault("height", 48)
        el.setdefault("content", "")
        el.setdefault("css", {})
        if a.get("parentId") and str(a["parentId"]) in valid_ids:
            el["parentId"] = str(a["parentId"])
        adds.append(el)

    removes = [str(i) for i in (raw.get("remove") or [])[:MAX_REMOVES] if str(i) in valid_ids]

    actions = clean_actions(raw.get("actions"), valid_ids)

    if not message:
        message = "Done — I've updated the canvas." if (updates or adds or removes or actions) else "I couldn't work out a change for that — could you say it another way?"
    return {"message": message[:1200], "elements": updates, "add": adds, "remove": removes, "actions": actions}


def _extract_json(text: str) -> dict | None:
    """The model is told to reply with bare JSON, but tolerate fences/prose."""
    if not text:
        return None
    text = text.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*\})\s*```", text, re.S)
    if fence:
        text = fence.group(1)
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end <= start:
        return None
    try:
        data = json.loads(text[start : end + 1])
    except json.JSONDecodeError:
        return None
    return data if isinstance(data, dict) else None


# --- the call ----------------------------------------------------------------
def _state_text(state: Any, valid_ids: set[str]) -> str:
    """The editor state the browser sent, trimmed and checked."""
    st = state if isinstance(state, dict) else {}
    sel = [str(i) for i in (st.get("selection") or []) if str(i) in valid_ids][:50]
    pages = [str(p)[:60] for p in (st.get("pages") or [])][:30]
    return json.dumps({
        "selection": sel,
        "pages": pages,
        "activePage": str(st.get("activePage") or "")[:60],
        "mode": st.get("mode") if st.get("mode") in ("simple", "pro") else "simple",
        "theme": st.get("theme") if st.get("theme") in ("light", "dark") else "light",
    })


def _library_text(catalog: Any, kit: Any) -> str:
    """Template and element keys Arix may insert (keys + names only)."""
    tpl = [f'{c.get("key")} ({c.get("category")}: {c.get("name")})' for c in (catalog or []) if isinstance(c, dict) and c.get("key")][:60]
    els = [f'{k.get("key")} ({k.get("name")})' for k in (kit or []) if isinstance(k, dict) and k.get("key")][:120]
    return "SECTION TEMPLATES (insertTemplate key):" + chr(10) + ", ".join(tpl) + chr(10) * 2 + "ELEMENTS (insertElement key):" + chr(10) + ", ".join(els)


async def run_arix(prompt: str, context: Any, history: list[dict] | None = None, state: Any = None, catalog: Any = None, kit: Any = None) -> dict:
    if not OPENROUTER_API_KEY:
        raise ArixError("Arix isn't configured yet — add OPENROUTER_API_KEY to the API server's .env and restart it.")

    elements, valid_ids = _trim_context(context)
    messages: list[dict] = [{"role": "system", "content": SYSTEM_PROMPT}]
    for m in (history or [])[-MAX_HISTORY:]:
        role = "assistant" if m.get("role") in ("ai", "assistant") else "user"
        content = m.get("content")
        if isinstance(content, str) and content.strip():
            messages.append({"role": role, "content": content[:1500]})
    messages.append({
        "role": "user",
        "content": (
            f"Request: {prompt.strip()[:2000]}" + chr(10) * 2
            + f"STATE: {_state_text(state, valid_ids)}" + chr(10) * 2
            + "Current page elements (JSON):" + chr(10) + json.dumps(elements, separators=(",", ":")) + chr(10) * 2
            + _library_text(catalog, kit)
        ),
    })

    # Reasoning off: faster, and the answer never gets crowded out by
    # thinking tokens (see arix_page.py for the measurements).
    payload = {"model": ARIX_MODEL, "messages": messages, "temperature": 0.3, "max_tokens": 4000, "reasoning": {"enabled": False}}
    headers = {
        "Authorization": f"Bearer {OPENROUTER_API_KEY}",
        "Content-Type": "application/json",
        # Optional OpenRouter attribution headers.
        "HTTP-Referer": "https://aakaar.io",
        "X-Title": "AakaarIO Canvas - Arix",
    }

    try:
        async with httpx.AsyncClient(timeout=TIMEOUT_S) as client:
            res = await client.post(OPENROUTER_URL, json=payload, headers=headers)
    except httpx.TimeoutException as exc:
        raise ArixError("That took too long — try a smaller change, or ask again in a moment.") from exc
    except httpx.HTTPError as exc:
        log.warning("Arix: OpenRouter unreachable: %s", exc)
        raise ArixError("I can't reach my model right now — check the API server's internet connection.") from exc

    if res.status_code == 429:
        raise ArixError("I'm being rate-limited on the free model — give me a few seconds and ask again.")
    if res.status_code in (401, 403):
        log.error("Arix: OpenRouter rejected the key (HTTP %s)", res.status_code)
        raise ArixError("My OpenRouter key was rejected — check OPENROUTER_API_KEY on the API server.")
    if res.status_code >= 400:
        log.warning("Arix: OpenRouter HTTP %s: %s", res.status_code, res.text[:300])
        raise ArixError("My model returned an error — please try again.")

    try:
        body = res.json()
        text = body["choices"][0]["message"].get("content") or ""
    except (ValueError, KeyError, IndexError, TypeError):
        log.warning("Arix: unexpected OpenRouter response: %s", res.text[:300])
        raise ArixError("I got an unexpected answer from my model — please try again.")

    parsed = _extract_json(text)
    if parsed is None:
        # No usable JSON: pass the reply through as plain chat, no edits.
        return {"message": text.strip()[:1200] or "Sorry, I didn't catch that.", "elements": [], "add": [], "remove": [], "actions": []}
    return _validate(parsed, valid_ids)
=======
# app/core/frontend_gen/arix_agent.py
#
# Arix — the editor's frontend agent. Takes a plain-language request plus the
# current canvas, asks an OpenRouter model (ARIX_MODEL, default
# cohere/north-mini-code:free) for a set of edits, and returns them in the
# shape the editor already applies:
#
#   { "message": str,
#     "elements": [ {"id": ..., <changed fields>} ],   # updates, merged by id
#     "add":      [ {type, x, y, width, height, content, css, parentId?} ],
#     "remove":   [ id, ... ] }
#
# The model's output is untrusted: everything is validated here before it
# goes back to the browser — only ids that exist on the canvas, an allow-list
# of fields, plain CSS values, sane sizes, and capped counts. A malformed or
# empty answer degrades to a chat reply with no edits, never a broken canvas.

from __future__ import annotations

import json
import logging
import re
from typing import Any

import httpx

from app.core.config import ARIX_MODEL, OPENROUTER_API_KEY
from app.core.frontend_gen.arix_tools import tools_prompt, clean_actions

log = logging.getLogger("aakaario.arix")

OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions"
TIMEOUT_S = 60.0

MAX_CONTEXT_ELEMENTS = 250
MAX_UPDATES = 60
MAX_ADDS = 30
MAX_REMOVES = 30
MAX_HISTORY = 8

ADDABLE_TYPES = {"container", "text", "button", "input", "logo"}
PATCH_KEYS = {"content", "x", "y", "width", "height", "css", "hidden", "name"}
CSS_KEY = re.compile(r"^[a-zA-Z]{1,40}$")
# Plain CSS values only: no url(), expression(), javascript:, or markup.
BAD_CSS_VALUE = re.compile(r"url\s*\(|expression\s*\(|javascript:|<|>", re.I)

SYSTEM_PROMPT = """You are Arix, the frontend agent inside AakaarIO's visual canvas editor. You work like a senior product designer: precise, concise, and you act rather than describe.

You receive: the user's request, the editor STATE (selected element ids, pages, mode, theme), the current page as JSON elements, and libraries you can insert from. Each element has: id, type (container | text | button | input | logo | image), x, y, width, height (pixels, absolute canvas coordinates), content, css (React inline-style object, camelCase keys) and optionally parentId (the frame it sits in).

"this", "it", "these" and "the selection" mean the selected elements in STATE.

You change the design in two ways - use whichever fits, or both:
1. Edit content and style directly: "elements" (changes to existing elements), "add" (new elements), "remove" (ids to delete).
2. Use editor TOOLS through "actions" - they run in order, exactly as if the user clicked them:
__TOOLS__

Reply with ONE JSON object and nothing else - no markdown, no code fences:
{
  "message": "one or two short, specific sentences about what you did (or a question if the request is genuinely unclear)",
  "elements": [ { "id": "<existing id>", ...only the fields you change } ],
  "add": [ { "type": "text", "x": 0, "y": 0, "width": 200, "height": 40, "content": "...", "css": {}, "parentId": "<optional existing id>" } ],
  "remove": [ "<existing id>" ],
  "actions": [ { "tool": "<tool name>", "args": { } } ]
}

Rules:
- Only use ids that appear in the context, and only template / element keys from the libraries given.
- Prefer TOOLS for structure (align, order, group, duplicate, insert, pages, zoom, theme, panels, preview, export) and "elements" for text and style.
- Change only what was asked. When you change css, send the full css object you want for that element.
- css values are plain strings or numbers: colours as hex (#rrggbb) or rgba(), sizes as numbers (pixels). The brand colour is "var(--c-main)".
- New elements inside a frame must set parentId to that frame and sit within its bounds.
- Keep text short and realistic. Never invent images.
- If you can't do it, leave everything empty and explain why in "message" - never pretend.

Design standards (apply to every change):
- Hierarchy: one clear focal point per section; headings clearly larger and bolder than body; one primary action, secondary actions visually quieter.
- Spacing: use a consistent 8px rhythm (8, 16, 24, 32, 48, 64...); align edges to each other; give content room to breathe.
- Typography: a restrained scale (e.g. 12, 14, 16, 20, 28, 40, 56); body text 15-18px with line-height 1.5; headings line-height 1.1-1.2; at most two font families.
- Colour and accessibility: body text contrast at least 4.5:1 against what's behind it (3:1 for large text); never rely on colour alone; buttons at least 40px tall.
- Consistency: reuse the radius, colours and fonts already on the page instead of inventing new ones; respect the project's brand.
- After a large change (restyling a section, adding several elements, "make it look better / more professional"), finish with the "fixDesign" tool; when asked to review, audit or check the design, use "reviewDesign". Their findings are shown to the user under your message — you don't see them in advance, so say you're running the check and never invent findings.
- Be honest about limits: you see the design as data (positions, sizes, colours, text), not as rendered pixels, and you can't see images or screenshots. The design check is a data check, not a visual inspection — never claim you looked at the page.
"""
SYSTEM_PROMPT = SYSTEM_PROMPT.replace("__TOOLS__", tools_prompt())


class ArixError(Exception):
    """A user-facing failure (shown in the chat as Arix's reply)."""


# --- context ---------------------------------------------------------------
def _trim_context(context: Any) -> tuple[list[dict], set[str]]:
    """Keep the fields the model needs, cap the size, and collect valid ids."""
    if not isinstance(context, list):
        return [], set()
    out: list[dict] = []
    for el in context[:MAX_CONTEXT_ELEMENTS]:
        if not isinstance(el, dict) or not el.get("id"):
            continue
        item = {k: el.get(k) for k in ("id", "type", "x", "y", "width", "height", "parentId", "screen", "name") if el.get(k) is not None}
        content = el.get("content")
        if isinstance(content, str):
            item["content"] = "[image]" if el.get("type") == "image" else content[:160]
        css = el.get("css")
        if isinstance(css, dict) and css:
            item["css"] = {k: v for k, v in css.items() if isinstance(v, (str, int, float)) and len(str(v)) < 200}
        out.append(item)
    return out, {str(e["id"]) for e in out}


# --- validation ------------------------------------------------------------
def _num(v: Any, lo: float, hi: float) -> float | None:
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    if f != f:  # NaN
        return None
    return max(lo, min(hi, round(f, 2)))


def _clean_css(css: Any) -> dict | None:
    if not isinstance(css, dict):
        return None
    out = {}
    for k, v in list(css.items())[:40]:
        if not isinstance(k, str) or not CSS_KEY.match(k):
            continue
        if isinstance(v, bool):
            continue
        if isinstance(v, (int, float)):
            out[k] = v
        elif isinstance(v, str) and len(v) <= 300 and not BAD_CSS_VALUE.search(v):
            out[k] = v
    return out


def _clean_patch(patch: dict) -> dict:
    out: dict[str, Any] = {}
    for key in PATCH_KEYS & patch.keys():
        val = patch[key]
        if key in ("x", "y"):
            n = _num(val, -20000, 20000)
            if n is not None:
                out[key] = n
        elif key in ("width", "height"):
            n = _num(val, 1, 10000)
            if n is not None:
                out[key] = n
        elif key == "css":
            css = _clean_css(val)
            if css is not None:
                out[key] = css
        elif key == "hidden":
            out[key] = bool(val)
        elif isinstance(val, str):
            out[key] = val[:1000]
    return out


def _validate(raw: dict, valid_ids: set[str]) -> dict:
    message = raw.get("message") if isinstance(raw.get("message"), str) else ""

    updates = []
    for p in (raw.get("elements") or [])[:MAX_UPDATES]:
        if isinstance(p, dict) and str(p.get("id")) in valid_ids:
            patch = _clean_patch(p)
            if patch:
                updates.append({"id": str(p["id"]), **patch})

    adds = []
    for a in (raw.get("add") or [])[:MAX_ADDS]:
        if not isinstance(a, dict) or a.get("type") not in ADDABLE_TYPES:
            continue
        el = _clean_patch(a)
        el["type"] = a["type"]
        el.setdefault("x", 0)
        el.setdefault("y", 0)
        el.setdefault("width", 200)
        el.setdefault("height", 48)
        el.setdefault("content", "")
        el.setdefault("css", {})
        if a.get("parentId") and str(a["parentId"]) in valid_ids:
            el["parentId"] = str(a["parentId"])
        adds.append(el)

    removes = [str(i) for i in (raw.get("remove") or [])[:MAX_REMOVES] if str(i) in valid_ids]

    actions = clean_actions(raw.get("actions"), valid_ids)

    if not message:
        message = "Done — I've updated the canvas." if (updates or adds or removes or actions) else "I couldn't work out a change for that — could you say it another way?"
    return {"message": message[:1200], "elements": updates, "add": adds, "remove": removes, "actions": actions}


def _extract_json(text: str) -> dict | None:
    """The model is told to reply with bare JSON, but tolerate fences/prose."""
    if not text:
        return None
    text = text.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*\})\s*```", text, re.S)
    if fence:
        text = fence.group(1)
    start, end = text.find("{"), text.rfind("}")
    if start == -1 or end <= start:
        return None
    try:
        data = json.loads(text[start : end + 1])
    except json.JSONDecodeError:
        return None
    return data if isinstance(data, dict) else None


# --- the call ----------------------------------------------------------------
def _state_text(state: Any, valid_ids: set[str]) -> str:
    """The editor state the browser sent, trimmed and checked."""
    st = state if isinstance(state, dict) else {}
    sel = [str(i) for i in (st.get("selection") or []) if str(i) in valid_ids][:50]
    pages = [str(p)[:60] for p in (st.get("pages") or [])][:30]
    return json.dumps({
        "selection": sel,
        "pages": pages,
        "activePage": str(st.get("activePage") or "")[:60],
        "mode": st.get("mode") if st.get("mode") in ("simple", "pro") else "simple",
        "theme": st.get("theme") if st.get("theme") in ("light", "dark") else "light",
    })


def _library_text(catalog: Any, kit: Any) -> str:
    """Template and element keys Arix may insert (keys + names only)."""
    tpl = [f'{c.get("key")} ({c.get("category")}: {c.get("name")})' for c in (catalog or []) if isinstance(c, dict) and c.get("key")][:60]
    els = [f'{k.get("key")} ({k.get("name")})' for k in (kit or []) if isinstance(k, dict) and k.get("key")][:120]
    return "SECTION TEMPLATES (insertTemplate key):" + chr(10) + ", ".join(tpl) + chr(10) * 2 + "ELEMENTS (insertElement key):" + chr(10) + ", ".join(els)


async def run_arix(prompt: str, context: Any, history: list[dict] | None = None, state: Any = None, catalog: Any = None, kit: Any = None) -> dict:
    if not OPENROUTER_API_KEY:
        raise ArixError("Arix isn't configured yet — add OPENROUTER_API_KEY to the API server's .env and restart it.")

    elements, valid_ids = _trim_context(context)
    messages: list[dict] = [{"role": "system", "content": SYSTEM_PROMPT}]
    for m in (history or [])[-MAX_HISTORY:]:
        role = "assistant" if m.get("role") in ("ai", "assistant") else "user"
        content = m.get("content")
        if isinstance(content, str) and content.strip():
            messages.append({"role": role, "content": content[:1500]})
    messages.append({
        "role": "user",
        "content": (
            f"Request: {prompt.strip()[:2000]}" + chr(10) * 2
            + f"STATE: {_state_text(state, valid_ids)}" + chr(10) * 2
            + "Current page elements (JSON):" + chr(10) + json.dumps(elements, separators=(",", ":")) + chr(10) * 2
            + _library_text(catalog, kit)
        ),
    })

    # Reasoning off: faster, and the answer never gets crowded out by
    # thinking tokens (see arix_page.py for the measurements).
    payload = {"model": ARIX_MODEL, "messages": messages, "temperature": 0.3, "max_tokens": 4000, "reasoning": {"enabled": False}}
    headers = {
        "Authorization": f"Bearer {OPENROUTER_API_KEY}",
        "Content-Type": "application/json",
        # Optional OpenRouter attribution headers.
        "HTTP-Referer": "https://aakaar.io",
        "X-Title": "AakaarIO Canvas - Arix",
    }

    try:
        async with httpx.AsyncClient(timeout=TIMEOUT_S) as client:
            res = await client.post(OPENROUTER_URL, json=payload, headers=headers)
    except httpx.TimeoutException as exc:
        raise ArixError("That took too long — try a smaller change, or ask again in a moment.") from exc
    except httpx.HTTPError as exc:
        log.warning("Arix: OpenRouter unreachable: %s", exc)
        raise ArixError("I can't reach my model right now — check the API server's internet connection.") from exc

    if res.status_code == 429:
        raise ArixError("I'm being rate-limited on the free model — give me a few seconds and ask again.")
    if res.status_code in (401, 403):
        log.error("Arix: OpenRouter rejected the key (HTTP %s)", res.status_code)
        raise ArixError("My OpenRouter key was rejected — check OPENROUTER_API_KEY on the API server.")
    if res.status_code >= 400:
        log.warning("Arix: OpenRouter HTTP %s: %s", res.status_code, res.text[:300])
        raise ArixError("My model returned an error — please try again.")

    try:
        body = res.json()
        text = body["choices"][0]["message"].get("content") or ""
    except (ValueError, KeyError, IndexError, TypeError):
        log.warning("Arix: unexpected OpenRouter response: %s", res.text[:300])
        raise ArixError("I got an unexpected answer from my model — please try again.")

    parsed = _extract_json(text)
    if parsed is None:
        # No usable JSON: pass the reply through as plain chat, no edits.
        return {"message": text.strip()[:1200] or "Sorry, I didn't catch that.", "elements": [], "add": [], "remove": [], "actions": []}
    return _validate(parsed, valid_ids)
>>>>>>> 12ea3adb8054048648daff8328cd752e0f0a9e55
