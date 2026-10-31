# app/ace/wallet.py
# The only code that changes a credit balance.
#
# Every change is ONE conditional UPDATE on the wallet row —
#     available = available + Δa, reserved = reserved + Δr
#     WHERE available + Δa >= 0 AND reserved + Δr >= 0
# — plus ONE ledger row recording Δa, Δr and the balances after, in the same
# transaction. The UPDATE takes the row lock (Postgres) / the write lock
# (SQLite), so concurrent requests serialise and a balance can never go
# negative (also enforced by CHECK constraints). Each change carries an
# idempotency key that is UNIQUE in the ledger: replaying a request returns
# the first result and moves nothing.

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Optional

from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, func, select

from app.billing.models import CreditEvent

from .errors import AceError, InsufficientCredits
from .models import Wallet, now

log = logging.getLogger("aakaario.ace.wallet")

GRANT, RESERVE, CAPTURE, RELEASE = "grant", "reserve", "capture", "release"
USAGE = "usage"            # legacy direct debit (billing.service.record_usage): consumed without a reservation
REFUND, REVERSAL, ADJUSTMENT, EXPIRY = "refund", "reversal", "adjustment", "expiry"
LEGACY_NON_FINANCIAL = ("estimate",)


@dataclass(frozen=True)
class Move:
    available: int        # Δ available
    reserved: int = 0     # Δ reserved
    granted: int = 0      # Δ lifetime_granted
    consumed: int = 0     # Δ lifetime_consumed


def _plan_id(s: Session, owner_id: str) -> str:
    from app.billing.models import BillingAccount

    acc = s.get(BillingAccount, owner_id)
    return acc.plan_id if acc else "start"


def wallet(s: Session, owner_id: str) -> Wallet:
    """The owner's wallet, created on first use from the ledger they already have
    (so balances from before ACE carry over exactly)."""
    w = s.exec(select(Wallet).where(Wallet.owner_id == owner_id)).first()
    if w:
        return w
    rows = s.exec(select(CreditEvent.kind, func.coalesce(func.sum(CreditEvent.credits), 0),
                         func.coalesce(func.sum(CreditEvent.reserved_delta), 0))
                  .where(CreditEvent.user_id == owner_id, CreditEvent.kind.not_in(LEGACY_NON_FINANCIAL))  # type: ignore[attr-defined]
                  .group_by(CreditEvent.kind)).all()
    available = sum(int(a) for _, a, _ in rows)
    reserved = sum(int(r) for _, _, r in rows)
    granted = sum(int(a) for k, a, _ in rows if k in ("grant", "topup") and int(a) > 0)
    consumed = -sum(int(a) for k, a, _ in rows if k in ("usage", CAPTURE))
    w = Wallet(owner_id=owner_id, workspace_id=owner_id, available_credits=max(0, available), reserved_credits=max(0, reserved),
               lifetime_granted=granted, lifetime_consumed=max(0, consumed))
    # A concurrent creation makes this flush (or the commit) fail on the unique
    # owner_id: `run()` retries and then finds that wallet. Callers that manage
    # their own transaction call ensure_wallet() first, so they never race here.
    s.add(w)
    s.flush()
    return w


def ensure_wallet(owner_id: str) -> None:
    """Create the wallet in its own short transaction (idempotent)."""
    run(wallet, owner_id)


def find(s: Session, idempotency_key: str) -> Optional[CreditEvent]:
    return s.exec(select(CreditEvent).where(CreditEvent.idempotency_key == idempotency_key)).first()


