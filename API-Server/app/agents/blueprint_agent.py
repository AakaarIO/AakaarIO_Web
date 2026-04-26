"""
Blueprint Agent — converts natural language descriptions into structured BlueprintJSON.
The quality of this output determines the quality of everything downstream.

Pipeline:
  1. Check Redis dedup (skip LLM if identical request already processed)
  2. Load system prompt (from PromptRegistry or fallback constant)
  3. Inject prior failure feedback if retry
  4. Call LLM with json_mode=True + prompt caching
  5. Validate against BlueprintJSON schema (Pydantic)
  6. Store result in context store
  7. Return GenerationResult
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
from typing import Optional

from pydantic import ValidationError

from app.ai import (
    AgentTaskMessage, AgentState, BlueprintJSON,
    FeedbackPayload, GenerationResult,
    LLMOptions, ModelTier,
    llm_provider, context_store,
    llm_retry, route,
)

log = logging.getLogger(__name__)


# ─────────────────────────────────────────────────────────────────
# System prompt (fallback when PromptRegistry DB is not seeded yet)
# ─────────────────────────────────────────────────────────────────

_DEFAULT_SYSTEM_PROMPT = """
You are the Blueprint Agent for Aakaario — an AI-powered full-stack application factory.
Your job is to convert a natural language software description into a precise, structured blueprint.

OUTPUT FORMAT:
- Respond with ONLY valid JSON matching the BlueprintJSON schema.
- No explanation, no markdown code fences, no preamble. Raw JSON only.
- Ensure the JSON parses cleanly with zero trailing commas or comments.

RULES:
1. Every API endpoint in api_endpoints MUST have a corresponding database_tables entry.
2. Every page in pages uses only routes that exist in api_endpoints.
3. auth_required: true on any endpoint dealing with user-specific data.
4. system_type must be one of: CRM | ecommerce | booking | dashboard | CRUD | marketplace | SaaS
5. For Indian SMBs: consider Razorpay payment, GST invoice, WhatsApp notification hooks.

ENTITY EXTRACTION:
- Each noun that could be stored → one database_tables entry.
- Each action described → one api_endpoints entry (GET/POST/PUT/DELETE).
- Each "screen" or "page" → one pages entry.

CLARIFYING DEFAULTS (use when not specified):
- Auth: JWT + email/password
- Roles: ["admin", "user"]
- Integrations: [] (empty unless payment or messaging is mentioned)

