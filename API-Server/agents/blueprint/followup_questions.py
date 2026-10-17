# agents/blueprint/followup_questions.py
# BP-T10 — Follow-up Questions Sub-module
# Purpose: After the first blueprint, ask the user a few short questions
#          (with tap-able answers) to fill in context the description left
#          out — payments, accounts, audience, scale, etc.
#          Each answer can switch recommended product features on or off;
#          the UI maps features to tech and re-runs the blueprint with the
#          answers appended to the description.
# Acceptance criteria:
#   - Returns 1–5 questions, never ones already answered
#   - Every question has 2–4 options; option features are from FEATURES only
#   - Plain, non-technical wording (the audience is non-developers)
#   - Malformed LLM output is cleaned or dropped, never passed through raw

import logging
import re

logger = logging.getLogger("followup_questions")

# Features the UI knows how to show and map to tech. Keep in sync with
# UI-Server/app/prompt-entry/_components/blueprint.js (FEATURES).
FEATURES = (
    "user_accounts", "social_login", "roles_permissions", "payments",
    "subscriptions", "reviews", "search_filters", "notifications", "email",
    "messaging", "realtime_updates", "admin_dashboard", "analytics",
    "file_uploads", "maps", "calendar_booking", "multi_language", "seo",
    "blog_cms", "contact_form", "newsletter", "inventory", "shipping",
)

# Discovery topics the UI walks through (UI-Server/app/prompt-entry/
# _components/discovery.js TOPICS). Used to steer the next question.
TOPICS = {
    "business": "what the product is for and the business it serves",
    "users": "who uses it day to day",
    "features": "which features the first release needs",
    "flows": "the first journey someone takes through it",
    "auth": "how people sign in",
    "roles": "roles and what each can see or change",
    "database": "which records it has to keep",
    "frontend": "what the main screen shows first",
    "design": "the look and feel",
    "apis": "outside services and integrations",
    "backend": "background jobs, live updates and webhooks",
    "technical": "devices and platforms",
    "goals": "what success looks like in three months",
    "scale": "how many people will use it",
    "deployment": "where it is hosted",
    "constraints": "deadlines, budget, privacy or other limits",
    "offer": "what the business offers and the problem it solves",
    "existing": "whether it's a new business or an existing one (and any current site)",
    "brand": "existing brand assets, logo, colours or reference sites",
    "launch": "what to look after once it's live (monitoring, SEO, analytics)",
}

MAX_QUESTIONS = 5
MAX_OPTIONS = 4
MAX_QUESTION_CHARS = 140
MAX_LABEL_CHARS = 48

SYSTEM_PROMPT_BODY = """
You are the Blueprint Agent's follow-up interviewer for a no-code app builder.
The person you are talking to is NOT technical. After reading their idea and a
first draft of the plan, ask a few short questions that would most change what
gets built. Good topics: who uses it, accounts and sign-in, payments or
subscriptions, what people can create or upload, notifications, search,
languages, admin needs, scale. Skip anything the description already answers
and anything listed under ALREADY ANSWERED.

Return ONLY valid JSON in this exact format:
{
  "questions": [
    {
      "id": "payments",
      "question": "Will people pay inside the app?",
      "why": "Decides whether we add checkout and payouts.",
      "options": [
        {"label": "Yes, one-off payments", "features_on": ["payments"], "features_off": []},
        {"label": "Yes, monthly plans", "features_on": ["subscriptions", "payments"], "features_off": []},
        {"label": "No payments", "features_on": [], "features_off": ["payments", "subscriptions"]}
      ],
      "allow_custom": true
    }
  ]
}

Rules:
- 3 to 5 questions, most important first
- "id" is a short snake_case topic name, unique per question
- "question" is one plain sentence, under 120 characters, no jargon
- "why" is one short plain sentence saying what the answer changes
- 2 to 4 options per question, each label under 40 characters
- features_on / features_off may only use these values:
  {features}
- return ONLY the JSON object, nothing else
"""


def _snake(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "_", str(text).lower()).strip("_")
    return s[:40] or "question"


def _clip(text, limit: int) -> str:
    s = re.sub(r"\s+", " ", str(text or "")).strip()
    return s if len(s) <= limit else s[: limit - 1].rstrip() + "…"


def _features(values) -> list[str]:
    if not isinstance(values, list):
        return []
    out = []
    for v in values:
        f = _snake(v)
        if f in FEATURES and f not in out:
            out.append(f)
    return out


