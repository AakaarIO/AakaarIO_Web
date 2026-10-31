# app/core/ai_guard.py
# Gate for every endpoint that spends model tokens (security review F6).
#
# Each call costs real money on the server's own API keys, so the caller must
# be signed in, under a per-user rate limit (shared across replicas when
# RATE_LIMIT_STORAGE_URI points at Redis), and on an active account. Keyed on
# the user id, not the client IP, so a proxy or a shared NAT can't pool or
# dodge the limit.
#
# Credits are not checked here: the endpoint's @metered (app/ace/guard.py)
# reserves the task's maximum budget before any model call, and settles the
# measured usage afterwards.

from os import getenv
from typing import Annotated, Any

from fastapi import Depends, HTTPException, Request
from limits import parse_many

from app.core.config import limiter
from app.core.deps import require_user

AI_RATE_LIMITS = parse_many((getenv("AI_RATE_LIMIT") or "20/minute;300/day").strip())


def require_ai_user(request: Request) -> dict[str, Any]:
    payload = require_user(request)          # 401 for anonymous / forged tokens
    uid = str(payload["uid"])

    for item in AI_RATE_LIMITS:
        if not limiter.limiter.hit(item, "ai", uid):
            raise HTTPException(status_code=429, detail="Too many AI requests. Wait a minute and try again.")

    from app.billing import service as billing
    acc = billing.account(uid)
    if acc.status in ("read_only", "suspended"):
        raise HTTPException(status_code=402, detail="Your plan is paused. Renew it to use the AI tools.")
    return payload


AIUser = Annotated[dict, Depends(require_ai_user)]
