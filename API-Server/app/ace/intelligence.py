# app/ace/intelligence.py
# Prompt Intelligence + Workload Estimator.
#
# Classifies a request by the WORK it asks for — intent, scope, features,
# existing context, agents involved — never by character count alone (a short
# prompt can ask for a whole app; a long one can ask for an explanation). The
# result is the reservation: the maximum likely budget for the task.
#
# Deterministic and local: estimating must not itself spend model tokens.
# Agent count and retry allowance shape the ESTIMATE only; settlement uses the
# measured invocations and never multiplies by agents or retries again.

from __future__ import annotations

import math
import re
from dataclasses import dataclass, field

from sqlmodel import Session

from app.billing import pricebook as pb

from . import calc, config

ESTIMATOR_VERSION = "est-2026-10.1"
SAFETY = 1.5             # reservation headroom over the expected cost (calibrate from beta data)

INTENTS = ("CREATE", "MODIFY", "EXTEND", "DEBUG", "REFACTOR", "REGENERATE", "EXPLAIN", "PLAN")
COMPLEXITY = ("LOW", "MEDIUM", "HIGH", "VERY_HIGH")
_SIZE = {"LOW": "small", "MEDIUM": "normal", "HIGH": "large", "VERY_HIGH": "complex"}

_INTENT_PATTERNS = [
    ("EXPLAIN", r"\b(explain|what (is|are|does)|why (does|is)|how (does|do)|describe|tell me about)\b"),
    ("DEBUG", r"\b(fix|bug|error|broken|not working|doesn'?t work|crash(es|ing)?|exception|failing|issue)\b"),
    ("REFACTOR", r"\b(refactor|clean ?up|restructure|simplify|reorgani[sz]e|tidy)\b"),
    ("REGENERATE", r"\b(regenerate|redo|start over|from scratch|rebuild|again)\b"),
    ("CREATE", r"\b(create|build|generate|make (me )?(a|an)|new (app|site|website|page|platform)|landing page)\b"),
    ("EXTEND", r"\b(add|extend|include|also|another|integrate|plus)\b"),
    ("MODIFY", r"\b(change|update|edit|set|move|replace|make it|rename|colou?r|font|bigger|smaller|align|resize)\b"),
]
_SCOPE_WORDS = r"\b(full|complete|entire|whole|end[- ]to[- ]end|platform|saas|marketplace|e-?commerce|crm|erp|multi[- ]tenant|dashboard)\b"
_FEATURES = r"\b(auth|login|sign[- ]?up|payments?|checkout|subscriptions?|admin|roles?|api|database|db|chat|messaging|notifications?|upload|search|analytics|reports?|booking|calendar|inventory|cart|orders?|invoices?|email|sms|webhooks?|realtime|real-time|maps?)\b"

# Per action: agents, model route, calls, the input it always sends (system
# prompt + design guide), expected output per complexity, retry allowance.
@dataclass(frozen=True)
class Profile:
    intent: str
    agents: tuple
    route: tuple                 # (provider, model)
    calls: int
    base_input: int
    output: dict                 # complexity → expected output tokens
    retry: float = 0.15
    cached_share: float = 0.0    # share of base input usually served from the prompt cache
    floor: str = "LOW"           # minimum complexity for this action


def _gemini() -> tuple:
    from app.core.llm.provider import ModelTier, TIER_MODELS

    return ("google", TIER_MODELS[ModelTier.MID])


def _arix() -> tuple:
    from app.core.config import ARIX_MODEL

    return ("openrouter", ARIX_MODEL)


_OUT_SMALL = {"LOW": 600, "MEDIUM": 1500, "HIGH": 3000, "VERY_HIGH": 4000}
_OUT_GEN = {"LOW": 2500, "MEDIUM": 6000, "HIGH": 12000, "VERY_HIGH": 20000}


def profiles() -> dict[str, Profile]:
    g, a = _gemini(), _arix()
    return {
        "design.arix": Profile("MODIFY", ("FRONTEND",), a, 1, 3500, _OUT_SMALL, 0.1),
        "design.arix_page": Profile("CREATE", ("FRONTEND",), a, 2, 6000, _OUT_GEN, 0.15, floor="MEDIUM"),
        "design.generate": Profile("CREATE", ("FRONTEND",), g, 1, 2500, _OUT_GEN, 0.15),
        "design.generate_ui": Profile("CREATE", ("FRONTEND",), g, 2, 4000, _OUT_GEN, 0.5, 0.6, floor="MEDIUM"),
        "design.generate_ui_jsx": Profile("CREATE", ("FRONTEND",), g, 1, 6000, _OUT_GEN, 0.15, 0.6, floor="MEDIUM"),
        "design.generate_ui_stream": Profile("CREATE", ("FRONTEND",), g, 1, 6000, _OUT_GEN, 0.15, 0.6, floor="MEDIUM"),
        "backend.generate": Profile("CREATE", ("BACKEND",), g, 2, 6000, _OUT_GEN, 0.15, 0.6, floor="MEDIUM"),
        "generate_full": Profile("CREATE", ("FRONTEND", "BACKEND"), g, 3, 8000, _OUT_GEN, 0.2, 0.6, floor="HIGH"),
        "blueprint.generate": Profile("PLAN", ("BLUEPRINT",), g, 6, 2500, {"LOW": 1500, "MEDIUM": 3500, "HIGH": 6000, "VERY_HIGH": 9000}, 0.2, floor="MEDIUM"),
        "blueprint.followups": Profile("PLAN", ("BLUEPRINT",), g, 1, 2000, {"LOW": 300, "MEDIUM": 600, "HIGH": 900, "VERY_HIGH": 1200}, 0.1),
        "agents.blueprint": Profile("PLAN", ("BLUEPRINT",), g, 4, 3000, {"LOW": 2000, "MEDIUM": 4000, "HIGH": 7000, "VERY_HIGH": 10000}, 0.2, floor="MEDIUM"),
        "agents.pipeline": Profile("CREATE", ("BOSS", "BLUEPRINT", "BACKEND", "FRONTEND"), g, 10, 6000, {"LOW": 20000, "MEDIUM": 40000, "HIGH": 70000, "VERY_HIGH": 100000}, 0.2, 0.5, floor="HIGH"),
        # Maintenance IO (minimum reservation 350: app/ace/config.RESERVATION_MINIMUMS).
        "maintenance.diagnose": Profile("DEBUG", ("MAINTENANCE",), a, 1, 3500, {"LOW": 600, "MEDIUM": 900, "HIGH": 900, "VERY_HIGH": 900}, 0.1),
        "maintenance.bolt": Profile("DEBUG", ("MAINTENANCE", "BOLT"), a, 4, 9000, {"LOW": 8000, "MEDIUM": 14000, "HIGH": 24000, "VERY_HIGH": 36000}, 0.3, floor="MEDIUM"),
        "boss.run": Profile("CREATE", ("BOSS", "BLUEPRINT", "BACKEND", "FRONTEND"), g, 14, 7000, {"LOW": 25000, "MEDIUM": 50000, "HIGH": 80000, "VERY_HIGH": 110000}, 0.2, 0.5, floor="HIGH"),
    }


