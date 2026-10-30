# app/core/frontend_gen/arix_page.py
#
# Arix's page builder: "create a beautiful landing page for …"
#
#   1. RESEARCH — one web-search call (OpenRouter's `web` plugin) for
#      reference landing pages in the user's niche, distilled into design
#      insights plus the sources it cited. If search is unavailable (no
#      credits, network), Arix falls back to his own design knowledge.
#   2. PLAN     — the model picks sections from the editor's professional
#      template library (the catalog the browser sends: each template's key
#      and its text slots, in order) and writes real copy for every slot,
#      plus an accent colour.
#   3. BUILD    — happens in the browser: it instantiates those templates,
#      fills in the copy, applies the accent and stacks them into a page.
#      Building from vetted templates looks far better than asking a small
#      model to place hundreds of boxes by hand.
#
# Everything the model returns is validated: template keys must exist in the
# catalog, copy is trimmed and matched to the slot count, the accent must be
# a #rrggbb colour, and source links must be http(s).

from __future__ import annotations

import json
import logging
import re
from typing import Any

import httpx

from app.core.config import ARIX_MODEL, OPENROUTER_API_KEY
from app.core.frontend_gen.arix_agent import OPENROUTER_URL, ArixError, _extract_json
from app.core.llm.prompt_cache import with_provider_cache
from app.ace import adapters as ace_adapters  # usage metering (app/ace)
from app.ace.models import now as _ace_now
from app.utils.prompt_safety import harden_untrusted

log = logging.getLogger("aakaario.arix")

PAGE_INTENT = re.compile(
    r"\b(?:create|build|design|generate|craft|(?:make|need|want|give)\s+(?:me\s+)?(?:a|an|my|new|our))\b"
    r".{0,60}\b(?:landing\s*page|web\s*site|website|home\s*page|homepage|web\s*page|webpage|site)\b",
    re.I | re.S,
)
HEX = re.compile(r"^#[0-9a-fA-F]{6}\Z")
MAX_SECTIONS = 10


def is_page_request(prompt: str) -> bool:
    return bool(PAGE_INTENT.search(prompt or ""))


async def _chat(messages: list[dict], *, max_tokens: int, web: bool = False) -> dict:
    """One OpenRouter call; returns the raw JSON body. Raises ArixError."""
    if not OPENROUTER_API_KEY:
        raise ArixError("Arix isn't configured yet — add OPENROUTER_API_KEY to the API server's .env and restart it.")
    # Reasoning OFF. north-mini-code reasons by default and ignores effort /
    # budget limits: it spent 6-8k tokens thinking (45-60s) and sometimes ran
    # out before answering. With reasoning disabled it returns a valid plan in
    # ~6s — this is structured fill-in work that doesn't need deliberation.
    payload: dict[str, Any] = {
        "model": ARIX_MODEL,
        "messages": with_provider_cache(messages, ARIX_MODEL),
        "temperature": 0.5,
        "max_tokens": max_tokens,
        "reasoning": {"enabled": False},
    }
    if web:
        payload["plugins"] = [{"id": "web", "max_results": 5}]
    headers = {
        "Authorization": f"Bearer {OPENROUTER_API_KEY}",
        "Content-Type": "application/json",
        "HTTP-Referer": "https://aakaar.io",
        "X-Title": "AakaarIO Canvas - Arix",
    }
    started = _ace_now()
    try:
        async with httpx.AsyncClient(timeout=120.0) as client:
            res = await client.post(OPENROUTER_URL, json=payload, headers=headers)
        ace_adapters.report_openrouter(ARIX_MODEL, "arix_page", json.dumps(messages)[:200000], response=res, started_at=started)
    except httpx.TimeoutException as exc:
        ace_adapters.report_openrouter(ARIX_MODEL, "arix_page", "", error=exc, started_at=started)
        raise ArixError("That took too long — please try again in a moment.") from exc
    except httpx.HTTPError as exc:
        ace_adapters.report_openrouter(ARIX_MODEL, "arix_page", "", error=exc, started_at=started)
        raise ArixError("I can't reach my model right now — check the API server's internet connection.") from exc
    if res.status_code == 429:
        raise ArixError("I'm being rate-limited on the free model — give me a few seconds and ask again.")
    if res.status_code == 402:
        raise ArixError("The OpenRouter account is out of credits for that request.")
    if res.status_code in (401, 403):
        raise ArixError("My OpenRouter key was rejected — check OPENROUTER_API_KEY on the API server.")
    if res.status_code >= 400:
        log.warning("Arix: OpenRouter HTTP %s: %s", res.status_code, res.text[:300])
        raise ArixError("My model returned an error — please try again.")
    try:
        return res.json()
    except ValueError as exc:
        raise ArixError("I got an unexpected answer from my model — please try again.") from exc


