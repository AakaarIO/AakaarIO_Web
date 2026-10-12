# app/agents/maintenance/signals.py
# Agent 6 — what the Maintenance Agent does with Orion's signals
# (Orion/docs/AAKAARIO_INTEGRATION.md §5.3). Orion is the CRM brain; this is
# the hands. Every signal becomes a recorded MaintenanceAction; some also act
# immediately (credits, plan, re-checking the customer's apps).

import logging
import re
from typing import Any
from uuid import UUID

from sqlmodel import Session

from app.models import get_user_by_id
from app.models.deployment import MaintenanceAction
from app.models.user import Plan

log = logging.getLogger("aakaario.maintenance.signals")

UID_REF = re.compile(r"aakaario:user:([0-9a-fA-F-]{36})")
WON_CREDIT_GRANT = 1000


def _uid_from(event: dict[str, Any]) -> str | None:
    for key in ("external_ref", "contact_external_ref", "lead_external_ref"):
        m = UID_REF.search(str(event.get(key) or ""))
        if m:
            return m.group(1)
    data = event.get("data") or event.get("payload") or {}
    for key in ("external_ref", "external_id"):
        m = UID_REF.search(str(data.get(key) or ""))
        if m:
            return m.group(1)
    candidate = event.get("tenant_key") or data.get("tenant_key")
    try:
        return str(UUID(str(candidate))) if candidate else None
    except ValueError:
        return None


def handle_orion_signal(session: Session, event: dict[str, Any]) -> str:
    kind = str(event.get("type") or event.get("event_type") or "")
    uid = _uid_from(event)
    if not uid:
        log.warning("orion signal %s without an AakaarIO user ref; ignored", kind)
        return "ignored: no user reference"

    user = get_user_by_id(uid, session)
    if user is None:
        return "ignored: unknown user"

    action = MaintenanceAction(user_id=uid, kind=kind[:48], source_event=str(event.get("delivery_id") or "")[:64],
                               detail={k: v for k, v in event.items() if k not in ("secret",)})

    if kind == "customer.health_dropped":
        action.detail["plan"] = "proactive check of the customer's apps + outreach"
        _schedule_app_check(uid)
    elif kind == "customer.escalation_streak":
        action.detail["plan"] = "route next generation to the premium model tier; human review"
    elif kind == "deal.stalled":
        action.detail["plan"] = "offer a guided deploy (Agent 5)"
    elif kind in ("deal.won", "lead.converted"):
        from app.services.credits import grant

        # The grant commits in its own transaction; do it before this session
        # writes anything, or SQLite's single writer would deadlock on itself.
        grant(uid, WON_CREDIT_GRANT, f"orion:{kind}", ref=action.source_event)
        session.refresh(user)
        user.plan = Plan.ORION_PRO.value
        session.add(user)
        action.status = "done"
        action.detail["plan"] = f"upgraded to ORION Pro and granted {WON_CREDIT_GRANT} credits"
    else:
        action.detail["plan"] = "recorded"

    session.add(action)
    return action.detail.get("plan", "recorded")


def _schedule_app_check(uid: str) -> None:
    import asyncio

    from app.agents.maintenance.monitor import check_user_apps

    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return
    loop.create_task(check_user_apps(uid))
