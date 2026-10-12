# app/services/audit_service.py
# BA-T04 — Audit Logger.
# Every Boss Agent action writes an immutable record. This is what makes the
# pipeline debuggable after the fact.
#
# Immutability is enforced at the DATABASE level by a trigger that rejects
# UPDATE and DELETE on audit_events — it cannot be bypassed from app code.

import itertools
import logging
from typing import Any, Optional

from sqlalchemy import text
from sqlmodel import Session, select

from app.models import engine
from app.models.pipeline import AuditEvent

log = logging.getLogger("aakaario.audit")

# P3: ordering and cursors use the DB primary key, which is monotonic across
# restarts and replicas. This counter is only an intra-process tiebreak kept
# for readers of the `sequence` column; it resets on restart by design.
_sequence = itertools.count(1)


# ── event types ────────────────────────────────────────────────────────────
class Event:
    GENERATION_STARTED = "GENERATION_STARTED"
    TASK_DISPATCHED = "TASK_DISPATCHED"
    TASK_STARTED = "TASK_STARTED"
    OUTPUT_SUBMITTED = "OUTPUT_SUBMITTED"
    TASK_REVIEWING = "TASK_REVIEWING"
    TASK_APPROVED = "TASK_APPROVED"
    TASK_FAILED = "TASK_FAILED"
    TASK_ESCALATED = "TASK_ESCALATED"
    STATE_TRANSITION = "STATE_TRANSITION"
    CHECK_RESULT = "CHECK_RESULT"
    TIMEOUT = "TIMEOUT"


# ── immutability trigger ───────────────────────────────────────────────────
_PG_TRIGGER = """
CREATE OR REPLACE FUNCTION prevent_audit_modification()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'Audit log is immutable. UPDATE/DELETE not permitted on audit_events.';
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_events_immutable ON audit_events;
CREATE TRIGGER audit_events_immutable
BEFORE UPDATE OR DELETE ON audit_events
FOR EACH ROW EXECUTE FUNCTION prevent_audit_modification();
"""

# SQLite has no PL/pgSQL; RAISE(ABORT) is the equivalent guard.
_SQLITE_TRIGGERS = [
    """
    CREATE TRIGGER IF NOT EXISTS audit_events_no_update
    BEFORE UPDATE ON audit_events
    BEGIN
      SELECT RAISE(ABORT, 'Audit log is immutable. UPDATE not permitted on audit_events.');
    END;
    """,
    """
    CREATE TRIGGER IF NOT EXISTS audit_events_no_delete
    BEFORE DELETE ON audit_events
    BEGIN
      SELECT RAISE(ABORT, 'Audit log is immutable. DELETE not permitted on audit_events.');
    END;
    """,
]


def install_immutability_trigger(db_engine=None) -> bool:
    """
    Install the append-only guard. Call once at startup, after table creation.
    Returns True if a trigger was installed.
    """
    db_engine = db_engine or engine
    dialect = db_engine.dialect.name

    try:
        with db_engine.begin() as conn:
            if dialect == "postgresql":
                conn.execute(text(_PG_TRIGGER))
            elif dialect == "sqlite":
                for stmt in _SQLITE_TRIGGERS:
                    conn.execute(text(stmt))
            else:
                log.warning("no audit immutability trigger for dialect %r", dialect)
                return False
        log.info("audit_events immutability trigger installed (%s)", dialect)
        return True
    except Exception as e:  # noqa: BLE001 — never block startup on this
        log.error("could not install audit immutability trigger: %s", e)
        return False


# ── writer ─────────────────────────────────────────────────────────────────
class AuditService:
    def __init__(self, db_engine=None):
        self._engine = db_engine or engine

    def log(
        self,
        event_type: str,
        *,
        task_id: Optional[str] = None,
        project_id: Optional[str] = None,
        actor_type: str = "SYSTEM",
        payload: Optional[dict[str, Any]] = None,
    ) -> AuditEvent:
        event = AuditEvent(
            event_type=event_type,
            task_id=str(task_id) if task_id else None,
            project_id=str(project_id) if project_id else None,
            actor_type=actor_type,
            payload=payload or {},
            sequence=next(_sequence),
        )
        with Session(self._engine) as session:
            session.add(event)
            # IP-14: verbatim mirror to Orion, committed with the audit row.
            from app.services.outbox import emit

            emit(session, "audit.event",
                 tenant_key=str((payload or {}).get("user_id") or project_id or task_id or "system"),
                 subject=("task" if task_id else "project", str(task_id or project_id or "-")),
                 payload={"event_type": event_type, "task_id": event.task_id,
                          "project_id": event.project_id, "actor_type": actor_type,
                          "data": payload or {}})
            session.commit()
            session.refresh(event)
        log.debug("audit %s task=%s", event_type, task_id)
        return event

    def for_task(self, task_id: str) -> list[AuditEvent]:
        with Session(self._engine) as session:
            stmt = (
                select(AuditEvent)
                .where(AuditEvent.task_id == str(task_id))
                .order_by(AuditEvent.id)  # type: ignore[arg-type]
            )
            return list(session.exec(stmt))

    def for_project(self, project_id: str) -> list[AuditEvent]:
        with Session(self._engine) as session:
            stmt = (
                select(AuditEvent)
                .where(AuditEvent.project_id == str(project_id))
                .order_by(AuditEvent.id)  # type: ignore[arg-type]
            )
            return list(session.exec(stmt))


audit = AuditService()