async def _research(prompt: str) -> tuple[str | None, list[dict]]:
    """Web research → (insights text, [{title, url}]). Never raises."""
    # Reference sites the user named ("like https://linear.app") are studied
    # first — for their structure and hierarchy, not copied.
    refs = re.findall(r"https?://[^\s\"'<>)]+", prompt or "")[:3]
    ref_line = (
        f"The client gave these reference sites — study them first for layout, hierarchy, tone and section order "
        f"(take the ideas, don't copy them): {', '.join(refs)}. "
        if refs
        else ""
    )
    messages = [
        {"role": "system", "content": "You are a senior web designer researching reference landing pages before designing one. Be concrete and brief."},
        {
            "role": "user",
            "content": (
                f'The client asked: "{harden_untrusted(prompt, limit=400)}".\n'
                f"{ref_line}"
                "Search the web for excellent, modern landing pages and design write-ups in this niche. "
                "Reply with 6-8 short bullet points covering: the best section order, hero headline angles, "
                "what to show as social proof, key features or offers to highlight, CTA wording, and the colour mood. "
                "Cite sources."
            ),
        },
    ]
    try:
        body = await _chat(messages, max_tokens=1200, web=True)
    except ArixError as err:
        log.info("Arix research skipped: %s", err)
        return None, []
    msg = (body.get("choices") or [{}])[0].get("message") or {}
    sources: list[dict] = []
    seen: set[str] = set()
    for a in msg.get("annotations") or []:
        c = a.get("url_citation") or {}
        url = c.get("url")
        if isinstance(url, str) and url.startswith(("http://", "https://")) and url not in seen:
            seen.add(url)
            sources.append({"title": (c.get("title") or url)[:120], "url": url[:500]})
    text = (msg.get("content") or "").strip()
    return (text[:4000] or None), sources[:6]


# The design directions Arix chooses between (the browser applies them as
# tokens: fonts, corner radius, motion). Fonts must be ones the editor loads.
STYLES = {
    "minimal-light": "clean, airy, light backgrounds, restrained accent — SaaS, tools, productivity",
    "bold-dark": "dark backgrounds, high contrast, glowing accent — developer tools, AI, crypto, gaming",
    "editorial": "serif headlines, generous whitespace, light — agencies, publishing, luxury, portfolios",
    "corporate": "structured, trustworthy, light — finance, B2B, health, legal, education",
    "playful": "rounded, friendly, colourful accent, light — consumer apps, kids, food, community",
    "tech-mono": "dark, technical, monospace details — APIs, infrastructure, security",
}
FONTS = [
    "Inter", "DM Sans", "Poppins", "Montserrat", "Nunito", "Open Sans", "Raleway", "Space Grotesk", "Roboto",
    "Playfair Display", "Lora", "Merriweather", "Bebas Neue", "Oswald", "JetBrains Mono",
]
BODY_FONTS = {"Inter", "DM Sans", "Poppins", "Montserrat", "Nunito", "Open Sans", "Raleway", "Space Grotesk", "Roboto", "Lora", "Merriweather"}
RADII = ("sharp", "soft", "round")
MOTIONS = ("none", "subtle", "lively")