JSON SCHEMA (produce this exact structure):
{
  "project_name": "string",
  "system_type": "CRM|ecommerce|booking|dashboard|CRUD|marketplace|SaaS",
  "description": "string",
  "pages": [
    {"name": "string", "route": "/path", "components": ["ComponentName"], "auth_required": true}
  ],
  "api_endpoints": [
    {"method": "GET|POST|PUT|DELETE|PATCH", "path": "/api/v1/...", "auth_required": true,
     "description": "string", "request_schema": {}, "response_schema": {}}
  ],
  "database_tables": [
    {"name": "TableName", "fields": [
      {"name": "id", "type": "String", "nullable": false, "unique": true}
    ], "indexes": []}
  ],
  "auth_model": {"type": "jwt", "roles": ["admin", "user"], "social_login": false},
  "integrations": []
}
""".strip()


# ─────────────────────────────────────────────────────────────────
# Blueprint Agent
# ─────────────────────────────────────────────────────────────────

class BlueprintAgent:
    """
    Stateless Blueprint Agent.
    Each call to `run()` is independent — safe to call concurrently.
    """

    MAX_RETRIES = 3
    AGENT_ID = 1

    async def run(
        self,
        task: AgentTaskMessage,
        db_session=None,   # Optional: SQLModel session for loading PromptRegistry
    ) -> GenerationResult:
        """
        Main entry point. Returns a GenerationResult.
        On validation failure, returns state=FAILED with error detail.
        """
        log.info(
            f"[BlueprintAgent] Starting task_id={task.task_id} "
            f"project_id={task.project_id} retry={task.retry_count}"
        )

        # ── 1. Deduplication check ────────────────────────────────
        payload_hash = self._make_hash(task)
        task.payload_hash = payload_hash

        cached = await context_store.get_dedup_result(payload_hash)
        if cached and task.retry_count == 0:
            log.info(f"[BlueprintAgent] Cache HIT for {payload_hash[:12]}… — skipping LLM call")
            try:
                blueprint = BlueprintJSON.model_validate(cached)
                return GenerationResult(
                    task_id=task.task_id,
                    project_id=task.project_id,
                    state=AgentState.APPROVED,
                    blueprint=blueprint,
                )
            except ValidationError:
                pass  # cached data corrupt — fall through to re-generate

        # ── 2. Update state ───────────────────────────────────────
        await context_store.set_job_state(task.task_id, AgentState.PROCESSING, "Blueprint Agent running…")

        # ── 3. Load system prompt ─────────────────────────────────
        system_prompt = await self._load_system_prompt(db_session)

        # ── 4. Build messages (inject feedback on retries) ────────
        messages = self._build_messages(task)

        # ── 5. Call LLM ───────────────────────────────────────────
        tier = route("blueprint_generation")
        options = LLMOptions(
            tier=tier,
            max_tokens=4096,
            json_mode=True,
            use_cache=True,
            system_prompt=system_prompt,
        )

        try:
            response = await self._call_llm(messages, options)
            log.info(
                f"[BlueprintAgent] LLM responded. Usage: {response.usage}. "
                f"Model: {response.model}"
            )
        except Exception as exc:
            log.error(f"[BlueprintAgent] LLM call failed: {exc}")
            await context_store.set_job_state(task.task_id, AgentState.FAILED, str(exc))
            return GenerationResult(
                task_id=task.task_id,
                project_id=task.project_id,
                state=AgentState.FAILED,
                error=str(exc),
                retry_count=task.retry_count,
            )

        # ── 6. Validate output ────────────────────────────────────
        try:
            blueprint = BlueprintJSON.model_validate_json(response.content)
        except (ValidationError, ValueError) as exc:
            log.warning(f"[BlueprintAgent] Invalid BlueprintJSON: {exc}")
            await context_store.set_job_state(task.task_id, AgentState.FAILED, f"Schema validation failed: {exc}")
            return GenerationResult(
                task_id=task.task_id,
                project_id=task.project_id,
                state=AgentState.FAILED,
                error=f"Blueprint schema validation failed: {exc}",
                retry_count=task.retry_count,
                usage=response.usage,
            )

        # ── 7. Store results ──────────────────────────────────────
        await context_store.set_task_context(task.task_id, {"blueprint": blueprint.model_dump()})
        await context_store.set_project_context(task.project_id, {"blueprint": blueprint.model_dump()})
        await context_store.set_dedup_result(payload_hash, blueprint.model_dump())
        await context_store.set_job_state(task.task_id, AgentState.APPROVED, "Blueprint generated ✓")

        log.info(f"[BlueprintAgent] ✓ Blueprint for '{blueprint.project_name}' ({blueprint.system_type})")

        return GenerationResult(
            task_id=task.task_id,
            project_id=task.project_id,
            state=AgentState.APPROVED,
            blueprint=blueprint,
            usage=response.usage,
            retry_count=task.retry_count,
        )

    # ─── Private helpers ──────────────────────────────────────────

    @llm_retry(max_attempts=5, provider_name="blueprint_agent")
    async def _call_llm(self, messages: list[dict], options: LLMOptions):
        return await llm_provider.complete(messages, options)

    def _build_messages(self, task: AgentTaskMessage) -> list[dict]:
        """Build the user message, injecting failure feedback as a prefix on retries."""
        user_description: str = task.context.get("user_description", "")

        if task.feedback and task.retry_count > 0:
            feedback_lines = "\n".join(
                f"• [{f.check_name}] {f.file}"
                + (f":{f.line}" if f.line else "")
                + f" — {f.fix_instruction}"
                for f in task.feedback
            )
            content = (
                f"FEEDBACK FROM PREVIOUS ATTEMPT (apply all fixes):\n{feedback_lines}\n\n"
                f"Original description:\n{user_description}"
            )
        else:
            content = user_description

        return [{"role": "user", "content": content}]

    async def _load_system_prompt(self, db_session=None) -> str:
        """
        Try to load from PromptRegistry (DB). Fall back to constant.
        PromptRegistry is seeded in Phase 1-T06 — until then, constant is used.
        """
        if db_session is None:
            return _DEFAULT_SYSTEM_PROMPT

        try:
            from sqlmodel import select
            from app.models.project import PromptRegistry
            result = await db_session.execute(
                select(PromptRegistry)
                .where(PromptRegistry.agent_id == self.AGENT_ID)
                .where(PromptRegistry.prompt_type == "system")
                .where(PromptRegistry.is_active == True)
            )
            prompt_row = result.scalar_one_or_none()
            if prompt_row:
                return prompt_row.content
        except Exception as exc:
            log.warning(f"[BlueprintAgent] Could not load PromptRegistry: {exc} — using default")

        return _DEFAULT_SYSTEM_PROMPT

    @staticmethod
    def _make_hash(task: AgentTaskMessage) -> str:
        """Deterministic hash of (agent_id, project_id, user_description, retry_count=0)."""
        raw = f"{task.agent_id}:{task.project_id}:{task.context.get('user_description', '')}"
        return hashlib.sha256(raw.encode()).hexdigest()


# ─────────────────────────────────────────────────────────────────
# Module-level singleton
# ─────────────────────────────────────────────────────────────────
blueprint_agent = BlueprintAgent()
