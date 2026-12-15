# app/ace/engine.py
# The task lifecycle: estimate → reserve → run → settle (capture actual,
# release the rest). ACE is the only authority over credits; callers get a
# task id and report outcomes, never amounts.
#
# Settlement is idempotent: it starts by atomically flipping the task into
# SETTLING; only the caller that wins that flip moves money, so a completion
# delivered three times settles once.

from __future__ import annotations

import logging
from datetime import timedelta
from typing import Optional

from sqlalchemy import update
from sqlmodel import Session, func, select

from . import calc, config, intelligence, wallet
from .db import session
from .errors import AceError, BudgetExceeded
from .models import Estimate, Invocation, Reservation, Task, TaskStatus, now

log = logging.getLogger("aakaario.ace.engine")

SUCCESS = "success"
OUTCOMES = ("success", "user_cancel", "budget_exceeded", "partial_failure", "platform_failure", "provider_failure",
            "uncertain_usage")


# ── start ─────────────────────────────────────────────────────────────────
def begin(*, owner_id: str, user_id: str, action: str, prompt: str = "", context_tokens: int = 0,
          project_id: Optional[str] = None, idempotency_key: Optional[str] = None,
          max_credits: Optional[int] = None) -> Task:
    """Estimate the task, reserve its maximum budget and mark it RUNNING.
    Raises InsufficientCredits (402) before anything runs; nothing is held then."""
    from app.billing import service as billing

    acc = billing.account(owner_id)   # creates a new account (and its one-time trial grant) exactly once
    if acc.status in ("read_only", "suspended"):
        raise AceError("ACCOUNT_PAUSED", "Your plan is paused. Renew it to use the AI tools.", 402)
    wallet.ensure_wallet(owner_id)

    def _go(s: Session) -> Task:
        if idempotency_key:
            existing = s.exec(select(Task).where(Task.idempotency_key == idempotency_key)).first()
            if existing:
                return existing
        policy = config.active_policy(s)
        fx = config.active_fx(s)
        est = intelligence.estimate(s, action, prompt, context_tokens)
        minimum = config.minimum_reservation(action)
        # R = max(minimum, estimate): the minimum only sizes the hold (§8.5).
        reserve = max(1, minimum, int(max_credits if max_credits is not None else est["maxCredits"]))
        t = Task(idempotency_key=idempotency_key, owner_id=owner_id, user_id=user_id, workspace_id=owner_id,
                 project_id=(project_id or None) and str(project_id)[:120], action=action, task_type=est["taskType"],
                 complexity=est["complexity"], status=TaskStatus.ESTIMATED, estimated_credits=est["estimatedCredits"],
                 estimated_cost_usd_pico=est["estimatedCostUsdPico"], policy_version=policy.version,
                 fx_version=fx.version, fx_micro=fx.rate_micro)
        s.add(t)
        s.flush()
        s.add(Estimate(task_id=t.id, intent=est["taskType"], complexity=est["complexity"], agents=est["agents"],
                       est_fresh_tokens=est["estimatedInputTokens"] - est["estimatedCachedTokens"],
                       est_cached_tokens=est["estimatedCachedTokens"], est_output_tokens=est["estimatedOutputTokens"],
                       route=est["route"], est_cost_usd_pico=est["estimatedCostUsdPico"], est_credits=est["estimatedCredits"],
                       max_credits=reserve, confidence_pct=est["confidence"], estimator_version=est["estimatorVersion"],
                       meta={"signals": est["signals"], "creditRange": est["creditRange"], "taskSize": est["taskSize"]}))
        res = Reservation(wallet_id=wallet.wallet(s, owner_id).id, task_id=t.id, idempotency_key=f"res:{t.id}",
                          reserved_credits=reserve, expires_at=now() + timedelta(minutes=policy.reservation_ttl_minutes))
        s.add(res)
        s.flush()
        wallet.apply(s, owner_id, wallet.RESERVE, wallet.Move(available=-reserve, reserved=reserve),
                     idempotency_key=f"reserve:{t.id}", task_id=t.id, reservation_id=res.id,
                     note=f"Reserved for {action}", meta={"estimate": est["estimatedCredits"], "max": reserve})
        t.reserved_credits = reserve
        t.breakdown = {**(t.breakdown or {}), "reservation": {"estimate": est["estimatedCredits"], "estimate_max": est["maxCredits"],
                                                               "minimum_reservation": minimum, "reserved": reserve}}
        t.status = TaskStatus.RUNNING
        t.started_at = t.heartbeat_at = now()
        s.add(t)
        return t

    t = wallet.run(_go)
    log.info("ace.reserved", extra={"task_id": t.id, "trace_id": t.trace_id, "owner_id": owner_id, "action": action,
                                    "reserved": t.reserved_credits, "estimate": t.estimated_credits})
    return t


