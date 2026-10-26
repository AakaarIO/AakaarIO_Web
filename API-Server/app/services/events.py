# app/services/events.py
# The integration events AakaarIO tells ORION about, one function each, so a
# call site is one line and every payload matches what ORION's mapper reads
# (Orion/apps/crm_api/services/aakaario_mapping.py, catalogue in
# Orion/docs/AAKAARIO_INTEGRATION.md §2.6).
#
# Functions taking a session only stage the event: the caller's commit makes
# the change and its event durable together. The *_standalone ones are for
# code without a session of its own; they never raise into the caller.

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import func
from sqlmodel import Session, select

from app.models.integration import IntegrationOutbox
from app.services.outbox import emit, emit_standalone


def _user(uid: Any) -> tuple[str, tuple[str, str]]:
    return str(uid), ("user", str(uid))


# ── account lifecycle (in the caller's transaction) ────────────────────────
def user_registered(session: Session, uid: Any, *, email: str, fullname: str, via: str = "email") -> None:
    key, subject = _user(uid)
    emit(session, "user.registered", tenant_key=key, subject=subject,
         payload={"email": email, "fullname": fullname, "via": via})


def email_verified(session: Session, uid: Any) -> None:
    key, subject = _user(uid)
    emit(session, "user.email_verified", tenant_key=key, subject=subject, payload={})


def user_active(session: Session, uid: Any) -> None:
    """At most once per user per UTC day: a health signal, not a login log."""
    key, subject = _user(uid)
    today = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0, tzinfo=None)
    seen = session.exec(select(func.count()).select_from(IntegrationOutbox)
                        .where(IntegrationOutbox.tenant_key == key, IntegrationOutbox.event_type == "user.active",
                               IntegrationOutbox.created_at >= today)).one()
    if not seen:
        emit(session, "user.active", tenant_key=key, subject=subject, payload={})


def subscription_changed(session: Session, uid: Any, *, plan_id: str, mrr_inr: float, until: Optional[str] = None) -> None:
    key, subject = _user(uid)
    emit(session, "subscription.changed", tenant_key=key, subject=subject,
         payload={"plan": plan_id, "mrr_inr": round(float(mrr_inr), 2), "until": until})


# ── builds (in the Boss's transaction) ───────────────────────────────────────
def generation_started(session: Session, uid: Any, *, run_id: str, project_id: str) -> None:
    emit(session, "project.generation_started", tenant_key=str(uid), subject=("boss_run", run_id),
         payload={"project_id": project_id})


def generation_completed(session: Session, uid: Any, *, run_id: str, project_id: str, ok: bool, outcome: str = "") -> None:
    emit(session, "generation.completed", tenant_key=str(uid), subject=("boss_run", run_id),
         payload={"project_id": project_id, "ok": ok, "outcome": outcome[:300]})


def task_escalated(session: Session, uid: Any, *, run_id: str, reason: str) -> None:
    emit(session, "task.escalated", tenant_key=str(uid), subject=("boss_run", run_id),
         payload={"reason": reason[:500]})


# ── deploys and health (Site Host) ───────────────────────────────────────────
def _stage(session: Optional[Session], event_type: str, **kw: Any) -> None:
    if session is None:
        emit_standalone(event_type, **kw)
    else:
        emit(session, event_type, **kw)


def deploy_finished(session: Optional[Session], uid: Any, *, deployment_id: str, app: str, ok: bool,
                    url: str = "", error: str = "") -> None:
    _stage(session, "deploy.succeeded" if ok else "deploy.failed", tenant_key=str(uid),
           subject=("deployment", deployment_id),
           payload={"app": app, "url": url, **({} if ok else {"error": error[:500]})})


def app_health_changed(session: Optional[Session], uid: Any, *, target_id: str, app: str, up: bool, url: str = "") -> None:
    _stage(session, "app.health_changed", tenant_key=str(uid), subject=("app", target_id),
           payload={"app": app, "to": "up" if up else "down", "url": url})
