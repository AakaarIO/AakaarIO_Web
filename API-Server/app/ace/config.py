# app/ace/config.py
# Read side of the price book: the active credit policy, the FX rate, and the
# price of a model at a point in time. Writes go through app/ace/admin.py.

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Optional

from sqlmodel import Session, or_, select

from app.core.config import IS_DEPLOYED

from .calc import Rates
from .errors import AceError, PolicyNotApproved
from .models import CreditPolicy, FxRate, ModelPrice, now


@dataclass(frozen=True)
class Price:
    id: Optional[int]
    provider: str
    model: str
    version: str
    rates: Rates
    source: str          # BOOK · FALLBACK
    verified: bool


# Minimum RESERVATIONS by product operation (credit architecture §8, decisions
# 1–2): a hold taken before the work starts, never a minimum charge. Settlement
# captures the verified usage and releases the rest — a deployment that
# reserved 180 and used 126 captures 126 and releases 54. Ordinary operations
# (and every ORION operation) reserve their estimate with no minimum.
RESERVATION_MINIMUMS: dict[str, int] = {
    "deployer.": 180,      # Deployer IO
    "maintenance.": 350,   # Maintenance IO (diagnosis, Bolt repairs)
}


def minimum_reservation(action: str) -> int:
    return next((n for prefix, n in RESERVATION_MINIMUMS.items() if action.startswith(prefix)), 0)


def active_policy(s: Session) -> CreditPolicy:
    """The newest APPROVED policy; outside production a DRAFT one is accepted so
    the system can be exercised before commercial sign-off. Production refuses
    to settle on an unapproved policy (brief §8)."""
    approved = s.exec(select(CreditPolicy).where(CreditPolicy.status == "APPROVED")
                      .order_by(CreditPolicy.approved_at.desc(), CreditPolicy.id.desc())).first()
    if approved:
        return approved
    draft = s.exec(select(CreditPolicy).where(CreditPolicy.status == "DRAFT").order_by(CreditPolicy.id.desc())).first()
    if draft is None:
        raise AceError("NO_CREDIT_POLICY", "No credit policy is configured.", 503)
    if IS_DEPLOYED:
        raise PolicyNotApproved(draft.version)
    return draft


def policy_by_version(s: Session, version: str) -> CreditPolicy:
    p = s.exec(select(CreditPolicy).where(CreditPolicy.version == version)).first()
    if p is None:
        raise AceError("NO_CREDIT_POLICY", f"Credit policy {version} is missing.", 500)
    return p


def active_fx(s: Session, base: str = "USD", quote: str = "INR") -> FxRate:
    fx = s.exec(select(FxRate).where(FxRate.base == base, FxRate.quote == quote, FxRate.status == "ACTIVE",
                                     FxRate.effective_from <= now())
                .order_by(FxRate.effective_from.desc(), FxRate.id.desc())).first()
    if fx is None:
        raise AceError("NO_FX_RATE", f"No {base}→{quote} rate is configured.", 503)
    return fx


def _key(ref: str) -> tuple[str, str]:
    provider, _, model = ref.partition("/")
    return provider, model


def price_for(s: Session, provider: str, model: str, at: Optional[datetime] = None, fallback: Optional[str] = None) -> Price:
    """The price in force for `provider/model` at `at`; an unlisted model is priced
    with `fallback` and marked FALLBACK (never silently treated as free)."""
    at = at or now()
    row = s.exec(select(ModelPrice).where(ModelPrice.provider == provider, ModelPrice.model == model,
                                          ModelPrice.status.in_(("ACTIVE", "RETIRED")), ModelPrice.effective_from <= at,  # type: ignore[attr-defined]
                                          or_(ModelPrice.effective_until.is_(None), ModelPrice.effective_until > at))  # type: ignore[union-attr]
                 .order_by(ModelPrice.effective_from.desc(), ModelPrice.id.desc())).first()
    if row is not None:
        return Price(row.id, row.provider, row.model, row.version,
                     Rates(row.fresh_input_pico_per_token, row.cached_input_pico_per_token, row.output_pico_per_token),
                     "BOOK", row.verified)
    if provider == "openrouter" and model.endswith(":free"):
        # OpenRouter's free variants are free to us; billing them at the
        # fallback model's rate charged customers for usage that cost nothing.
        return Price(None, provider, model, "openrouter-free", Rates(0, 0, 0), "FREE", True)
    if not fallback:
        raise AceError("NO_MODEL_PRICE", f"No price for {provider}/{model}.", 500)
    fp, fm = _key(fallback)
    base = price_for(s, fp, fm, at, None)
    return Price(base.id, base.provider, base.model, base.version, base.rates, "FALLBACK", False)


def profile_price(s: Session, ref: str, at: Optional[datetime] = None) -> Price:
    p, m = _key(ref)
    return price_for(s, p, m, at, None)