PAGE_SYSTEM = """You are Arix, a senior product designer and frontend engineer. You design landing pages by first setting a design direction, then choosing sections from a library of professional templates and writing the copy for them.

Work like a senior designer: understand the product, its audience and the one action the page must drive; pick a visual direction that fits the brand (not a generic default); then build a page with a clear hierarchy that leads to that action.

You get: the client's request, research insights from reference sites (may be missing), project context (may be missing), and the TEMPLATE CATALOG. Each template has a key, a category, a name, and "slots": the template's text items in order, each shown as its placeholder text followed by its character budget, e.g. "Most popular (max 20)".

Reply with ONE JSON object only — no markdown, no code fences:
{
  "message": "2-3 friendly sentences: what you built and why (mention the direction and 1-2 research insights you used)",
  "direction": {
    "brief": { "product": "what it is, 1 line", "audience": "who it's for", "goal": "the one action the page drives", "tone": "2-3 adjectives" },
    "style": "__STYLES__",
    "fonts": { "heading": "<font>", "body": "<font>" },
    "radius": "sharp | soft | round",
    "motion": "none | subtle | lively",
    "rationale": "one sentence: why this direction suits this product and audience"
  },
  "page": {
    "name": "short page name",
    "accent": "#rrggbb — a vibrant, mid-tone brand colour that fits the business and reads on BOTH white and near-black backgrounds (never near-black, near-white or grey)",
    "sections": [ { "template": "<template key>", "texts": ["copy for slot 1", "copy for slot 2"] } ]
  }
}

Rules:
- 5 to 9 sections in a sensible landing-page order: a navigation template first, then a hero, then whatever fits (features, stats, pricing, testimonials, faq, cta, contact), and a footer template last.
- Use each template key exactly as given in the catalog.
- "texts" must have the SAME number of items as that template's slots, in the same order. Write real, specific copy for this business; stay within each slot's character budget — the boxes are sized for it, and longer copy is cut (headings short, badges and labels 1-3 words, prices like "$29"). Use null to keep a placeholder unchanged.
- Replace placeholder brand names (like Northwind, Orbit) with the client's brand. Never use lorem ipsum.
- Direction: "style" is one of the listed styles. For dark styles (bold-dark, tech-mono) prefer templates whose name says Dark; for light styles prefer Light ones; keep the page consistent rather than alternating at random.
- Fonts come ONLY from: __FONTS__. Pair a characterful heading font with a highly readable body font (body must be a text face, never Bebas Neue, Oswald, Playfair Display or JetBrains Mono). Display fonts suit bold brands; serifs suit editorial/luxury; geometric sans suits tech.
- "radius": sharp for serious/technical/editorial, soft for most products, round for friendly/consumer. "motion": none for very serious/regulated brands, subtle by default, lively for playful or consumer brands — motion must guide attention, never distract.
- If the project context includes an existing brand (fonts, colours), keep it: use its fonts and its main colour as the accent unless the client explicitly asks for a new look.
- Copy: lead with the outcome for the audience, be specific, one primary CTA repeated consistently, no filler.
""".replace("__STYLES__", " | ".join(STYLES)).replace("__FONTS__", ", ".join(FONTS))


def _pick(value: Any, allowed, default):
    return value if isinstance(value, str) and value in allowed else default


def _short(value: Any, n: int = 120) -> str:
    return value.strip()[:n] if isinstance(value, str) else ""


def _validate_direction(raw: Any) -> dict:
    """Always returns a usable direction — missing or invalid parts get defaults."""
    d = raw if isinstance(raw, dict) else {}
    brief_raw = d.get("brief") if isinstance(d.get("brief"), dict) else {}
    brief = {k: _short(brief_raw.get(k)) for k in ("product", "audience", "goal", "tone")}
    style = _pick(d.get("style"), STYLES, "minimal-light")
    fonts_raw = d.get("fonts") if isinstance(d.get("fonts"), dict) else {}
    heading = _pick(fonts_raw.get("heading"), FONTS, "Space Grotesk")
    body = _pick(fonts_raw.get("body"), BODY_FONTS, "Inter")
    return {
        "brief": brief,
        "style": style,
        "fonts": {"heading": heading, "body": body},
        "radius": _pick(d.get("radius"), RADII, "soft"),
        "motion": _pick(d.get("motion"), MOTIONS, "subtle"),
        "rationale": _short(d.get("rationale"), 240),
    }


def _project_text(project: Any) -> str:
    """Blueprint plan + brand the editor sent, as compact JSON (or '')."""
    if not isinstance(project, dict) or not project:
        return ""
    try:
        return json.dumps(project, ensure_ascii=False, separators=(",", ":"))[:2000]
    except (TypeError, ValueError):
        return ""


def _slot_budget(placeholder: str) -> int:
    """How many characters a slot's box comfortably holds (~1.6x its placeholder)."""
    return max(14, round(len(placeholder) * 1.6))


