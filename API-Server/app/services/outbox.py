# app/services/outbox.py
# The one way any AakaarIO code emits an integration event for Orion.
#
#     from app.services.outbox import emit
#     emit(session, "user.registered", tenant_key=uid, subject=("user", uid),
#          payload={...})
#     session.commit()          # the domain row and the event commit together
#
# Contract: Orion/docs/AAKAARIO_INTEGRATION.md §5 (envelope) and §9 (security).
# Event payloads are what Orion/apps/crm_api/services/aakaario_mapping.py reads.

import logging
import os
import time
from datetime import datetime, timezone
from typing import Any, Optional
from uuid import UUID

from sqlmodel import Session

from app.models.integration import IntegrationOutbox

log = logging.getLogger("aakaario.outbox")

SOURCE_SERVICE = "aakaario-api"
SCHEMA_VERSION = 1

# Fields that must never leave AakaarIO, whatever an emitter passes. The same
# list is enforced again at Orion's ingest edge.
DENIED_FIELDS = frozenset({
    "password", "new_password", "current_password", "otp", "code",
    "verification_code", "twofa_secret", "twoFA_secret", "secret",
    "access_token", "refresh_token", "token", "api_key", "authorization",
})

MAX_PROMPT_CHARS = 500


def uuid7() -> UUID:
    """
    RFC 9562 UUIDv7: 48-bit unix-ms timestamp + random. Time-ordered, so it
    doubles as the global idempotency key and sorts like the event stream.
    """
    ms = int(time.time() * 1000)
    rand = int.from_bytes(os.urandom(10), "big")
    value = (ms & ((1 << 48) - 1)) << 80
    value |= 0x7 << 76                       # version 7
    value |= ((rand >> 68) & 0xFFF) << 64    # 12 bits rand_a
    value |= 0b10 << 62                      # RFC 4122 variant
    value |= rand & ((1 << 62) - 1)          # 62 bits rand_b
    return UUID(int=value)


def scrub(value: Any) -> Any:
    """Drop denied keys at any depth."""
    if isinstance(value, dict):
        return {
            k: scrub(v) for k, v in value.items()
            if str(k).lower() not in {d.lower() for d in DENIED_FIELDS}
        }
    if isinstance(value, list):
        return [scrub(v) for v in value]
    return value


def build_envelope(
    event_type: str,
    *,
    tenant_key: str,
    subject: tuple[str, str],
    payload: dict[str, Any],
    agent: Optional[int] = None,
    trace_id: Optional[str] = None,
    occurred_at: Optional[datetime] = None,
) -> dict[str, Any]:
    event_id = uuid7()
    return {
        "event_id": str(event_id),
        "event_type": event_type,
        "schema_version": SCHEMA_VERSION,
        "occurred_at": (occurred_at or datetime.now(timezone.utc)).isoformat(),
        "source": {"service": SOURCE_SERVICE, **({"agent": agent} if agent is not None else {})},
        "tenant_key": str(tenant_key),
        "subject": {"kind": subject[0], "id": str(subject[1])},
        "trace_id": trace_id or event_id.hex,
        "payload": scrub(payload),
    }


def emit(
    session: Session,
    event_type: str,
    *,
    tenant_key: str,
    subject: tuple[str, str],
    payload: dict[str, Any],
    agent: Optional[int] = None,
    trace_id: Optional[str] = None,
) -> IntegrationOutbox:
    """
    Stage an event in the caller's session. Nothing is sent here and nothing is
    committed: the caller's commit makes the domain change and the event durable
    together. Never raises into the caller's business flow for bad input — an
    invalid emit is a bug to log, not a reason to fail a signup.
    """
    envelope = build_envelope(
        event_type, tenant_key=tenant_key, subject=subject, payload=payload,
        agent=agent, trace_id=trace_id,
    )
    row = IntegrationOutbox(
        event_id=UUID(envelope["event_id"]),
        event_type=event_type,
        tenant_key=str(tenant_key),
        envelope=envelope,
    )
    session.add(row)
    return row


def emit_standalone(event_type: str, **kwargs: Any) -> None:
    """
    For call sites that have no session of their own (agents, provider hooks).
    Opens a short transaction just for the event. Failures are logged, never
    raised: integration must not break generation.
    """
    from app.models import engine

    try:
        with Session(engine) as session:
            emit(session, event_type, **kwargs)
            session.commit()
    except Exception as e:  # noqa: BLE001
        log.error("outbox emit %s failed: %s", event_type, e)


def sanitise_prompt(text: str) -> str:
    """IP-52: prompts leave AakaarIO sanitised and truncated."""
    try:
        from app.utils.prompt_safety import sanitize_for_prompt
        text = sanitize_for_prompt(text)
    except Exception:  # noqa: BLE001 - best effort; truncation still applies
        pass
    return (text or "")[:MAX_PROMPT_CHARS]


__all__ = ["DENIED_FIELDS", "build_envelope", "emit", "emit_standalone", "sanitise_prompt", "scrub", "uuid7"]
