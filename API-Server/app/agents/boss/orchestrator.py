# app/agents/boss/orchestrator.py
# Agent 0 — Boss Agent.
# The Boss generates NO code, ever. It decomposes, dispatches, reviews against
# the quality gate, composes feedback, retries, approves, and escalates.
#
# Pipeline:  Blueprint -> review -> (Backend ‖ Frontend) -> review -> DONE
# Deploy (Agent 4) is out of scope this phase.

import json
import logging
from typing import Any, Optional
from uuid import uuid4

from app.agents.blueprint.agent import run_blueprint_agent
from app.agents.blueprint.schemas import BlueprintJSON, PlanConstraints
from app.models.pipeline import MAX_RETRIES, AgentId, TaskStatus
from app.services.audit_service import Event, audit
from .agent_dispatcher import AgentDispatcher, dispatcher, register_runner
from .blueprint_checks import run_blueprint_checks
from .escalation_handler import EscalationHandler, escalation_handler
from .feedback_composer import compose, has_blocking_failures, render_for_prompt
from .schemas import AgentTaskMessage, CheckResult, FeedbackPayload, TaskContext
from .state_machine import StateMachine, TaskTransitionError, state_machine
from .task_decomposer import decompose

log = logging.getLogger("aakaario.boss")


class BossAgent:
    def __init__(
        self,
        sm: StateMachine | None = None,
        disp: AgentDispatcher | None = None,
        esc: EscalationHandler | None = None,
    ):
        self._sm = sm or state_machine
        self._dispatcher = disp or dispatcher
        self._escalation = esc or escalation_handler
        # task_id -> every attempt's output + feedback, for the escalation ticket
        self._attempts: dict[str, list[dict[str, Any]]] = {}

    # ── review ─────────────────────────────────────────────────────────────
    def review_blueprint(
        self,
        blueprint: BlueprintJSON,
        requirement: str,
        message: AgentTaskMessage,
    ) -> tuple[bool, list[CheckResult], Optional[FeedbackPayload]]:
        """Run the 4 blueprint checks. Returns (approved, results, feedback)."""
        results = run_blueprint_checks(
            blueprint, requirement, message.context.plan_config,
            task_id=message.task_id, project_id=message.project_id,
        )
        if not has_blocking_failures(results):
            return True, results, None

        feedback = compose(
            results, agent_id=message.agent_id,
            task_id=message.task_id, retry_number=message.retry_count,
        )
        return False, results, feedback

    # ── the review-fix-approve loop ────────────────────────────────────────
    async def run_blueprint_stage(self, message: AgentTaskMessage) -> BlueprintJSON:
        """
        Dispatch the Blueprint Agent, review its output, retry with feedback on
        failure, escalate after MAX_RETRIES.
        """
        requirement = message.requirement
        self._attempts.setdefault(message.task_id, [])

        for attempt in range(MAX_RETRIES):
            message.retry_count = attempt
            message.seal()

            prompt_requirement = requirement
            if message.context.feedback:
                prompt_requirement = (
                    f"{requirement}\n\n"
                    f"--- CORRECTIONS REQUIRED ---\n"
                    f"{render_for_prompt(message.context.feedback)}"
                )

            try:
                if attempt == 0:
                    await self._dispatcher.dispatch(message)
                else:
                    self._sm.mark_processing(message.task_id, retry=attempt)
                    blueprint_holder = await run_blueprint_agent(
                        prompt_requirement,
                        project_id=message.project_id,
                        task_id=message.task_id,
                        user_id=message.user_id,
                        plan_config=message.context.plan_config,
                    )
                    _stash_blueprint(message.task_id, blueprint_holder[0])
                    self._sm.mark_submitted(message.task_id, blueprint_holder[1])
            except Exception as e:
                log.error("blueprint dispatch failed on attempt %d: %s", attempt + 1, e)
                self._attempts[message.task_id].append(
                    {"attempt": attempt + 1, "error": str(e), "output": None}
                )
                if attempt == MAX_RETRIES - 1:
                    self._escalation.escalate(
                        message.task_id, from_status=TaskStatus.FAILED,
                        reason=f"blueprint generation failed {MAX_RETRIES}x: {e}",
                        attempt_history=self._attempts[message.task_id],
                    )
                    raise
                self._requeue(message)
                continue

            blueprint = _pop_blueprint(message.task_id)
            self._sm.mark_reviewing(message.task_id)
            approved, results, feedback = self.review_blueprint(blueprint, requirement, message)

            self._attempts[message.task_id].append({
                "attempt": attempt + 1,
                "output": {
                    "app_name": blueprint.app_name,
                    "tables": len(blueprint.db_tables),
                    "endpoints": len(blueprint.api_endpoints),
                },
                "checks": [r.model_dump(mode="json") for r in results],
                "feedback": feedback.model_dump(mode="json") if feedback else None,
            })

            if approved:
                self._sm.mark_approved(message.task_id)
                audit.log(Event.TASK_APPROVED, task_id=message.task_id,
                          project_id=message.project_id,
                          payload={"agent_id": message.agent_id, "attempt": attempt + 1})
                log.info("blueprint APPROVED on attempt %d", attempt + 1)
                return blueprint

            audit.log(Event.TASK_FAILED, task_id=message.task_id,
                      project_id=message.project_id,
                      payload={"attempt": attempt + 1,
                               "blocking": len(feedback.failures) if feedback else 0})

            if attempt == MAX_RETRIES - 1:
                self._sm.mark_failed(message.task_id, TaskStatus.REVIEWING)
                self._escalation.escalate(
                    message.task_id, from_status=TaskStatus.FAILED,
                    reason=f"blueprint failed quality checks {MAX_RETRIES}x",
                    attempt_history=self._attempts[message.task_id],
                )
                raise RuntimeError(f"blueprint task {message.task_id} escalated")

            message.context.feedback = feedback
            self._sm.mark_failed(message.task_id, TaskStatus.REVIEWING)
            self._requeue(message)

        raise RuntimeError("unreachable")

    def _requeue(self, message: AgentTaskMessage) -> None:
        try:
            self._sm.requeue(message.task_id)
        except TaskTransitionError as e:
            log.warning("requeue failed for %s: %s", message.task_id, e)

    # ── full run ───────────────────────────────────────────────────────────
    async def run(
        self,
        requirement: str,
        *,
        user_id: str,
        project_id: str | None = None,
        plan_config: PlanConstraints | None = None,
    ) -> dict[str, Any]:
        """
        Decompose -> Blueprint (review/retry) -> parallel Backend+Frontend.
        Returns a summary dict; raises if the blueprint stage escalates.
        """
        project_id = project_id or str(uuid4())
        plan_config = plan_config or PlanConstraints()

        messages = decompose(project_id, user_id, requirement, plan_config)
        try:
            return await self._run(messages, project_id)
        finally:
            # Attempt history only matters until the run ends (it is copied
            # into the escalation ticket); without this the dict grew forever.
            for m in messages:
                self._attempts.pop(m.task_id, None)
                _blueprint_slots.pop(m.task_id, None)

    async def _run(self, messages: list[AgentTaskMessage], project_id: str) -> dict[str, Any]:
        by_agent = {m.agent_id: m for m in messages}

        blueprint = await self.run_blueprint_stage(by_agent[AgentId.BLUEPRINT.value])

        # Both downstream agents consume the approved blueprint.
        downstream = [
            by_agent[a] for a in (AgentId.BACKEND.value, AgentId.FRONTEND.value)
            if a in by_agent
        ]
        blueprint_dump = blueprint.model_dump(mode="json")
        api_map = {f"{e.method} {e.path}": e.model_dump(mode="json")
                   for e in blueprint.api_endpoints}
        for m in downstream:
            m.context.blueprint = blueprint_dump
            m.context.api_map = api_map
            m.seal()

        results = await self._dispatcher.dispatch_parallel(downstream)

        return {
            "project_id": project_id,
            "blueprint": blueprint_dump,
            "downstream": [
                {"agent_id": m.agent_id, "task_id": m.task_id,
                 "result": (str(r) if not isinstance(r, Exception)
                            else f"{type(r).__name__}: {r}")}
                for m, r in zip(downstream, results)
            ],
            "deploy": "skipped (Agent 4 not enabled this phase)",
        }


