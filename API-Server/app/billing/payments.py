"""Razorpay, over its REST API (no SDK).

Configured by the server .env only:
  RAZORPAY_KEY_ID          public key id (also sent to the browser's checkout)
  RAZORPAY_KEY_SECRET      API secret — signs and authenticates; never leaves the server
  RAZORPAY_WEBHOOK_SECRET  the webhook's own secret (Dashboard → Webhooks)

Without the key pair, checkout is off and `configured()` is False — nothing
here pretends a payment happened.
"""

from __future__ import annotations

import hashlib
import hmac
import os

import httpx

API = "https://api.razorpay.com/v1"


class ProviderError(Exception):
    pass


def configured() -> bool:
    return bool(os.getenv("RAZORPAY_KEY_ID") and os.getenv("RAZORPAY_KEY_SECRET"))


def key_id() -> str | None:
    return os.getenv("RAZORPAY_KEY_ID") or None


def _call(method: str, path: str, json: dict | None = None) -> dict:
    try:
        with httpx.Client(base_url=API, auth=(os.environ["RAZORPAY_KEY_ID"], os.environ["RAZORPAY_KEY_SECRET"]), timeout=15) as c:
            r = c.request(method, path, json=json)
    except httpx.HTTPError as e:
        raise ProviderError(f"Razorpay unreachable: {e.__class__.__name__}") from e
    if r.status_code >= 400:
        try:
            desc = r.json().get("error", {}).get("description") or r.text[:200]
        except ValueError:
            desc = r.text[:200]
        raise ProviderError(f"Razorpay {r.status_code}: {desc}")
    return r.json()


def create_order(amount_paise: int, receipt: str, notes: dict) -> dict:
    return _call("POST", "/orders", {"amount": amount_paise, "currency": "INR", "receipt": receipt[:40], "notes": notes})


def fetch_payment(payment_id: str) -> dict:
    return _call("GET", f"/payments/{payment_id}")


def capture(payment_id: str, amount_paise: int) -> dict:
    return _call("POST", f"/payments/{payment_id}/capture", {"amount": amount_paise, "currency": "INR"})


def _sign(secret: str, message: bytes) -> str:
    return hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()


def verify_payment_signature(provider_order_id: str, payment_id: str, signature: str) -> bool:
    """Checkout's handler signature: HMAC-SHA256(order_id|payment_id, key secret)."""
    secret = os.getenv("RAZORPAY_KEY_SECRET")
    if not (secret and signature):
        return False
    return hmac.compare_digest(_sign(secret, f"{provider_order_id}|{payment_id}".encode()), signature)


def verify_webhook_signature(body: bytes, signature: str) -> bool:
    secret = os.getenv("RAZORPAY_WEBHOOK_SECRET")
    if not (secret and signature):
        return False
    return hmac.compare_digest(_sign(secret, body), signature)
