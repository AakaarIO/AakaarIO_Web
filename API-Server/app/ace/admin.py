# app/ace/admin.py
# Operator-only changes: price book, FX, credit policy, manual adjustments,
# refunds. Each one is audited (who, why, before/after) and idempotent.
#
# There is no platform-admin role in AakaarIO, so operators are an explicit
# allow-list: ACE_ADMIN_UIDS (comma-separated user ids).

from __future__ import annotations

import os
from typing import Optional

from fastapi import HTTPException
from sqlalchemy import update
from sqlmodel import Session, select

from app.services.audit_service import audit

from . import engine, wallet
from .db import session
from .errors import AceError
from .models import Adjustment, CreditPolicy, FxRate, ModelPrice, now


def admin_uids() -> set[str]:
    return {u.strip() for u in (os.getenv("ACE_ADMIN_UIDS") or "").split(",") if u.strip()}


def require_admin(user: dict) -> str:
    uid = str(user.get("uid") or "")
    if not uid or uid not in admin_uids():
        raise HTTPException(status_code=403, detail="Credit administration is limited to operators.")
    return uid


def _audit(actor: str, action: str, **payload) -> None:
    audit.log("ACE_ADMIN_ACTION", actor_type="USER", payload={"actor": actor, "action": action, **payload})


# ── price book ────────────────────────────────────────────────────────────
def list_price_book() -> dict:
    with session() as s:
        return {
            "models": [p.model_dump(mode="json") for p in s.exec(select(ModelPrice).order_by(ModelPrice.provider, ModelPrice.model, ModelPrice.id)).all()],
            "fx": [f.model_dump(mode="json") for f in s.exec(select(FxRate).order_by(FxRate.id)).all()],
            "policies": [p.model_dump(mode="json") for p in s.exec(select(CreditPolicy).order_by(CreditPolicy.id)).all()],
        }


def publish_model_price(actor: str, *, provider: str, model: str, version: str, fresh: int, cached: int, output: int,
                        verified: bool, note: str = "") -> dict:
    """A new price version. The previous active version for the model is retired
    (kept for the transactions that used it) — rows are never edited in place."""
    if min(fresh, cached, output) < 0:
        raise AceError("BAD_PRICE", "Prices can't be negative.")
    with session() as s:
        if s.exec(select(ModelPrice).where(ModelPrice.provider == provider, ModelPrice.model == model, ModelPrice.version == version)).first():
            raise AceError("DUPLICATE_VERSION", f"{provider}/{model} already has a version {version}.", 409)
        at = now()
        old = s.exec(select(ModelPrice).where(ModelPrice.provider == provider, ModelPrice.model == model, ModelPrice.status == "ACTIVE")).all()
        for o in old:
            s.execute(update(ModelPrice).where(ModelPrice.id == o.id).values(status="RETIRED", effective_until=at)
                      .execution_options(synchronize_session=False))
        row = ModelPrice(provider=provider, model=model, version=version, fresh_input_pico_per_token=fresh,
                         cached_input_pico_per_token=cached, output_pico_per_token=output, verified=verified, note=note[:240],
                         effective_from=at, created_by=actor)
        s.add(row)
        s.commit()
        s.refresh(row)
    _audit(actor, "publish_model_price", provider=provider, model=model, version=version, retired=[o.version for o in old],
           fresh=fresh, cached=cached, output=output, verified=verified)
    return row.model_dump(mode="json")


def set_price_status(actor: str, price_id: int, status: str) -> dict:
    if status not in ("ACTIVE", "RETIRED"):
        raise AceError("BAD_STATUS", "Status is ACTIVE or RETIRED.")
    with session() as s:
        row = s.get(ModelPrice, price_id)
        if row is None:
            raise AceError("NOT_FOUND", "No such price.", 404)
        before = row.status
        s.execute(update(ModelPrice).where(ModelPrice.id == price_id)
                  .values(status=status, effective_until=None if status == "ACTIVE" else now()).execution_options(synchronize_session=False))
        s.commit()
        row = s.get(ModelPrice, price_id)
        s.refresh(row)
    _audit(actor, "set_price_status", price_id=price_id, before=before, after=status)
    return row.model_dump(mode="json")


def publish_fx(actor: str, *, rate_micro: int, version: str, note: str = "") -> dict:
    if rate_micro <= 0:
        raise AceError("BAD_FX", "The rate must be positive.")
    with session() as s:
        if s.exec(select(FxRate).where(FxRate.version == version)).first():
            raise AceError("DUPLICATE_VERSION", f"FX version {version} exists.", 409)
        for o in s.exec(select(FxRate).where(FxRate.status == "ACTIVE")).all():
            s.execute(update(FxRate).where(FxRate.id == o.id).values(status="RETIRED").execution_options(synchronize_session=False))
        row = FxRate(rate_micro=rate_micro, version=version, note=note[:240], created_by=actor)
        s.add(row)
        s.commit()
        s.refresh(row)
    _audit(actor, "publish_fx", version=version, rate_micro=rate_micro)
    return row.model_dump(mode="json")


