# app/core/context.py
# Request/job-scoped context that deep call sites (the LLM provider) need but
# should not have threaded through every signature.

from contextvars import ContextVar

#: AakaarIO uid the current LLM spend is attributed to (IP-50).
current_user_id: ContextVar[str | None] = ContextVar("current_user_id", default=None)
#: Project the current work belongs to, when known.
current_project_id: ContextVar[str | None] = ContextVar("current_project_id", default=None)