def sanitize_questions(raw, answered_ids=(), limit: int = MAX_QUESTIONS) -> list[dict]:
    """
    Cleans the LLM's JSON into the shape the UI expects. Drops questions that
    are malformed, duplicated or already answered; clips long text; keeps
    only known feature values. Pure (no I/O) so it can be unit-tested.
    """
    items = raw.get("questions") if isinstance(raw, dict) else raw
    if not isinstance(items, list):
        return []

    seen = {_snake(a) for a in answered_ids}
    cleaned: list[dict] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        text = _clip(item.get("question"), MAX_QUESTION_CHARS)
        if not text:
            continue
        qid = _snake(item.get("id") or text)
        if qid in seen:
            continue

        options = []
        for opt in item.get("options") or []:
            if isinstance(opt, str):
                opt = {"label": opt}
            if not isinstance(opt, dict):
                continue
            label = _clip(opt.get("label"), MAX_LABEL_CHARS)
            if not label or any(o["label"].lower() == label.lower() for o in options):
                continue
            options.append({
                "label": label,
                "features_on": _features(opt.get("features_on")),
                "features_off": _features(opt.get("features_off")),
            })
            if len(options) == MAX_OPTIONS:
                break
        if len(options) < 2:
            continue

        seen.add(qid)
        cleaned.append({
            "id": qid,
            "question": text,
            "why": _clip(item.get("why"), MAX_QUESTION_CHARS),
            "options": options,
            "allow_custom": item.get("allow_custom", True) is not False,
        })
        if len(cleaned) == limit:
            break
    return cleaned


def build_prompt(safe_input: str, system_type: str, entities: list[str],
                 answered: list[dict], limit: int,
                 focus_topics: list[str] | None = None) -> str:
    lines = [
        "Ask follow-up questions about this app idea.",
        "",
        safe_input,
        "",
        f"FIRST DRAFT: product type {system_type or 'unknown'}"
        + (f"; data it manages: {', '.join(entities[:12])}" if entities else ""),
    ]
    if answered:
        lines += ["", "ALREADY ANSWERED (do not ask again):"]
        for a in answered[:20]:
            lines.append(f"- [{_snake(a.get('id') or a.get('question'))}] "
                         f"{_clip(a.get('question'), 140)} -> {_clip(a.get('answer'), 140)}")
    focus = [t for t in (focus_topics or []) if t in TOPICS]
    if focus:
        lines += ["", "ASK ABOUT THESE TOPICS, in this order (one question each, "
                      "tailored to the idea and to the answers above):"]
        lines += [f"- {t}: {TOPICS[t]}" for t in focus]
    lines += ["", f"Return at most {limit} questions as JSON."]
    return "\n".join(lines)


async def generate_followups(
    user_request: str,
    system_type: str = "",
    entities: list[str] | None = None,
    answered: list[dict] | None = None,
    limit: int = 4,
    user_id: str = "anonymous",
    focus_topics: list[str] | None = None,
) -> list[dict]:
    """
    Asks Gemini for follow-up questions and returns them cleaned.

    Raises:
        ValueError if Gemini is unavailable or returns nothing usable
    """
    # Imported here so sanitize_questions() stays testable without the
    # Gemini SDK installed.
    from utils.llm_provider import LLMProviderInterface
    from utils.prompt_safety import wrap_user_input, get_safety_system_instruction

    answered = answered or []
    limit = max(1, min(int(limit or 4), MAX_QUESTIONS))
    llm = LLMProviderInterface()
    system = get_safety_system_instruction() + SYSTEM_PROMPT_BODY.replace(
        "{features}", ", ".join(FEATURES))
    prompt = build_prompt(
        wrap_user_input(user_request, user_id=user_id),
        system_type, entities or [], answered, limit, focus_topics,
    )

    try:
        raw = await llm.generate_json(prompt=prompt, system_instruction=system,
                                      temperature=0.4)
    except Exception as e:
        logger.error(f"[followup_questions] LLM call failed: {e}")
        raise ValueError(f"Follow-up questions unavailable: {e}")

    answered_ids = [a.get("id") or a.get("question") or "" for a in answered]
    questions = sanitize_questions(raw, answered_ids, limit)
    if not questions:
        raise ValueError("Follow-up questions: model returned no usable questions")

    logger.info(f"[followup_questions] {len(questions)} questions for "
                f"'{user_request[:50]}' ({system_type})")
    return questions