def create_policy(actor: str, **fields) -> dict:
    allowed = {"version", "inr_per_credit_pico", "min_credits_per_task", "cost_basis", "basis_profile", "fallback_price",
               "reservation_ttl_minutes", "failure_policy", "note"}
    data = {k: v for k, v in fields.items() if k in allowed and v is not None}
    if data.get("inr_per_credit_pico", 1) <= 0:
        raise AceError("BAD_POLICY", "₹ per credit must be positive.")
    if data.get("cost_basis", "ACTUAL") not in ("ACTUAL", "PROFILE"):
        raise AceError("BAD_POLICY", "cost_basis is ACTUAL or PROFILE.")
    with session() as s:
        if s.exec(select(CreditPolicy).where(CreditPolicy.version == data["version"])).first():
            raise AceError("DUPLICATE_VERSION", f"Policy {data['version']} exists.", 409)
        row = CreditPolicy(**data, status="DRAFT", created_by=actor)
        s.add(row)
        s.commit()
        s.refresh(row)
    _audit(actor, "create_policy", version=row.version, fields={k: v for k, v in data.items() if k != "note"})
    return row.model_dump(mode="json")


def approve_policy(actor: str, version: str, reason: str) -> dict:
    """Commercial sign-off. The previously approved policy is retired; tasks already
    reserved keep settling on the version they were reserved under."""
    if not reason.strip():
        raise AceError("REASON_REQUIRED", "Give a reason for the approval.")
    with session() as s:
        row = s.exec(select(CreditPolicy).where(CreditPolicy.version == version)).first()
        if row is None:
            raise AceError("NOT_FOUND", "No such policy.", 404)
        if row.status == "APPROVED":
            return row.model_dump(mode="json")
        for o in s.exec(select(CreditPolicy).where(CreditPolicy.status == "APPROVED")).all():
            s.execute(update(CreditPolicy).where(CreditPolicy.id == o.id).values(status="RETIRED").execution_options(synchronize_session=False))
        s.execute(update(CreditPolicy).where(CreditPolicy.id == row.id)
                  .values(status="APPROVED", approved_by=actor, approved_at=now()).execution_options(synchronize_session=False))
        s.commit()
        row = s.exec(select(CreditPolicy).where(CreditPolicy.version == version)).one()
        s.refresh(row)
    _audit(actor, "approve_policy", version=version, reason=reason[:400])
    return row.model_dump(mode="json")


# ── money ─────────────────────────────────────────────────────────────────
def adjust(actor: str, *, owner_id: str, credits: int, reason: str, idempotency_key: str, task_id: Optional[str] = None) -> dict:
    """A manual credit (+) or debit (−). Never below zero; reason and key required."""
    if credits == 0:
        raise AceError("BAD_ADJUSTMENT", "An adjustment can't be zero.")
    if len(reason.strip()) < 5:
        raise AceError("REASON_REQUIRED", "Give a reason (at least 5 characters).")
    key = f"adjust:{idempotency_key}"

    def _go(s: Session) -> dict:
        prior = s.exec(select(Adjustment).where(Adjustment.idempotency_key == key)).first()
        if prior:
            return {**prior.model_dump(mode="json"), "duplicate": True}
        w = wallet.wallet(s, owner_id)
        s.refresh(w)
        before = w.available_credits
        move = wallet.Move(available=credits, granted=credits if credits > 0 else 0, consumed=-credits if credits < 0 else 0)
        ev = wallet.apply(s, owner_id, wallet.ADJUSTMENT, move, idempotency_key=key, task_id=task_id, note=reason[:200],
                          meta={"approved_by": actor, "reason": reason[:400]})
        adj = Adjustment(wallet_id=w.id, task_id=task_id, adjustment_type="CREDIT" if credits > 0 else "DEBIT", credits=credits,
                         reason=reason[:400], approved_by=actor, idempotency_key=key, balance_before=before,
                         balance_after=int(ev.balance_after or 0))
        s.add(adj)
        s.flush()
        return {**adj.model_dump(mode="json"), "duplicate": False}

    out = wallet.run(_go)
    if not out.get("duplicate"):
        _audit(actor, "adjust", owner_id=owner_id, credits=credits, reason=reason[:400], idempotency_key=idempotency_key,
               balance_before=out["balance_before"], balance_after=out["balance_after"])
    return out


def refund(actor: str, *, task_id: str, credits: int, reason: str, idempotency_key: str) -> dict:
    if len(reason.strip()) < 5:
        raise AceError("REASON_REQUIRED", "Give a reason (at least 5 characters).")
    out = engine.refund(task_id, credits, reason=reason, approved_by=actor, idempotency_key=f"refund:{idempotency_key}")
    if not out.get("duplicate"):
        _audit(actor, "refund", task_id=task_id, credits=credits, reason=reason[:400], idempotency_key=idempotency_key)
    return out
