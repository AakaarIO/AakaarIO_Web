"""
Smart router — maps task types to the cheapest model tier that can do the job.
Target cost split: ~35% TIER1 (cheap) / ~45% TIER2 (main) / ~20% TIER3 (fallback).
Edit routing rules HERE — never in agent files.
"""
from __future__ import annotations

from app.ai.llm_provider import ModelTier


# ROUTING_RULES: task_type_str → ModelTier
# ─────────────────────────────────────────────────────────────────
# TIER1 = Gemini Flash / Claude Haiku   (fast, cheap)
# TIER2 = Gemini Pro   / Claude Sonnet  (main generation)
# TIER3 = Gemini Ultra / Claude Opus    (complex fallback only)
# ─────────────────────────────────────────────────────────────────
ROUTING_RULES: dict[str, ModelTier] = {
    # ── Core generation tasks (TIER2 — need reasoning) ───────────
    "blueprint_generation":          ModelTier.TIER2,
    "backend_code_generation":       ModelTier.TIER2,
    "frontend_code_generation":      ModelTier.TIER2,

    # ── Simple / templated tasks (TIER1 — cheap) ─────────────────
    "deploy_dockerfile":             ModelTier.TIER1,
    "deploy_k8s_manifests":          ModelTier.TIER1,
    "feedback_compression":          ModelTier.TIER1,   # summarise accumulated retry feedback
    "backend_handoff_compression":   ModelTier.TIER1,   # 20K backend → 2K API contract
    "task_routing_classification":   ModelTier.TIER1,
    "health_report_generation":      ModelTier.TIER1,
    "clarifying_questions":          ModelTier.TIER1,
    "api_documentation_generation":  ModelTier.TIER1,   # eligible for Batch API (50% off)
    "test_suite_generation":         ModelTier.TIER1,   # eligible for Batch API

    # ── Fallback (TIER3 — only when Sonnet fails 3 × on same task) ─
    "blueprint_generation_fallback": ModelTier.TIER3,
    "backend_code_generation_fallback": ModelTier.TIER3,
}


def route(task_type: str) -> ModelTier:
    """
    Return the appropriate ModelTier for a given task type.
    Falls back to TIER2 with a warning if task_type is not in ROUTING_RULES.
    """
    tier = ROUTING_RULES.get(task_type)
    if tier is None:
        import logging
        logging.getLogger(__name__).warning(
            f"[SmartRouter] Unknown task_type '{task_type}' — defaulting to TIER2. "
            f"Add it to ROUTING_RULES in smart_router.py."
        )
        return ModelTier.TIER2
    return tier
