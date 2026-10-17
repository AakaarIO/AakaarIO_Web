"""Choosing a plan: instant while no payment gateway is configured, a verified
payment before the plan changes once one is. Razorpay is replaced by a fake that
signs exactly as Razorpay does (same one as test_addons)."""
from __future__ import annotations

import pytest

from app.billing import pricebook as pb
from app.billing import service
from tests.test_addons import P, FakeRazorpay, SECRET, c  # noqa: F401 — the `c` fixture (gateway ON)

import hashlib
import hmac


@pytest.fixture
def nogw(c, monkeypatch):  # noqa: F811
    """Same app, but with the payment gateway switched off."""
    monkeypatch.delenv("RAZORPAY_KEY_ID", raising=False)
    monkeypatch.delenv("RAZORPAY_KEY_SECRET", raising=False)
    return c


def choose(c, plan, interval="month"):  # noqa: F811
    return c.post(f"{P}/plan", json={"plan_id": plan, "interval": interval}, headers=c.hdrs)


def test_without_gateway_any_plan_is_activated_and_used(nogw):
    r = choose(nogw, "starter")
    assert r.status_code == 200 and r.json()["mode"] == "activated" and r.json()["paid"] is False
    me = nogw.get(f"{P}/me", headers=nogw.hdrs).json()
    assert me["plan"] == "starter"
    assert me["credits"]["balance"] >= pb.PLANS["starter"]["credits"]["amount"]
    # the sales-led plans are selectable too until payments exist
    assert choose(nogw, "enterprise").json()["mode"] == "activated"
    assert nogw.get(f"{P}/me", headers=nogw.hdrs).json()["plan"] == "enterprise"


def test_unknown_plan_and_same_plan(nogw):
    assert choose(nogw, "nope").status_code == 404
    assert choose(nogw, "start").json()["mode"] == "unchanged"  # a new account is on Start


def test_credits_are_granted_once_per_plan(nogw):
    choose(nogw, "starter")
    first = nogw.get(f"{P}/me", headers=nogw.hdrs).json()["credits"]["balance"]
    choose(nogw, "pro")
    choose(nogw, "starter")  # back again — no second grant
    after = nogw.get(f"{P}/me", headers=nogw.hdrs).json()["credits"]["balance"]
    assert after == first + pb.PLANS["pro"]["credits"]["amount"]


def test_requires_sign_in(nogw):
    assert nogw.post(f"{P}/plan", json={"plan_id": "starter"}).status_code == 401


def test_with_gateway_a_paid_plan_is_not_activated_until_paid(c):  # noqa: F811
    r = choose(c, "pro", "month")
    assert r.status_code == 200 and r.json()["mode"] == "payment"
    order = r.json()["checkout"]
    assert order["amount_paise"] > 0
    # not paid yet → still on Start
    assert c.get(f"{P}/me", headers=c.hdrs).json()["plan"] == "start"
    # a wrong signature never changes the plan
    bad = c.post(f"{P}/checkout/verify", headers=c.hdrs, json={"order_id": order["id"], "razorpay_order_id": order["provider_order_id"], "razorpay_payment_id": "pay_x", "razorpay_signature": "bad"})
    assert bad.status_code >= 400
    assert c.get(f"{P}/me", headers=c.hdrs).json()["plan"] == "start"


def test_with_gateway_verified_payment_activates_the_plan(c, monkeypatch):  # noqa: F811
    from app.billing import payments
    rz = FakeRazorpay()
    for fn in ("create_order", "fetch_payment", "capture"):
        monkeypatch.setattr(payments, fn, getattr(rz, fn))
    order = choose(c, "starter", "month").json()["checkout"]
    pid, sig = rz.pay(order["provider_order_id"])
    ok = c.post(f"{P}/checkout/verify", headers=c.hdrs, json={"order_id": order["id"], "razorpay_order_id": order["provider_order_id"], "razorpay_payment_id": pid, "razorpay_signature": sig})
    assert ok.status_code == 200, ok.text
    assert c.get(f"{P}/me", headers=c.hdrs).json()["plan"] == "starter"
    # replaying the verification changes nothing (and doesn't grant twice)
    bal = c.get(f"{P}/me", headers=c.hdrs).json()["credits"]["balance"]
    c.post(f"{P}/checkout/verify", headers=c.hdrs, json={"order_id": order["id"], "razorpay_order_id": order["provider_order_id"], "razorpay_payment_id": pid, "razorpay_signature": sig})
    assert c.get(f"{P}/me", headers=c.hdrs).json()["credits"]["balance"] == bal


def test_with_gateway_free_plan_is_instant_and_quote_plans_need_sales(c):  # noqa: F811
    choose(c, "starter")  # opens an order only
    assert choose(c, "start").json()["mode"] == "unchanged"
    r = choose(c, "enterprise")
    assert r.status_code == 409 and "Sales" in r.text