def _fit(text: str, budget: int) -> str:
    """Keep copy within a slot's budget (with some slack), cutting at a word."""
    text = text.strip()
    if len(text) <= budget * 1.25:
        return text
    cut = text[:budget].rsplit(" ", 1)[0] if " " in text[:budget] else text[:budget]
    return cut.rstrip(" ,;:-–—")


def _validate_page(raw: dict, catalog: dict[str, list[int]]) -> dict | None:
    page = raw.get("page") if isinstance(raw.get("page"), dict) else None
    if not page:
        return None
    sections = []
    for s in (page.get("sections") or [])[:MAX_SECTIONS]:
        if not isinstance(s, dict):
            continue
        key = s.get("template")
        if key not in catalog:
            continue
        budgets = catalog[key]
        slots = len(budgets)
        texts = s.get("texts") if isinstance(s.get("texts"), list) else []
        clean = [(_fit(t, budgets[i]) if isinstance(t, str) and t.strip() else None) for i, t in enumerate(texts[:slots])]
        clean += [None] * (slots - len(clean))
        sections.append({"template": key, "texts": clean})
    if len(sections) < 2:
        return None
    accent = page.get("accent")
    accent = accent if isinstance(accent, str) and HEX.match(accent) else None
    name = page.get("name") if isinstance(page.get("name"), str) else "Landing page"
    return {"name": name[:80], "accent": accent, "sections": sections, "direction": _validate_direction(raw.get("direction"))}


async def run_arix_page(prompt: str, catalog: Any, project: Any = None) -> dict:
    """catalog: [{key, category, name, slots: [placeholder, ...]}] from the browser."""
    entries: list[dict] = []
    slot_budgets: dict[str, list[int]] = {}
    for c in (catalog if isinstance(catalog, list) else [])[:80]:
        if not isinstance(c, dict) or not isinstance(c.get("key"), str):
            continue
        placeholders = [str(x)[:400] for x in (c.get("slots") or [])][:30]
        budgets = [_slot_budget(x) for x in placeholders]
        slot_budgets[c["key"]] = budgets
        slots = [f"{x[:80]} (max {b})" for x, b in zip(placeholders, budgets)]
        entries.append({"key": c["key"], "category": str(c.get("category", ""))[:30], "name": str(c.get("name", ""))[:60], "slots": slots})
    if not entries:
        raise ArixError("I need the template library to build a page — please refresh the editor and try again.")

    insights, sources = await _research(prompt)

    user = (
        f"Client request: {harden_untrusted(prompt, limit=1500)}\n\n"
        f"Research insights from reference sites:\n{insights or '(web research unavailable — use your own design expertise)'}\n\n"
        f"Project context (Blueprint plan / existing brand):\n{_project_text(project) or '(none — new project)'}\n\n"
        f"TEMPLATE CATALOG:\n{json.dumps(entries, ensure_ascii=False, separators=(',', ':'))}"
    )
    # Plan, with one retry: a reasoning model occasionally returns an empty
    # or malformed answer, and a second attempt almost always lands.
    parsed, page, text = None, None, ""
    for attempt in range(2):
        body = await _chat([{"role": "system", "content": PAGE_SYSTEM}, {"role": "user", "content": user}], max_tokens=6000)
        try:
            text = body["choices"][0]["message"].get("content") or ""
        except (KeyError, IndexError, TypeError):
            text = ""
        parsed = _extract_json(text)
        page = _validate_page(parsed, slot_budgets) if parsed else None
        if page:
            break
        log.warning("Arix page plan unusable (attempt %d): %s", attempt + 1, text[:300])
    if not page:
        raise ArixError("I couldn't put a page plan together that time — try again, or describe the business in a bit more detail.")

    message = parsed.get("message") if isinstance(parsed.get("message"), str) else ""
    if not insights:
        message = (message + " (Web research wasn't available this time, so I designed from my own experience.)").strip()
    # Research shapes the plan, but the source links aren't sent to the editor
    # (they were noise in the chat); they're logged for debugging instead.
    if sources:
        log.info("Arix researched %d references for %r", len(sources), page["name"])
    return {
        "message": (message or f"Here's your {page['name']}.")[:1200],
        "page": page,
        "elements": [],
        "add": [],
        "remove": [],
        "actions": [],
    }
