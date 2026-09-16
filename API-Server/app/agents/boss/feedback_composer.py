# app/agents/boss/feedback_composer.py
# BA-T05 — Feedback Composer.
# Turns failed checks into a structured FeedbackPayload the failing agent can
# act on. ADVISORY failures are tracked but never block.
#
# Rule: fix_instruction is always specific. Never "fix the errors".

import logging

from .schemas import CheckFailure, CheckResult, FeedbackPayload

log = logging.getLogger("aakaario.boss.feedback")


def compose(
    check_results: list[CheckResult],
    *,
    agent_id: int,
    task_id: str,
    retry_number: int,
) -> FeedbackPayload:
    """Extract BLOCKING failures into an actionable payload."""
    blocking: list[CheckFailure] = []
    advisory: list[CheckFailure] = []
    passed: list[str] = []

    for result in check_results:
        if result.status == "PASS":
            passed.append(result.check_name)
            continue
        for failure in result.failures:
            (blocking if failure.severity == "BLOCKING" else advisory).append(failure)

    if advisory:
        log.info("%d advisory finding(s) recorded but not blocking", len(advisory))

    if blocking:
        instruction = (
            f"Your previous output failed {len(blocking)} blocking check(s). "
            "Fix every issue listed below and resubmit the COMPLETE output — "
            "not a patch or a diff. Each item names the exact file and the exact "
            "change required."
        )
    else:
        instruction = "All blocking checks passed."

    return FeedbackPayload(
        agent_id=agent_id,
        task_id=task_id,
        retry_number=retry_number,
        failures=blocking,
        passed_checks=passed,
        instruction=instruction,
    )


def has_blocking_failures(check_results: list[CheckResult]) -> bool:
    return any(r.is_blocking_failure for r in check_results)


def render_for_prompt(feedback: FeedbackPayload) -> str:
    """Flatten a FeedbackPayload into text for the retry prompt."""
    if not feedback.failures:
        return ""
    lines = [feedback.instruction, ""]
    for i, f in enumerate(feedback.failures, 1):
        location = ""
        if f.affected_file:
            location = f" [{f.affected_file}"
            location += f":{f.affected_line}]" if f.affected_line else "]"
        lines.append(f"{i}. ({f.check}){location} {f.detail}")
        lines.append(f"   FIX: {f.fix_instruction}")
    return "\n".join(lines)
