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
_retry: ContextVar[Optional[str]] = ContextVar("ace_internal_retry", default=None)

# Usage categories (see Invocation.category). INFRA is Type C: tracked and shown
# on the receipt, never converted into AI credits.
MODEL, TOOL, MEDIA, EXTERNAL, INFRA = "MODEL", "TOOL", "MEDIA", "EXTERNAL", "INFRA"
CATEGORIES = (MODEL, TOOL, MEDIA, EXTERNAL, INFRA)
CREDITED = (MODEL, TOOL, MEDIA, EXTERNAL)


def current() -> Optional[Binding]:
    return _current.get()


@contextlib.contextmanager
def internal_retry(reason: str) -> Iterator[None]:
    """Everything metered inside is an internal retry: recorded at full cost for
    FinOps, absorbed by AakaarIO, never billed (credit architecture §11).

    Use it for work the customer didn't ask for twice: an output-format
    re-prompt, a Boss / Bolt correction after AakaarIO's own checks failed.
    Never for new work the customer requested — that is a new operation."""
    token = _retry.set(reason[:48] or "internal_retry")
    try:
        yield
    finally:
        _retry.reset(token)


def retrying() -> Optional[str]:
    return _retry.get()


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
        # A failed or uncertain call is kept for reconciliation but never billed;
        # an internal retry is kept at full cost and absorbed.
        retry = _retry.get()
        billable = status == SUCCEEDED and task is not None and retry is None
        inv = Invocation(invocation_key=key or f"inv_{uuid4().hex}", task_id=task_id, agent=agent[:48], provider=provider[:24],
                         category=MODEL, absorbed=retry is not None and status == SUCCEEDED, retry_reason=(retry or "")[:48],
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


def record_usage_event(*, category: str, provider: str, name: str, cost_usd_pico: int, agent: str = "unknown",
                       quantity: int = 1, status: str = SUCCEEDED, event_key: Optional[str] = None,
                       task_id: Optional[str] = None, note: str = "") -> Optional[Invocation]:
    """Record a non-token cost: a tool call, a generated image, a paid third-party
    API, or an infrastructure charge. `cost_usd_pico` is what the provider charged
    AakaarIO for it — set by server code from the provider's own report, never
    taken from a browser. TOOL / MEDIA / EXTERNAL are rated into credits like
    model usage; INFRA is recorded and shown, never charged in credits.
    Like record_invocation, it never raises into the caller."""
    if category not in CATEGORIES or category == MODEL:
        raise ValueError(f"use record_invocation for model tokens; unknown category {category!r}")
    try:
        cost = max(0, int(cost_usd_pico))
        b = _current.get()
        task_id = task_id or (b.task_id if b else None)
        retry = _retry.get()
        with session() as s:
            task = s.get(Task, task_id) if task_id else None
            fx_version, fx_micro = (task.fx_version, task.fx_micro) if task and task.fx_version else _fx(s)
            billable = status == SUCCEEDED and task is not None and retry is None and category in CREDITED
            inv = Invocation(invocation_key=event_key or f"evt_{uuid4().hex}", task_id=task_id, agent=agent[:48],
                             provider=provider[:24], model=name[:96], category=category, status=status,
                             usage_source=PROVIDER, output_tokens=0, price_source="EVENT", fx_version=fx_version,
                             fx_micro=fx_micro, cost_usd_pico=cost, cost_inr_pico=calc.usd_to_inr_pico(cost, fx_micro),
                             billed_usd_pico=cost if category in CREDITED else 0, billable=billable,
                             absorbed=retry is not None and status == SUCCEEDED, retry_reason=(retry or "")[:48],
                             error=(note or "")[:240] if quantity == 1 else f"x{quantity} {note}"[:240])
            s.add(inv)
            try:
                s.commit()
            except IntegrityError:
                s.rollback()
                log.info("ACE: duplicate usage event %s ignored", event_key)
                return None
            if b is not None and inv.id is not None:
                b.invocations.append(inv.id)
            return inv
    except Exception:  # noqa: BLE001
        log.exception("ACE: could not record a %s event (%s/%s)", category, provider, name)
        return None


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
