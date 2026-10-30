# app/ace/metering.py
# Usage collection. Provider adapters call record_invocation() after every
# model call; it attributes the call to the task bound to the current context
# (a request, a stream, or a Boss run's thread), prices it from the price book
# at the task's pinned FX, and writes it at once — usage is durable even if the
# process dies before settlement.
#
# Agents report usage; they never touch a wallet.

from __future__ import annotations

import contextlib
import logging
from contextvars import ContextVar
from dataclasses import dataclass, field
from datetime import datetime
from typing import Iterator, Optional
from uuid import uuid4

from sqlalchemy.exc import IntegrityError

from . import calc, config
from .db import session
from .models import Invocation, Task, now

log = logging.getLogger("aakaario.ace.metering")

SUCCEEDED, FAILED, UNCERTAIN = "SUCCEEDED", "FAILED", "UNCERTAIN"
PROVIDER, ESTIMATED, NONE = "PROVIDER", "ESTIMATED", "NONE"


@dataclass
class Binding:
    task_id: str
    outcome: Optional[str] = None            # set by the handler (e.g. provider_failure) before it returns
    invocations: list[int] = field(default_factory=list)


_current: ContextVar[Optional[Binding]] = ContextVar("ace_task", default=None)


def current() -> Optional[Binding]:
    return _current.get()


@contextlib.contextmanager
def bound(task_id: str, binding: Optional[Binding] = None) -> Iterator[Binding]:
    b = binding or Binding(task_id)
    token = _current.set(b)
    try:
        yield b
    finally:
        _current.reset(token)


def mark_outcome(outcome: str) -> None:
    """For handlers that turn a model failure into a normal-looking response
    (Arix's friendly error, a 503 JSON): tells settlement what really happened."""
    b = _current.get()
    if b is not None:
        b.outcome = outcome


def record_invocation(*, provider: str, model: str, agent: str = "unknown", fresh_input_tokens: int = 0,
                      cached_input_tokens: int = 0, output_tokens: int = 0, usage_source: str = PROVIDER,
                      status: str = SUCCEEDED, provider_request_id: Optional[str] = None, error: str = "",
                      started_at: Optional[datetime] = None, invocation_key: Optional[str] = None,
                      task_id: Optional[str] = None) -> Optional[Invocation]:
    """Record one model call. Never raises into the caller's model path: a metering
    failure is logged loudly and the call's tokens are re-derived at settlement."""
    try:
        return _record(provider=provider, model=model, agent=agent, fresh=max(0, int(fresh_input_tokens)),
                       cached=max(0, int(cached_input_tokens)), output=max(0, int(output_tokens)), source=usage_source,
                       status=status, request_id=provider_request_id, error=error, started=started_at,
                       key=invocation_key, task_id=task_id)
    except Exception:  # noqa: BLE001
        log.exception("ACE: could not record a %s/%s invocation", provider, model)
        return None


def _record(*, provider, model, agent, fresh, cached, output, source, status, request_id, error, started, key, task_id):
    b = _current.get()
    task_id = task_id or (b.task_id if b else None)
    if task_id is None:
        log.warning("ACE: unattributed %s/%s call by %s (no task bound) — recorded, not billed", provider, model, agent)
    with session() as s:
        task = s.get(Task, task_id) if task_id else None
        policy = config.policy_by_version(s, task.policy_version) if task and task.policy_version else config.active_policy(s)
        fx_version, fx_micro = (task.fx_version, task.fx_micro) if task and task.fx_version else _fx(s)
        at = task.created_at if task else now()                     # the price in force when the task was authorised
        price = config.price_for(s, provider, model, at, policy.fallback_price)
        cost = calc.invocation_cost_pico(fresh, cached, output, price.rates)
        if policy.cost_basis == "PROFILE" and policy.basis_profile:
            billed = calc.invocation_cost_pico(fresh, cached, output, config.profile_price(s, policy.basis_profile, at).rates)
        else:
            billed = cost
        # Billable: provider-confirmed (or explicitly estimated) usage of a call that ran.
        # A failed or uncertain call is kept for reconciliation but never billed.
        billable = status == SUCCEEDED and task is not None
        inv = Invocation(invocation_key=key or f"inv_{uuid4().hex}", task_id=task_id, agent=agent[:48], provider=provider[:24],
                         model=model[:96], provider_request_id=(request_id or None) and str(request_id)[:120], status=status,
                         usage_source=source, fresh_input_tokens=fresh, cached_input_tokens=cached, output_tokens=output,
                         price_id=price.id, price_version=price.version, price_source=price.source, fx_version=fx_version,
                         fx_micro=fx_micro, cost_usd_pico=cost, cost_inr_pico=calc.usd_to_inr_pico(cost, fx_micro),
                         billed_usd_pico=billed, billable=billable, error=(error or "")[:240], started_at=started)
        s.add(inv)
        try:
            s.commit()
        except IntegrityError:          # the same event reported twice
            s.rollback()
            log.info("ACE: duplicate invocation %s ignored", key)
            return None
        if task is not None:
            _heartbeat(task_id)
        if b is not None and inv.id is not None:
            b.invocations.append(inv.id)
        log.info("ace.invocation", extra={"task_id": task_id, "agent": agent, "provider": provider, "model": model,
                                          "status": status, "usage_source": source, "fresh": fresh, "cached": cached,
                                          "output": output, "price_source": price.source})
        return inv


def _fx(s):
    fx = config.active_fx(s)
    return fx.version, fx.rate_micro


def _heartbeat(task_id: str) -> None:
    from sqlalchemy import update

    with session() as s:
        s.execute(update(Task).where(Task.id == task_id).values(heartbeat_at=now()).execution_options(synchronize_session=False))
        s.commit()


def estimate_tokens(text: str) -> int:
    """Fallback when a provider returns no usage: ~4 characters per token. Usage
    recorded with it is marked ESTIMATED, never presented as provider-confirmed."""
    return max(1, len(text or "") // 4)
