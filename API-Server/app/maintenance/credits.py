# app/maintenance/credits.py
# Maintenance IO on the AakaarIO Credit Engine (app/ace).
#
# One maintenance job = one customer operation (credit architecture §10.2):
#   start   reserve max(350, estimate) on the project owner's wallet
#   run     every Bolt / diagnosis model call is metered against it; Bolt's
#           own correction loops (quality gate failed → retry) are absorbed
#   end     COMPLETE / PARTIALLY_COMPLETE capture the verified usage;
#           BLOCKED (our gate, our model, or a rejected handoff) refunds it all —
#           AakaarIO absorbs work that didn't deliver (§8.4)
# The 350 is a hold, never a minimum charge: unused credits are released.

from __future__ import annotations

import contextlib
import logging
from typing import Iterator, Optional

from app.ace import engine as ace, metering
from app.ace.errors import AceError

log = logging.getLogger("aakaario.maintenance.credits")

BOLT = "maintenance.bolt"
DIAGNOSE = "maintenance.diagnose"


def key(task_id: str) -> str:
    return f"maint:{task_id}"


def _owner(project_id: str) -> str:
    from app.maintenance.models import MaintProject
    from app.maintenance.service import session

    with session() as s:
        return s.get(MaintProject, project_id).owner_uid


def reserve(task) -> None:
    """Reserve the job's budget once (idempotent). Raises AceError (402) when the
    project owner can't cover the hold."""
    if ace.task_by_key(key(task.id)):
        return
    owner = _owner(task.project_id)
    summary = str((task.handoff or {}).get("summary") or task.title or "")
    ace.begin(owner_id=owner, user_id=owner, action=BOLT, prompt=summary, project_id=task.project_id,
              idempotency_key=key(task.id))


@contextlib.contextmanager
def bound(task_id: str) -> Iterator[None]:
    t = ace.task_by_key(key(task_id))
    if t is None:
        yield
        return
    with metering.bound(t.id):
        yield


def settle(task_id: str, status: str, why: str = "") -> Optional[dict]:
    t = ace.task_by_key(key(task_id))
    if t is None:
        return None
    outcome = {"COMPLETE": "success", "PARTIALLY_COMPLETE": "partial_failure"}.get(status, "platform_failure")
    try:
        return ace.finish(t.id, outcome, why[:300])
    except Exception:  # noqa: BLE001 — ACE's recovery job re-settles SETTLING tasks
        log.exception("maintenance task %s: credit settlement failed", task_id)
        return None


def correction(attempt: int, retry_count: int, max_retries: int):
    """Bolt's later attempts after its own quality gate failed are absorbed."""
    if attempt > 1 and retry_count <= max_retries:
        return metering.internal_retry("bolt_correction")
    return contextlib.nullcontext()


__all__ = ["AceError", "BOLT", "DIAGNOSE", "bound", "correction", "key", "reserve", "settle"]