def apply(s: Session, owner_id: str, kind: str, move: Move, *, idempotency_key: str, task_id: Optional[str] = None,
          reservation_id: Optional[str] = None, reference_id: Optional[str] = None, note: str = "",
          meta: Optional[dict] = None, plan_id: Optional[str] = None, model_mix: Optional[dict] = None,
          cost_inr: Optional[float] = None) -> CreditEvent:
    """Apply one balance change and its ledger row inside the caller's transaction.
    Raises InsufficientCredits (nothing changes) when it would go negative."""
    done = find(s, idempotency_key)
    if done is not None:
        return done
    w = wallet(s, owner_id)
    res = s.execute(
        update(Wallet)
        .where(Wallet.id == w.id,
               Wallet.available_credits + move.available >= 0,
               Wallet.reserved_credits + move.reserved >= 0)
        .values(available_credits=Wallet.available_credits + move.available,
                reserved_credits=Wallet.reserved_credits + move.reserved,
                lifetime_granted=Wallet.lifetime_granted + move.granted,
                lifetime_consumed=Wallet.lifetime_consumed + move.consumed,
                version=Wallet.version + 1, updated_at=now())
        .execution_options(synchronize_session=False)
    )
    if res.rowcount != 1:
        avail = s.exec(select(Wallet.available_credits).where(Wallet.id == w.id)).one()
        if move.available < 0:
            raise InsufficientCredits(-move.available, int(avail))
        raise AceError("RESERVATION_STATE", "That reservation has already been settled.", 409)
    avail, reserved = s.exec(select(Wallet.available_credits, Wallet.reserved_credits).where(Wallet.id == w.id)).one()
    ev = CreditEvent(user_id=owner_id, kind=kind, credits=move.available, reserved_delta=move.reserved,
                     balance_after=int(avail), reserved_after=int(reserved), wallet_id=w.id, task_id=task_id,
                     reservation_id=reservation_id, idempotency_key=idempotency_key, reference_id=reference_id,
                     meta=meta, note=note[:200], plan_id=plan_id or _plan_id(s, owner_id),
                     model_mix=model_mix, cost_inr=cost_inr)
    s.add(ev)
    s.flush()
    return ev


def run(fn, *args, **kwargs):
    """Run `fn(session, ...)` in its own transaction, retrying once if a concurrent
    request with the same idempotency key won the race (then its result is returned)."""
    from .db import session

    for attempt in (1, 2):
        with session() as s:
            try:
                out = fn(s, *args, **kwargs)
                s.commit()
                return out
            except IntegrityError:
                s.rollback()
                if attempt == 2:
                    raise
    raise RuntimeError("unreachable")


# ── public operations (each takes the caller's session) ──────────────────
def grant(s: Session, owner_id: str, credits: int, *, idempotency_key: str, source: str, note: str = "",
          reference_id: Optional[str] = None, kind: str = GRANT, plan_id: Optional[str] = None) -> CreditEvent:
    """Add credits — only after a verified payment, a plan renewal, a trial or an
    approved adjustment. `source` (trial · plan · topup · admin …) is kept in meta."""
    if credits <= 0:
        raise AceError("BAD_GRANT", "A grant must be a positive number of credits.")
    return apply(s, owner_id, kind, Move(available=credits, granted=credits), idempotency_key=idempotency_key,
                 reference_id=reference_id, note=note, meta={"source": source}, plan_id=plan_id)


def balance(s: Session, owner_id: str) -> dict:
    w = wallet(s, owner_id)
    s.refresh(w)
    return {"wallet_id": w.id, "available": w.available_credits, "reserved": w.reserved_credits,
            "lifetime_granted": w.lifetime_granted, "lifetime_consumed": w.lifetime_consumed}


def reconcile(s: Session, owner_id: str) -> dict:
    """Wallet vs the ledger. They must agree; a difference is an incident, not something to auto-fix."""
    w = wallet(s, owner_id)
    s.refresh(w)
    a, r = s.exec(select(func.coalesce(func.sum(CreditEvent.credits), 0), func.coalesce(func.sum(CreditEvent.reserved_delta), 0))
                  .where(CreditEvent.user_id == owner_id, CreditEvent.kind.not_in(LEGACY_NON_FINANCIAL))).one()  # type: ignore[attr-defined]
    return {"owner_id": owner_id, "wallet_available": w.available_credits, "ledger_available": int(a),
            "wallet_reserved": w.reserved_credits, "ledger_reserved": int(r),
            "ok": w.available_credits == int(a) and w.reserved_credits == int(r)}