# ── blueprint hand-off between the runner and the reviewer ─────────────────
_blueprint_slots: dict[str, BlueprintJSON] = {}


def _stash_blueprint(task_id: str, blueprint: BlueprintJSON) -> None:
    _blueprint_slots[task_id] = blueprint


def _pop_blueprint(task_id: str) -> BlueprintJSON:
    if task_id not in _blueprint_slots:
        raise RuntimeError(f"blueprint agent produced no output for task {task_id}")
    return _blueprint_slots.pop(task_id)


# ── runners ────────────────────────────────────────────────────────────────
async def _blueprint_runner(message: AgentTaskMessage) -> Optional[str]:
    requirement = message.requirement
    if message.context.feedback:
        requirement = (
            f"{requirement}\n\n--- CORRECTIONS REQUIRED ---\n"
            f"{render_for_prompt(message.context.feedback)}"
        )
    blueprint, artifact_key = await run_blueprint_agent(
        requirement,
        project_id=message.project_id,
        task_id=message.task_id,
        user_id=message.user_id,
        plan_config=message.context.plan_config,
    )
    _stash_blueprint(message.task_id, blueprint)
    return artifact_key


async def _backend_runner(message: AgentTaskMessage) -> Optional[str]:
    """Agent 2 — drives the existing backend_gen pipeline from the blueprint."""
    from app.core.backend_gen.backend_guide_reader import read_section
    from app.core.backend_gen.backend_prompt_builder import build_backend_prompt
    from app.core.backend_gen.backend_code_parser import parse_backend_files
    from app.core.frontend_gen.gemini_client import call_gemini

    bp = message.context.blueprint or {}
    niche = _backend_niche_for(bp)
    prompt = build_backend_prompt(
        description=_blueprint_brief(bp, message.requirement),
        niche=niche,
        guide_section=read_section(niche),
    )
    files = parse_backend_files(await call_gemini(prompt))
    return f"backend/{message.project_id}/{message.task_id}: {len(files)} files"