def task_by_key(idempotency_key: str) -> Optional[Task]:
    with session() as s:
        return s.exec(select(Task).where(Task.idempotency_key == idempotency_key)).first()


def get_task(task_id: str) -> Optional[Task]:
    with session() as s:
        return s.get(Task, task_id)


# ── usage so far / budget ────────────────────────────────────────────────
def _billed(s: Session, task_id: str) -> tuple[int, int, int]:
    """(billed pico-USD, actual pico-USD, billable invocation count) for the task."""
    billed, actual, n = s.exec(select(func.coalesce(func.sum(Invocation.billed_usd_pico), 0),
                                      func.coalesce(func.sum(Invocation.cost_usd_pico), 0),
                                      func.count(Invocation.id))
                               .where(Invocation.task_id == task_id, Invocation.billable == True)).one()  # noqa: E712
    return int(billed), int(actual), int(n)


def spent_credits(s: Session, t: Task) -> int:
    billed, _, _ = _billed(s, t.id)
    policy = config.policy_by_version(s, t.policy_version)
    return calc.credits_for(calc.usd_to_inr_pico(billed, t.fx_micro), policy.inr_per_credit_pico, policy.min_credits_per_task)


def checkpoint(task_id: str, *, pause: bool = False) -> None:
    """Call between model calls / agent stages. Raises BudgetExceeded once the
    measured usage reaches the authorised reservation; with pause=True the task
    is PAUSED to wait for the customer's approval instead of ending."""
    with session() as s:
        t = s.get(Task, task_id)
        if t is None or t.status not in TaskStatus.OPEN:
            return
        used = spent_credits(s, t)
        if used < t.reserved_credits:
            return
        if pause:
            t.status = TaskStatus.PAUSED
            t.breakdown = {**(t.breakdown or {}), "pending_extension": {"used": used, "reserved": t.reserved_credits, "at": now().isoformat()}}
            s.add(t)
            s.commit()
    raise BudgetExceeded(task_id, t.reserved_credits, used)


def extend(task_id: str, extra: int, *, approved_by: str) -> Task:
    """The customer approved more budget for a PAUSED (or running) task."""
    if extra <= 0:
        raise AceError("BAD_EXTENSION", "An extension must be a positive number of credits.")

    def _go(s: Session) -> Task:
        t = s.get(Task, task_id)
        if t is None:
            raise AceError("NOT_FOUND", "No such task.", 404)
        if t.status not in (TaskStatus.RUNNING, TaskStatus.PAUSED, TaskStatus.RESERVED):
            raise AceError("INVALID_STATE", f"A {t.status.lower()} task can't be extended.", 409)
        res = s.exec(select(Reservation).where(Reservation.task_id == t.id)).one()
        n = s.exec(select(func.count()).select_from(wallet.CreditEvent).where(wallet.CreditEvent.task_id == t.id,
                                                                              wallet.CreditEvent.kind == wallet.RESERVE)).one()
        wallet.apply(s, t.owner_id, wallet.RESERVE, wallet.Move(available=-extra, reserved=extra),
                     idempotency_key=f"reserve:{t.id}:{int(n) + 1}", task_id=t.id, reservation_id=res.id,
                     note="Budget extension approved", meta={"approved_by": approved_by, "extra": extra})
        s.execute(update(Reservation).where(Reservation.id == res.id)
                  .values(reserved_credits=Reservation.reserved_credits + extra, updated_at=now()).execution_options(synchronize_session=False))
        t.reserved_credits += extra
        t.status = TaskStatus.RUNNING
        t.breakdown = {**(t.breakdown or {}), "pending_extension": None}
        t.updated_at = now()
        s.add(t)
        return t

    return wallet.run(_go)