@dataclass
class Signals:
    intent: str
    complexity: str
    features: list = field(default_factory=list)
    scope: bool = False
    prompt_tokens: int = 0
    context_tokens: int = 0
    score: int = 0


def classify(prompt: str, action: str, context_tokens: int = 0) -> Signals:
    p = profiles().get(action)
    text = (prompt or "").lower()
    intent = next((name for name, rx in _INTENT_PATTERNS if re.search(rx, text)), p.intent if p else "CREATE")
    if p and p.intent == "PLAN":
        intent = "PLAN"
    feats = sorted(set(m.group(0) for m in re.finditer(_FEATURES, text)))
    scope = bool(re.search(_SCOPE_WORDS, text))
    pages = len(re.findall(r"\b(pages?|screens?|sections?|endpoints?|tables?|entities|modules?)\b", text))
    score = (3 if scope else 0) + min(len(feats), 6) + min(pages, 3)
    score += 1 if context_tokens > 8000 else 0
    score += 1 if intent in ("CREATE", "REGENERATE") else 0
    score -= 2 if intent in ("EXPLAIN", "MODIFY") and not scope else 0
    level = 0 if score <= 1 else 1 if score <= 4 else 2 if score <= 8 else 3
    floor = COMPLEXITY.index(p.floor) if p else 0
    if intent == "EXPLAIN":
        floor = 0
    return Signals(intent, COMPLEXITY[max(level, floor)], feats, scope, max(1, len(prompt or "") // 4), context_tokens, score)


def estimate(s: Session, action: str, prompt: str, context_tokens: int = 0) -> dict:
    """The structured estimate (brief §6) plus `maxCredits`, the reservation."""
    prof = profiles().get(action)
    if prof is None:
        raise ValueError(f"unknown action {action!r}")
    sig = classify(prompt, action, context_tokens)
    policy = config.active_policy(s)
    fx = config.active_fx(s)
    price = config.price_for(s, prof.route[0], prof.route[1], None, policy.fallback_price)
    if policy.cost_basis == "PROFILE" and policy.basis_profile:
        price = config.profile_price(s, policy.basis_profile)

    per_call_in = prof.base_input + sig.prompt_tokens + sig.context_tokens
    cached = int(prof.base_input * prof.cached_share) * prof.calls
    fresh = per_call_in * prof.calls - cached
    output = prof.output[sig.complexity]
    usd = calc.invocation_cost_pico(fresh, cached, output, price.rates)
    inr = calc.usd_to_inr_pico(usd, fx.rate_micro)
    expected = calc.credits_for(inr, policy.inr_per_credit_pico, policy.min_credits_per_task)

    size = next(t for t in pb.CREDIT_TASKS if t["id"] == _SIZE[sig.complexity])
    headroom = math.ceil(expected * (1 + prof.retry) * SAFETY)
    maximum = max(size["min"], min(headroom, size["max"]))
    maximum = max(maximum, expected)
    confidence = 75 - (15 if sig.complexity == "VERY_HIGH" else 0) - (10 if sig.context_tokens > 20000 else 0) - (10 if price.source == "FALLBACK" else 0)

    share = [round(1 / len(prof.agents), 4)] * len(prof.agents)
    return {
        "action": action,
        "taskType": sig.intent,
        "complexity": sig.complexity,
        "taskSize": size["id"],
        "agents": list(prof.agents),
        "estimatedInputTokens": fresh + cached,
        "estimatedCachedTokens": cached,
        "estimatedOutputTokens": output,
        "estimatedModelCostUsd": calc.fmt_usd(usd),
        "estimatedCostUsdPico": usd,
        "estimatedCredits": expected,
        "maxCredits": maximum,
        "creditRange": [size["min"], size["max"]],
        "confidence": max(20, confidence),
        "route": {"provider": prof.route[0], "model": prof.route[1], "priceSource": price.source, "priceVersion": price.version},
        "signals": {"features": sig.features, "scope": sig.scope, "promptTokens": sig.prompt_tokens,
                    "contextTokens": sig.context_tokens, "score": sig.score},
        "breakdown": [{"agent": ag, "share": sh, "calls": prof.calls} for ag, sh in zip(prof.agents, share)],
        "estimatorVersion": ESTIMATOR_VERSION,
        "policyVersion": policy.version,
    }