async def _frontend_runner(message: AgentTaskMessage) -> Optional[str]:
    """Agent 3 — drives the frontend_gen pipeline from the blueprint."""
    from app.core.frontend_gen.design_guide_reader import read_section
    from app.core.frontend_gen.prompt_builder import build_prompt
    from app.core.frontend_gen.code_parser import parse_gemini_response
    from app.core.frontend_gen.gemini_client import call_gemini

    bp = message.context.blueprint or {}
    niche = _frontend_niche_for(bp)
    prompt = build_prompt(
        description=_blueprint_brief(bp, message.requirement),
        niche=niche,
        design_section=read_section(niche),
        theme="light",
    )
    code, ok = parse_gemini_response(await call_gemini(prompt))
    return f"frontend/{message.project_id}/{message.task_id}: valid={ok} chars={len(code)}"


# SystemType -> the niche guides the existing generators already understand.
_BACKEND_NICHE = {
    "E_COMMERCE": "E-commerce Backend",
    "BOOKING_SYSTEM": "Task Manager API",
    "SOCIAL_PLATFORM": "Blog / CMS API",
    "CRUD_APP": "REST CRUD API",
}
_FRONTEND_NICHE = {
    "E_COMMERCE": "E-commerce Store",
    "SAAS_DASHBOARD": "SaaS Dashboard",
    "SOCIAL_PLATFORM": "Social Media App",
    "BOOKING_SYSTEM": "Booking Scheduling",
    "CRUD_APP": "CRM Admin Panel",
}


def _backend_niche_for(bp: dict) -> str:
    return _BACKEND_NICHE.get(str(bp.get("system_type", "")), "REST CRUD API")


def _frontend_niche_for(bp: dict) -> str:
    return _FRONTEND_NICHE.get(str(bp.get("system_type", "")), "SaaS Dashboard")


def _blueprint_brief(bp: dict, fallback: str) -> str:
    """Compress the blueprint into a prompt-sized brief for a downstream agent."""
    if not bp:
        return fallback
    tables = ", ".join(t["name"] for t in bp.get("db_tables", [])[:12])
    endpoints = ", ".join(
        f"{e['method']} {e['path']}" for e in bp.get("api_endpoints", [])[:15]
    )
    return (
        f"{bp.get('description', fallback)}\n"
        f"App: {bp.get('app_name', 'App')}\n"
        f"System type: {bp.get('system_type', 'CRUD_APP')}\n"
        f"Tables: {tables}\n"
        f"Endpoints: {endpoints}"
    )


def register_default_runners() -> None:
    register_runner(AgentId.BLUEPRINT.value, _blueprint_runner)
    register_runner(AgentId.BACKEND.value, _backend_runner)
    register_runner(AgentId.FRONTEND.value, _frontend_runner)


register_default_runners()

boss = BossAgent()
