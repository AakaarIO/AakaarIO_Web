"""Which Gemini model does which kind of work, and what it used.

Measured on Nova's own tasks, 15 Dec 2026 (docs/NOVA_SETUP.md has the numbers):
the small model picks the right lookups and builds automations correctly in one
to five seconds, so it does all of that. A larger one weighs the facts better,
so it writes the answers that need judgement. It is slower and sometimes
overloaded, so it gets a time limit and has others behind it.

A step is "<job>.<part>". Override any of them without a release:
ORION_NOVA_MODELS='{"analysis.answer": ["gemini-4-hydrogen"]}'

With a Sarvam key (ORION_SARVAM_API_KEY) Nova uses Sarvam 105B for every step
(SARVAM_STEPS), through Sarvam's Responses API. Measured 26 Dec 2026 with Nova's
own request: it picks its lookups, all at once, in under a second and answers
from them in about a second at any thinking level, so the levels follow the
ones below. Nothing stands behind it: a busy moment is retried, not sent to
another company's model.

With an OpenAI key (ORION_OPENAI_API_KEY) Nova uses GPT-6 Luna instead, through
the Responses API (OPENAI_STEPS). One model does every step; what changes is how
hard it thinks. Measured 23 Dec 2026 on Nova's lookups: picking lookups takes
1.5 to 5 seconds at any effort and asks for all of them at once, so gathering
thinks little; answers that need judgement think more. GPT-5.6 Luna stands
behind it when it is busy.
"""

from __future__ import annotations

import logging
import re
import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date
from typing import Any

from sqlalchemy import text

from shared.config.settings import get_settings
from shared.db.session import get_sessionmaker
from shared.integrations import gemini, openai_responses

log = logging.getLogger("orion.nova")
LITE, LITE_OLD = "gemini-3.5-flash-lite", "gemini-3.1-flash-lite"
FLASH, LARGE = "gemini-3.6-flash", "gemini-4-hydrogen"
LUNA, LUNA_OLD = "gpt-6-luna", "gpt-5.6-luna"
SARVAM_105B = "sarvam-105b"


@dataclass(frozen=True)
class Step:
    models: tuple[str, ...]  # in order: the next is used when one is busy or slow
    temperature: float = 0.2
    thinking: str | None = None  # LOW, MEDIUM, HIGH; None: the model's own default
    max_tokens: int = 4096


STEPS: dict[str, Step] = {
    "quick.gather": Step((LITE, LITE_OLD, FLASH)),
    "quick.answer": Step((LITE, LITE_OLD, FLASH)),
    "analysis.gather": Step((LITE, LITE_OLD, FLASH)),
    "analysis.answer": Step((FLASH, LARGE, LITE), thinking="LOW"),
    "code.gather": Step((LITE, LITE_OLD, FLASH)),
    "code.answer": Step((FLASH, LARGE, LITE), thinking="LOW", max_tokens=6144),
    "act.gather": Step((FLASH, LITE, LARGE), temperature=0.1),
    "act.answer": Step((FLASH, LARGE, LITE), temperature=0.1, thinking="LOW"),
    "build.first": Step((LITE, FLASH, LARGE), temperature=0.1),
    "build.fix": Step((FLASH, LARGE, LITE), temperature=0.1, thinking="LOW"),
    "write.text": Step((LITE, LITE_OLD, FLASH), temperature=0.7),
}
GPT = (LUNA, LUNA_OLD)
OPENAI_STEPS: dict[str, Step] = {
    "quick.gather": Step(GPT, thinking="LOW"),
    "quick.answer": Step(GPT, thinking="LOW"),
    "analysis.gather": Step(GPT, thinking="LOW"),
    "analysis.answer": Step(GPT, thinking="MEDIUM"),
    "code.gather": Step(GPT, thinking="LOW"),
    "code.answer": Step(GPT, thinking="MEDIUM", max_tokens=6144),
    # Planning changes: getting people and names right matters more than speed.
    "act.gather": Step(GPT, thinking="LOW"),
    "act.answer": Step(GPT, thinking="MEDIUM"),
    "build.first": Step(GPT, thinking="LOW"),
    "build.fix": Step(GPT, thinking="MEDIUM"),
    "write.text": Step(GPT, thinking="LOW"),
}
SARVAM_STEPS: dict[str, Step] = {
    name: Step((SARVAM_105B,), s.temperature, s.thinking, s.max_tokens)
    for name, s in OPENAI_STEPS.items()
}
JOBS = {
    "quick": ("Quick answers", "Finding tasks, deals, leads, people and dates"),
    "analysis": ("Analysis", "Briefs, comparisons, and what to do first"),
    "code": ("Code and GitHub", "Questions about your repositories"),
    "act": ("Doing things", "Planning teams, tasks, sessions and meetings to run"),
    "build": ("Building automations", "Turning a description into steps"),
    "write": ("Writing in automations", "Text written by the Nova step"),
}


