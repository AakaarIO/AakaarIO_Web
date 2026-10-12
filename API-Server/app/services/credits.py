# app/services/credits.py
# P8 — the credit ledger. Every LLM-spending endpoint charges here first.
#
# The debit is a single conditional UPDATE (credits >= cost), so two parallel
# requests can never both spend the last credits — no read-modify-write race.
# The ledger row and the credits.changed integration event (IP-05) commit in
# the same transaction as the balance change.

import logging
from contextlib import contextmanager
from typing import Iterator, Optional
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import update
from sqlmodel import Session, select

from app.models import engine
from app.models.user import CreditLedger, User
from app.services.outbox import emit

log = logging.getLogger("aakaario.credits")

# Cost per call, in credits. One place to tune pricing.
COSTS: dict[str, int] = {
    "pipeline": 20,
    "blueprint": 5,
    "followups": 1,
    "design.generate": 2,
    "design.generate_ui": 5,
    "design.generate_jsx": 5,
    "design.arix": 1,
    "backend.generate": 10,
    "generate_full": 15,
    "deploy": 25,
}

LOW_BALANCE = 20


class InsufficientCredits(HTTPException):
    def __init__(self, needed: int):
        super().__init__(status_code=402, detail=f"Not enough credits ({needed} required)")


def _apply(uid: str, delta: int, reason: str, ref: Optional[str]) -> int:
    key = UUID(str(uid))
    with Session(engine) as session:
        stmt = update(User).where(User.uid == key)
        if delta < 0:
            stmt = stmt.where(User.credits >= -delta)
        result = session.execute(stmt.values(credits=User.credits + delta))
        if result.rowcount == 0:
            session.rollback()
            raise InsufficientCredits(-delta)

        balance = session.exec(select(User.credits).where(User.uid == key)).one()
        session.add(CreditLedger(user_uid=str(key), delta=delta, balance_after=balance,
                                 reason=reason, ref=ref))
        emit(session, "credits.changed", tenant_key=str(key), subject=("user", str(key)),
             payload={"delta": delta, "balance": balance, "reason": reason,
                      "low_balance": balance < LOW_BALANCE})
        session.commit()
        return balance


def charge(uid: str, reason: str, *, ref: Optional[str] = None, amount: Optional[int] = None) -> int:
    """Debit COSTS[reason] (or `amount`). Raises InsufficientCredits (402)."""
    from app.core.context import current_user_id

    # Attribute any LLM spend that follows in this context to the payer (IP-50).
    current_user_id.set(str(uid))
    cost = COSTS[reason] if amount is None else amount
    return _apply(uid, -cost, reason, ref)


def refund(uid: str, reason: str, *, ref: Optional[str] = None, amount: Optional[int] = None) -> int:
    cost = COSTS[reason] if amount is None else amount
    return _apply(uid, cost, f"refund:{reason}", ref)


def grant(uid: str, amount: int, reason: str, *, ref: Optional[str] = None) -> int:
    return _apply(uid, amount, reason, ref)


class Charge:
    """Handle for one debit, so a failed generation can give the credits back once."""

    def __init__(self, uid: str, reason: str, ref: Optional[str]):
        self.uid, self.reason, self.ref = uid, reason, ref
        self.refunded = False

    def refund(self) -> None:
        if self.refunded:
            return
        self.refunded = True
        try:
            refund(self.uid, self.reason, ref=self.ref)
        except Exception as e:  # noqa: BLE001 - a refund failure must not mask the real error
            log.error("refund failed for %s/%s: %s", self.uid, self.reason, e)


@contextmanager
def credit_charge(uid: str, reason: str, *, ref: Optional[str] = None) -> Iterator[Charge]:
    """
    Charge up front; refund automatically if the block raises. Error responses
    that are *returned* rather than raised call `charge.refund()` explicitly.
    """
    charge(uid, reason, ref=ref)   # also attributes LLM spend in the block to uid (IP-50)
    handle = Charge(uid, reason, ref)
    try:
        yield handle
    except BaseException:
        handle.refund()
        raise


__all__ = ["COSTS", "Charge", "InsufficientCredits", "charge", "credit_charge", "grant", "refund"]
