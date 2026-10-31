# app/ace/guard.py
# @metered: puts an AI endpoint under ACE.
#
#   before the handler   estimate + reserve (402 with the shortfall if the
#                        balance can't cover the maximum budget)
#   during               every model call is attributed to the task
#   after                settle from the outcome: success → capture measured
#                        usage; failures follow the credit policy; a handler
#                        that made no billable call releases everything
#
# Streams are settled when the stream ends (or the client leaves). Responses
# carry X-ACE-Task-Id and, when known, X-Credits-Charged.

from __future__ import annotations

import functools
import json
import logging
from typing import Any, Callable, Optional

from fastapi import HTTPException
from fastapi.responses import JSONResponse, Response, StreamingResponse

from . import engine, metering
from .errors import AceError

log = logging.getLogger("aakaario.ace.guard")

EXPOSE_HEADERS = ["X-ACE-Task-Id", "X-Credits-Charged", "X-Credits-Reserved"]


def _tokens(*parts: Any) -> int:
    n = 0
    for p in parts:
        if p is None:
            continue
        n += len(p if isinstance(p, str) else json.dumps(p, default=str)) // 4
    return n


def _outcome_for_exception(e: BaseException) -> str:
    from app.core.llm.provider import LLMError

    from .errors import BudgetExceeded

    if isinstance(e, BudgetExceeded):
        return "budget_exceeded"
    if isinstance(e, LLMError):
        return "provider_failure"
    name = type(e).__name__
    if name in ("CancelledError", "ClientDisconnect", "GeneratorExit"):
        return "user_cancel"
    if isinstance(e, HTTPException) and e.status_code < 500:
        return "provider_failure"
    return "platform_failure"


def metered(action: str | Callable[[dict], str], *, prompt: Callable[[dict], str] = lambda kw: "",
            context: Callable[[dict], int] = lambda kw: 0, project: Callable[[dict], Optional[str]] = lambda kw: None):
    """Decorate an async FastAPI endpoint whose signature has `user: AIUser`."""

    def deco(fn):
        @functools.wraps(fn)
        async def wrapper(*args, **kwargs):
            user = kwargs.get("user") or {}
            uid = str(user.get("uid") or "")
            act = action(kwargs) if callable(action) else action
            try:
                task = engine.begin(owner_id=uid, user_id=uid, action=act, prompt=prompt(kwargs) or "",
                                    context_tokens=int(context(kwargs) or 0), project_id=project(kwargs))
            except AceError as e:
                return JSONResponse(status_code=e.status, content=e.body())

            binding = metering.Binding(task.id)
            with metering.bound(task.id, binding):
                try:
                    result = await fn(*args, **kwargs)
                except AceError as e:
                    _settle(task.id, binding, _outcome_for_exception(e), str(e))
                    return JSONResponse(status_code=e.status, content=e.body(), headers={"X-ACE-Task-Id": task.id})
                except BaseException as e:
                    _settle(task.id, binding, _outcome_for_exception(e), f"{type(e).__name__}: {e}")
                    raise

            if isinstance(result, StreamingResponse):
                result.body_iterator = _settling_stream(result.body_iterator, task.id, binding)
                result.headers["X-ACE-Task-Id"] = task.id
                result.headers["X-Credits-Reserved"] = str(task.reserved_credits)
                return result

            status = result.status_code if isinstance(result, Response) else 200
            if binding.outcome:
                outcome = binding.outcome
            elif status < 400:
                outcome = "success"
            else:
                outcome = "provider_failure" if binding.invocations else "platform_failure"
            receipt = _settle(task.id, binding, outcome, f"HTTP {status}" if status >= 400 else "")
            if not isinstance(result, Response):
                result = JSONResponse(content=result)
            result.headers["X-ACE-Task-Id"] = task.id
            if receipt:
                result.headers["X-Credits-Charged"] = str(receipt["captured_credits"])
            return result

        return wrapper

    return deco


def _settle(task_id: str, binding: metering.Binding, outcome: str, reason: str) -> Optional[dict]:
    try:
        return engine.finish(task_id, binding.outcome or outcome, reason)
    except Exception:  # noqa: BLE001 — the recovery job retries SETTLING tasks
        log.exception("ACE: could not settle %s", task_id)
        return None


async def _settling_stream(iterator, task_id: str, binding: metering.Binding):
    """Re-bind the task while the body streams (Starlette iterates it outside the
    endpoint's context) and settle once it ends."""
    outcome, reason = "success", ""
    with metering.bound(task_id, binding):
        try:
            async for chunk in iterator:
                yield chunk
        except BaseException as e:
            outcome, reason = _outcome_for_exception(e), f"{type(e).__name__}"
            raise
        finally:
            _settle(task_id, binding, outcome, reason)


tokens = _tokens