def provider() -> str:
    """ "sarvam", "openai" or "google": whose models Nova uses (ORION_NOVA_PROVIDER)."""
    chosen = get_settings().nova_provider.strip().lower()
    if chosen in ("sarvam", "openai", "google"):
        return chosen
    if openai_responses.sarvam_configured():
        return "sarvam"
    return "openai" if openai_responses.openai_configured() else "google"


def step(name: str) -> Step:
    s = {"sarvam": SARVAM_STEPS, "openai": OPENAI_STEPS}.get(provider(), STEPS)[name]
    other = get_settings().nova_models.get(name)
    return s if not other else Step(tuple(other), s.temperature, s.thinking, s.max_tokens)


# ── which kind of question is it? ─────────────────────────────────────────
# Rules, not a model call: instant, free, and the same question always goes the
# same way. A wrong guess costs a little speed or depth, never a wrong lookup:
# every kind has the same lookups.
_CODE = re.compile(
    r"\b(repo(sitor(y|ies))?|github|code(base)?|commits?|pull requests?|prs?|merge[ds]?|branch(es)?|"
    r"functions?|files?|source|readme|release notes?|changelog|api endpoints?|class(es)?)\b", re.I,
)  # fmt: skip
_JUDGE = re.compile(
    r"\b(brief(ing)?|summar\w+|why|compare|comparison|analy[sz]\w+|trends?|slipping|risks?|at risk|"
    r"priorit\w+|recommend\w*|should|insights?|explain|strateg\w+|improve|better|worst|best|attention|"
    r"going|doing|perform\w*|forecast|predict\w*|what next|do first|start with|plan (my|the|our)|"
    r"overview|status report|health|bottleneck\w*|workload|behind|falling)\b", re.I,
)  # fmt: skip


_ACT = re.compile(
    r"\b(create|make|add|assign|give|reassign|schedule|book|set up|start|move|rename|put|invite|"
    r"new team|new task|new session)\b", re.I,
)


def job_for(question: str, *, has_code: bool) -> str:
    if _ACT.search(question) and not question.rstrip().endswith("?"):
        return "act"
    if has_code and _CODE.search(question):
        return "code"
    if _JUDGE.search(question) or len(question) > 220 or question.count("?") > 1:
        return "analysis"
    return "quick"


# ── use ───────────────────────────────────────────────────────────────────
@dataclass
class Used:
    job: str
    turn: gemini.Turn


_ADD = text(
    "INSERT INTO nova_model_usage (workspace_id, month, job, model, calls, failed, tokens_in, tokens_out, tokens_cached, ms) "
    "VALUES (:w, :m, :job, :model, :calls, :failed, :tin, :tout, :cached, :ms) "
    "ON CONFLICT (workspace_id, month, job, model) DO UPDATE SET "
    "calls = nova_model_usage.calls + excluded.calls, failed = nova_model_usage.failed + excluded.failed, "
    "tokens_in = nova_model_usage.tokens_in + excluded.tokens_in, tokens_out = nova_model_usage.tokens_out + excluded.tokens_out, "
    "tokens_cached = nova_model_usage.tokens_cached + excluded.tokens_cached, ms = nova_model_usage.ms + excluded.ms, updated_at = now()"
)


async def record(workspace_id: uuid.UUID, month: date, used: Iterable[Used]) -> None:
    """Count every call to every model, the ones that gave up included."""
    rows: list[dict[str, Any]] = []
    for u in used:
        base = {"w": workspace_id, "m": month, "job": u.job}
        rows += [
            {**base, "model": m[:60], "calls": 0, "failed": 1, "tin": 0, "tout": 0, "cached": 0, "ms": 0}
            for m in u.turn.gave_up
        ]
        if u.turn.model:
            rows.append({
                **base, "model": u.turn.model[:60], "calls": 1, "failed": 0, "tin": u.turn.tokens_in,
                "tout": u.turn.tokens_out, "cached": u.turn.tokens_cached, "ms": u.turn.ms,
            })  # fmt: skip
    if not rows:
        return
    try:
        async with get_sessionmaker()() as db:
            for row in sorted(rows, key=lambda r: (r["job"], r["model"])):  # one order: no deadlocks
                await db.execute(_ADD, row)
            await db.commit()
    except Exception:  # never lose an answer over its bookkeeping
        log.exception("nova: usage wasn't recorded")


__all__ = ["JOBS", "OPENAI_STEPS", "SARVAM_STEPS", "STEPS", "Step", "Used", "job_for", "provider", "record", "step"]