# ── settle ────────────────────────────────────────────────────────────────
def finish(task_id: str, outcome: str = SUCCESS, reason: str = "") -> dict:
    """Settle the task: capture what the measured usage costs (by the failure
    policy for the outcome), release the rest. Idempotent."""
    if outcome not in OUTCOMES:
        raise ValueError(f"unknown outcome {outcome!r}")
    with session() as s:
        won = s.execute(update(Task).where(Task.id == task_id, Task.status.in_(TaskStatus.OPEN + TaskStatus.FINISHED))  # type: ignore[attr-defined]
                        .values(status=TaskStatus.SETTLING, outcome=outcome, failure_reason=reason[:300],
                                completed_at=now(), updated_at=now())
                        .execution_options(synchronize_session=False)).rowcount
        s.commit()
    if not won:
        # Another caller is settling (or has settled) this task: wait briefly so a
        # duplicate completion gets the final receipt, not a half-way one.
        import time

        for _ in range(100):
            out = receipt(task_id)
            if out["status"] != TaskStatus.SETTLING:
                return out
            time.sleep(0.05)
        return out

    def _go(s: Session) -> dict:
        t = s.get(Task, task_id)
        policy = config.policy_by_version(s, t.policy_version)
        res = s.exec(select(Reservation).where(Reservation.task_id == t.id)).one()
        billed_usd, actual_usd, n = _billed(s, t.id)
        billed_inr = calc.usd_to_inr_pico(billed_usd, t.fx_micro)
        measured = calc.credits_for(billed_inr, policy.inr_per_credit_pico, policy.min_credits_per_task)
        rule = "CHARGE_USAGE" if outcome == SUCCESS else (policy.failure_policy or {}).get(outcome, "REFUND_ALL")
        charge = measured if (n > 0 and rule == "CHARGE_USAGE") else 0
        remaining = res.reserved_credits - res.captured_credits - res.released_credits
        capture = min(charge, remaining)
        release = remaining - capture
        if capture:
            wallet.apply(s, t.owner_id, wallet.CAPTURE, wallet.Move(available=0, reserved=-capture, consumed=capture),
                         idempotency_key=f"capture:{t.id}", task_id=t.id, reservation_id=res.id,
                         note=f"{t.action}: {capture} credits", meta={"outcome": outcome})
        if release:
            wallet.apply(s, t.owner_id, wallet.RELEASE, wallet.Move(available=release, reserved=-release),
                         idempotency_key=f"release:{t.id}", task_id=t.id, reservation_id=res.id,
                         note="Unused reservation released", meta={"outcome": outcome})
        s.execute(update(Reservation).where(Reservation.id == res.id)
                  .values(captured_credits=Reservation.captured_credits + capture,
                          released_credits=Reservation.released_credits + release,
                          status="SETTLED" if capture else "RELEASED", updated_at=now())
                  .execution_options(synchronize_session=False))
        t.actual_credits = measured
        t.captured_credits = capture
        t.released_credits = release
        t.uncaptured_credits = max(0, charge - capture)
        t.billed_cost_usd_pico = billed_usd
        t.actual_cost_usd_pico = actual_usd
        t.actual_cost_inr_pico = calc.usd_to_inr_pico(actual_usd, t.fx_micro)
        t.status = TaskStatus.SETTLED
        t.settled_at = now()
        t.breakdown = {**(t.breakdown or {}), "settlement": {
            "billable_invocations": n, "billed_usd": calc.fmt_usd(billed_usd), "billed_inr": calc.fmt_inr(billed_inr),
            "fx_version": t.fx_version, "fx_micro": t.fx_micro, "policy_version": policy.version,
            "inr_per_credit": calc.fmt_inr(policy.inr_per_credit_pico), "rounding": policy.rounding,
            "min_credits": policy.min_credits_per_task, "rule": rule, "measured_credits": measured,
            "captured": capture, "released": release, "uncaptured": t.uncaptured_credits}}
        s.add(t)
        return {"task_id": t.id}

    try:
        wallet.run(_go)
    except Exception:
        # Leave it SETTLING for the recovery job rather than half-settled: the
        # ledger keys make the retry safe.
        log.exception("ACE: settlement of %s failed; it will be retried", task_id)
        raise
    out = receipt(task_id)
    log.info("ace.settled", extra={"task_id": task_id, "outcome": outcome, "captured": out["captured_credits"],
                                   "released": out["released_credits"]})
    return out


def retry_settlement(task_id: str) -> dict:
    """For tasks left in SETTLING by a crash: run the money part again (idempotent)."""
    with session() as s:
        t = s.get(Task, task_id)
        if t is None or t.status != TaskStatus.SETTLING:
            return receipt(task_id)
        outcome, reason = t.outcome or "platform_failure", t.failure_reason
        s.execute(update(Task).where(Task.id == task_id, Task.status == TaskStatus.SETTLING)
                  .values(status=TaskStatus.COMPLETED).execution_options(synchronize_session=False))
        s.commit()
    return finish(task_id, outcome, reason)


def cancel(task_id: str, owner_id: str) -> dict:
    t = get_task(task_id)
    if t is None or t.owner_id != owner_id:
        raise AceError("NOT_FOUND", "No such task.", 404)
    return finish(task_id, "user_cancel", "Cancelled by the user")


