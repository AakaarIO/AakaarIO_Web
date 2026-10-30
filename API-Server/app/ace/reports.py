# app/ace/reports.py
# Read models: the customer's wallet summary and usage analytics, and the
# operators' reconciliation and metrics. Nothing here changes money.

from __future__ import annotations

from collections import defaultdict
from datetime import timedelta
from typing import Optional

from sqlmodel import func, select

from app.billing.models import CreditEvent

from . import calc, wallet
from .db import session
from .models import Estimate, Invocation, Reservation, Task, TaskStatus, Wallet, now


def _month_start():
    n = now()
    return n.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


def ledger(owner_id: str, limit: int = 50, before_id: Optional[int] = None) -> list[dict]:
    with session() as s:
        q = select(CreditEvent).where(CreditEvent.user_id == owner_id, CreditEvent.kind != "estimate")
        if before_id:
            q = q.where(CreditEvent.id < before_id)
        rows = s.exec(q.order_by(CreditEvent.id.desc()).limit(max(1, min(limit, 200)))).all()
    return [{"id": r.id, "type": r.kind.upper(), "credits": r.credits, "reserved_delta": r.reserved_delta,
             "balance_after": r.balance_after, "reserved_after": r.reserved_after, "task_id": r.task_id,
             "reservation_id": r.reservation_id, "reference_id": r.reference_id, "note": r.note,
             "at": r.at.isoformat()} for r in rows]


def summary(owner_id: str) -> dict:
    from app.billing import service as billing

    ent = billing.entitlements(owner_id)
    since = _month_start()
    with session() as s:
        bal = wallet.balance(s, owner_id)
        rows = s.exec(select(CreditEvent.kind, func.coalesce(func.sum(CreditEvent.credits), 0), func.coalesce(func.sum(CreditEvent.reserved_delta), 0))
                      .where(CreditEvent.user_id == owner_id, CreditEvent.at >= since).group_by(CreditEvent.kind)).all()
    by = {k: (int(a), int(r)) for k, a, r in rows}
    consumed = -by.get("capture", (0, 0))[1] - by.get("usage", (0, 0))[0] - by.get(wallet.REFUND, (0, 0))[0]
    granted = sum(a for k, (a, _) in by.items() if k in ("grant", "topup") and a > 0)
    return {"available": bal["available"], "reserved": bal["reserved"], "lifetime_granted": bal["lifetime_granted"],
            "lifetime_consumed": bal["lifetime_consumed"], "month": {"since": since.isoformat(), "consumed": max(0, consumed), "granted": granted},
            "plan": {"id": ent["plan"], "name": ent["plan_name"], "status": ent["status"], "allowance": ent["credits"]["allowance"],
                     "period": ent["credits"]["period"], "price_book_version": ent["price_book_version"]}}


def analytics(owner_id: str, days: int = 30) -> dict:
    days = max(1, min(days, 365))
    since = now() - timedelta(days=days)
    with session() as s:
        tasks = s.exec(select(Task).where(Task.owner_id == owner_id, Task.created_at >= since)).all()
        ids = [t.id for t in tasks]
        invs = s.exec(select(Invocation).where(Invocation.task_id.in_(ids))).all() if ids else []  # type: ignore[attr-defined]
    daily, by_project, by_action = defaultdict(int), defaultdict(int), defaultdict(int)
    for t in tasks:
        net = t.captured_credits - t.refunded_credits
        daily[t.created_at.date().isoformat()] += net
        by_project[t.project_id or "(none)"] += net
        by_action[t.action] += net
    by_agent, by_model = defaultdict(lambda: defaultdict(int)), defaultdict(lambda: defaultdict(int))
    tok = {"fresh_input": 0, "cached_input": 0, "output": 0}
    cost = 0
    for i in invs:
        if not i.billable:
            continue
        for bucket, key in ((by_agent, i.agent), (by_model, f"{i.provider}/{i.model}")):
            bucket[key]["calls"] += 1
            bucket[key]["tokens"] += i.fresh_input_tokens + i.cached_input_tokens + i.output_tokens
        tok["fresh_input"] += i.fresh_input_tokens
        tok["cached_input"] += i.cached_input_tokens
        tok["output"] += i.output_tokens
        cost += i.billed_usd_pico
    settled = [t for t in tasks if t.status in TaskStatus.CLOSED]
    return {
        "days": days,
        "daily": [{"date": d, "credits": c} for d, c in sorted(daily.items())],
        "by_project": dict(by_project), "by_action": dict(by_action),
        "by_agent": {k: dict(v) for k, v in by_agent.items()}, "by_model": {k: dict(v) for k, v in by_model.items()},
        "tokens": tok, "billed_model_cost_usd": calc.fmt_usd(cost),
        "tasks": {"total": len(tasks), "settled": len(settled),
                  "failed_or_cancelled": sum(1 for t in settled if t.outcome and t.outcome != "success"),
                  "credits_released_on_failure": sum(t.released_credits for t in settled if t.outcome and t.outcome != "success"),
                  "credits_refunded": sum(t.refunded_credits for t in tasks)},
    }


