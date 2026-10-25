"""Stripe, over the official SDK (StripeClient, hosted Checkout Sessions).

Configured by the server .env only (docs/stripe-payments.md):
  PAYMENT_PROVIDER=stripe   switches checkout from Razorpay to Stripe
  STRIPE_SECRET_KEY         restricted key rk_… (preferred) or sk_…; never leaves the server
  STRIPE_WEBHOOK_SECRET     the endpoint's whsec_… (Dashboard → Webhooks, or `stripe listen`)
  APP_ENV                   production ⇒ only live keys; anything else ⇒ only test keys

Card details are entered on Stripe's hosted page, so they never reach this
server. Without a key `configured()` is False and nothing pretends a payment
happened; a key in the wrong mode for APP_ENV is refused (`mode_problem()`).
"""

from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone

import stripe

from app.core.config import FRONTEND_URL

# Shows up in the Dashboard to tell this flow's sessions apart (8-letter suffix, per Stripe).
INTEGRATION_ID = "aakaario-addons-qkrvbmtz"
SESSION_MINUTES = 30  # Stripe's minimum lifetime for a Checkout Session


class ProviderError(Exception):
    pass


def _key() -> str:
    return (os.getenv("STRIPE_SECRET_KEY") or "").strip()


def configured() -> bool:
    return bool(_key())


def live_key() -> bool:
    return _key().startswith(("sk_live_", "rk_live_"))


def production() -> bool:
    return (os.getenv("APP_ENV") or "development").strip().lower() == "production"


def mode_problem() -> str | None:
    """Why the configured key mustn't be used here, or None. Live money only in
    production; test keys never in production (they'd 'sell' for free)."""
    k = _key()
    if not k:
        return "STRIPE_SECRET_KEY is not set"
    if not k.startswith(("sk_test_", "rk_test_", "sk_live_", "rk_live_")):
        return "STRIPE_SECRET_KEY is not a Stripe secret or restricted key"
    if live_key() and not production():
        return "a live Stripe key is configured but APP_ENV is not production"
    if not live_key() and production():
        return "a test Stripe key is configured but APP_ENV is production"
    return None


def _client() -> stripe.StripeClient:
    return stripe.StripeClient(_key(), max_network_retries=2)


def create_session(*, order_id: int, user_id: str, kind: str, amount_minor: int, currency: str, description: str,
                   idempotency_key: str) -> dict:
    """One-line hosted Checkout for an order the server already priced."""
    expires = datetime.now(timezone.utc) + timedelta(minutes=SESSION_MINUTES + 1)
    meta = {"order_id": str(order_id), "user_id": user_id, "kind": kind}
    params = {
        "mode": "payment",
        "line_items": [{
            "quantity": 1,
            "price_data": {"currency": currency.lower(), "unit_amount": amount_minor,
                           "product_data": {"name": f"AakaarIO order #{order_id}", "description": description[:500] or kind}},
        }],
        "client_reference_id": str(order_id),
        "metadata": meta,
        "payment_intent_data": {"metadata": meta, "description": f"AakaarIO order #{order_id}"},
        "success_url": f"{FRONTEND_URL}/pricing/return?session_id={{CHECKOUT_SESSION_ID}}",
        "cancel_url": f"{FRONTEND_URL}/pricing?checkout=cancelled",
        "expires_at": int(expires.timestamp()),
        "integration_identifier": INTEGRATION_ID,
    }
    try:
        s = _client().v1.checkout.sessions.create(params, {"idempotency_key": idempotency_key})
    except stripe.StripeError as e:
        raise ProviderError(f"Stripe: {e.__class__.__name__}: {getattr(e, 'user_message', None) or e.code or ''}") from e
    return _plain(s)


def fetch_session(session_id: str) -> dict:
    try:
        return _plain(_client().v1.checkout.sessions.retrieve(session_id))
    except stripe.StripeError as e:
        raise ProviderError(f"Stripe: {e.__class__.__name__}") from e


def expire_session(session_id: str) -> None:
    try:
        _client().v1.checkout.sessions.expire(session_id)
    except stripe.StripeError:
        pass  # already completed or expired — the caller re-checks state anyway


def parse_webhook(body: bytes, signature: str) -> dict:
    """Verify Stripe-Signature over the raw body (5-minute replay window) and
    return the event. Raises ProviderError when it isn't genuinely from Stripe."""
    secret = (os.getenv("STRIPE_WEBHOOK_SECRET") or "").strip()
    if not (secret and signature):
        raise ProviderError("webhook secret or signature missing")
    try:
        event = stripe.Webhook.construct_event(body, signature, secret)
    except (ValueError, stripe.SignatureVerificationError) as e:
        raise ProviderError("invalid webhook signature or payload") from e
    return _plain(event)


def _plain(obj) -> dict:
    """SDK objects → plain dicts (what the rest of billing works with)."""
    return obj.to_dict() if hasattr(obj, "to_dict") else dict(obj)