def refund(task_id: str, credits: int, *, reason: str, approved_by: str, idempotency_key: str) -> dict:
    """A post-settlement refund (dispute, goodwill, late reconciliation). Never more
    than was captured; authorised by ACE (admin path), never by an agent."""
    if credits <= 0:
        raise AceError("BAD_REFUND", "A refund must be a positive number of credits.")

    def _go(s: Session) -> dict:
        t = s.get(Task, task_id)
        if t is None:
            raise AceError("NOT_FOUND", "No such task.", 404)
        if t.status not in TaskStatus.CLOSED:
            raise AceError("INVALID_STATE", "Only a settled task can be refunded.", 409)
        if wallet.find(s, idempotency_key):
            return {"task_id": t.id, "refunded_credits": t.refunded_credits, "duplicate": True}
        if t.refunded_credits + credits > t.captured_credits:
            raise AceError("REFUND_TOO_LARGE", f"Only {t.captured_credits - t.refunded_credits} credits can still be refunded.", 409)
        wallet.apply(s, t.owner_id, wallet.REFUND, wallet.Move(available=credits, consumed=-credits),
                     idempotency_key=idempotency_key, task_id=t.id, note=reason[:200],
                     meta={"approved_by": approved_by, "reason": reason[:400]})
        t.refunded_credits += credits
        t.status = TaskStatus.REFUNDED if t.refunded_credits == t.captured_credits else TaskStatus.PARTIALLY_REFUNDED
        t.updated_at = now()
        s.add(t)
        return {"task_id": t.id, "refunded_credits": t.refunded_credits, "duplicate": False}

    return wallet.run(_go)


# ── read models ───────────────────────────────────────────────────────────
def _itemise(invs: list, fx_micro: int) -> dict:
    """The receipt's cost breakdown (credit architecture §12, §18):

        C_provider = C_model + C_tools + C_media + C_external     (what the customer is rated on)
        absorbed   = internal retries, at full cost, paid by AakaarIO
        infra      = Type C hosting / storage / domains — shown, never in credits
    """
    from .metering import CREDITED

    by_cat = {c: 0 for c in ("MODEL", "TOOL", "MEDIA", "EXTERNAL")}
    by_agent: dict[str, int] = {}
    absorbed = infra = 0
    absorbed_calls = 0
    for i in invs:
        if i.billable and i.category in CREDITED:
            by_cat[i.category] += i.billed_usd_pico
            by_agent[i.agent] = by_agent.get(i.agent, 0) + i.billed_usd_pico
        elif i.absorbed:
            absorbed += i.cost_usd_pico
            absorbed_calls += 1
        elif i.category == "INFRA":
            infra += i.cost_usd_pico
    provider = sum(by_cat.values())
    usd = calc.fmt_usd
    return {
        "provider_cost_usd": usd(provider),
        "provider_cost_inr": calc.fmt_inr(calc.usd_to_inr_pico(provider, fx_micro)),
        "model_usd": usd(by_cat["MODEL"]), "tools_usd": usd(by_cat["TOOL"]),
        "media_usd": usd(by_cat["MEDIA"]), "external_usd": usd(by_cat["EXTERNAL"]),
        "by_agent_usd": {a: usd(v) for a, v in sorted(by_agent.items())},
        "absorbed_retries": {"calls": absorbed_calls, "cost_usd": usd(absorbed), "charged": False},
        "infrastructure": {"cost_usd": usd(infra), "in_credits": False},
    }


def receipt(task_id: str) -> dict:
    with session() as s:
        t = s.get(Task, task_id)
        if t is None:
            raise AceError("NOT_FOUND", "No such task.", 404)
        invs = s.exec(select(Invocation).where(Invocation.task_id == task_id).order_by(Invocation.id)).all()
        return {
            "task_id": t.id, "trace_id": t.trace_id, "action": t.action, "status": t.status, "outcome": t.outcome,
            "task_type": t.task_type, "complexity": t.complexity, "project_id": t.project_id,
            "estimated_credits": t.estimated_credits, "reserved_credits": t.reserved_credits,
            "actual_credits": t.actual_credits, "captured_credits": t.captured_credits,
            "released_credits": t.released_credits, "refunded_credits": t.refunded_credits,
            "uncaptured_credits": t.uncaptured_credits,
            "tokens": {"fresh_input": sum(i.fresh_input_tokens for i in invs if i.billable),
                       "cached_input": sum(i.cached_input_tokens for i in invs if i.billable),
                       "output": sum(i.output_tokens for i in invs if i.billable)},
            "usage": _itemise(invs, t.fx_micro),
            "invocations": [{"agent": i.agent, "provider": i.provider, "model": i.model, "category": i.category,
                             "status": i.status, "usage_source": i.usage_source, "price_source": i.price_source,
                             "billable": i.billable, "absorbed": i.absorbed, "retry_reason": i.retry_reason or None,
                             "fresh_input_tokens": i.fresh_input_tokens, "cached_input_tokens": i.cached_input_tokens,
                             "output_tokens": i.output_tokens} for i in invs],
            "reservation": (t.breakdown or {}).get("reservation"),
            "settlement": (t.breakdown or {}).get("settlement"),
            "created_at": t.created_at.isoformat(), "settled_at": t.settled_at.isoformat() if t.settled_at else None,
        }