def tasks(owner_id: Optional[str] = None, status: Optional[str] = None, limit: int = 50) -> list[dict]:
    with session() as s:
        q = select(Task)
        if owner_id:
            q = q.where(Task.owner_id == owner_id)
        if status:
            q = q.where(Task.status == status)
        rows = s.exec(q.order_by(Task.created_at.desc()).limit(max(1, min(limit, 200)))).all()
    return [{"task_id": t.id, "action": t.action, "status": t.status, "outcome": t.outcome, "project_id": t.project_id,
             "estimated_credits": t.estimated_credits, "reserved_credits": t.reserved_credits, "captured_credits": t.captured_credits,
             "released_credits": t.released_credits, "refunded_credits": t.refunded_credits, "created_at": t.created_at.isoformat()}
            for t in rows]


def reservations(owner_id: str, limit: int = 50) -> list[dict]:
    with session() as s:
        w = s.exec(select(Wallet).where(Wallet.owner_id == owner_id)).first()
        if w is None:
            return []
        rows = s.exec(select(Reservation).where(Reservation.wallet_id == w.id).order_by(Reservation.created_at.desc()).limit(limit)).all()
    return [r.model_dump(mode="json") for r in rows]


# ── operators ────────────────────────────────────────────────────────────
def reconciliation(stale_minutes: int = 30) -> dict:
    cutoff = now() - timedelta(minutes=stale_minutes)
    with session() as s:
        owners = [w.owner_id for w in s.exec(select(Wallet)).all()]
        stuck = s.exec(select(Task).where(Task.status.in_(TaskStatus.OPEN + (TaskStatus.SETTLING,)),  # type: ignore[attr-defined]
                                          Task.heartbeat_at < cutoff)).all()
        uncaptured = s.exec(select(Task).where(Task.uncaptured_credits > 0).order_by(Task.created_at.desc()).limit(100)).all()
        unattributed = s.exec(select(func.count(Invocation.id)).where(Invocation.task_id.is_(None))).one()  # type: ignore[union-attr]
        uncertain = s.exec(select(func.count(Invocation.id)).where(Invocation.status == "UNCERTAIN")).one()
        fallback = s.exec(select(Invocation.provider, Invocation.model, func.count(Invocation.id))
                          .where(Invocation.price_source == "FALLBACK").group_by(Invocation.provider, Invocation.model)).all()
    mismatched = []
    for o in owners:
        r = wallet.run(wallet.reconcile, o)
        if not r["ok"]:
            mismatched.append(r)
    return {"wallets_checked": len(owners), "wallet_mismatches": mismatched,
            "stuck_tasks": [{"task_id": t.id, "status": t.status, "action": t.action, "heartbeat_at": t.heartbeat_at.isoformat() if t.heartbeat_at else None}
                            for t in stuck],
            "uncaptured_tasks": [{"task_id": t.id, "uncaptured_credits": t.uncaptured_credits} for t in uncaptured],
            "unattributed_invocations": int(unattributed), "uncertain_invocations": int(uncertain),
            "fallback_priced_models": [{"model": f"{p}/{m}", "invocations": int(n)} for p, m, n in fallback]}


def metrics(days: int = 30) -> dict:
    since = now() - timedelta(days=max(1, min(days, 365)))
    with session() as s:
        rows = s.exec(select(Task, Estimate).where(Task.id == Estimate.task_id, Task.created_at >= since,
                                                    Task.status.in_(TaskStatus.CLOSED))).all()  # type: ignore[attr-defined]
        invs = s.exec(select(Invocation).where(Invocation.completed_at >= since)).all()
    errors = sorted(abs(e.est_credits - t.actual_credits) / t.actual_credits for t, e in rows if t.actual_credits > 0 and t.outcome == "success")
    p90 = errors[int(0.9 * (len(errors) - 1))] if errors else None
    by_agent, by_model = defaultdict(int), defaultdict(int)
    for i in invs:
        if i.billable:
            by_agent[i.agent] += i.cost_usd_pico
            by_model[f"{i.provider}/{i.model}"] += i.cost_usd_pico
    settled = [t for t, _ in rows]
    return {
        "days": days, "settled_tasks": len(settled),
        "estimation_error": {"samples": len(errors), "p90": round(p90, 4) if p90 is not None else None,
                             "target_p90": 0.2, "note": "Measured on successful tasks only; not meaningful until enough beta data."},
        "average_credits_per_task": round(sum(t.captured_credits for t in settled) / len(settled), 2) if settled else None,
        "refund_share": round(sum(1 for t in settled if t.refunded_credits) / len(settled), 4) if settled else None,
        "provider_timeouts": sum(1 for i in invs if i.status == "UNCERTAIN"),
        "failed_calls": sum(1 for i in invs if i.status == "FAILED"),
        "estimated_usage_calls": sum(1 for i in invs if i.usage_source == "ESTIMATED"),
        "actual_cost_usd_by_agent": {k: calc.fmt_usd(v) for k, v in by_agent.items()},
        "actual_cost_usd_by_model": {k: calc.fmt_usd(v) for k, v in by_model.items()},
    }
