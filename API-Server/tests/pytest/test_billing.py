"""ORION plans: pricing, trial, Razorpay checkout verification and webhooks."""
import hashlib
import hmac
import json
import time
import uuid

import pytest
from sqlmodel import Session, select

import app.api.billing as billing_api
from app.models import engine
from app.models.integration import IntegrationOutbox
from app.models.user import User
from app.services import billing


def _user(email):
    with Session(engine) as s:
        return s.get(User, email)


def test_prices_follow_the_sheet():
    basic = billing.price_for("orion_basic", "monthly", "INR")
    assert basic == {"plan": "orion_basic", "cycle": "monthly", "currency": "INR", "list": 8000, "gst": 1440.0,
                     "total": 9440.0}
    assert billing.price_for("orion_basic", "annual", "INR")["list"] == 76800  # 20% off yearly
    assert billing.price_for("orion_pro", "monthly", "USD") == {"plan": "orion_pro", "cycle": "monthly",
                                                                "currency": "USD", "list": 259, "gst": 0.0,
                                                                "total": 259.0}
    pro = billing.entitlements_for("orion_pro")
    assert pro["automation"] and pro["automation_runs"] == 10000 and pro["max_users"] == 60
    basic_e = billing.entitlements_for("orion_trial")
    assert basic_e["automation"] is False and basic_e["nova_queries"] == 500 and basic_e["max_users"] == 25


def test_plans_endpoint_is_public(client):
    body = client.get("/api/v1/app/billing/plans").json()
    assert [p["id"] for p in body["plans"]] == ["orion_basic", "orion_pro"]
    assert body["trial_days"] == 14 and body["add_ons"]


def test_free_trial_unlocks_crm_once(client, make_user):
    u = make_user()
    assert client.post("/api/v1/app/orion/sso", headers=u["headers"]).status_code == 402
    r = client.post("/api/v1/app/billing/trial", headers=u["headers"])
    assert r.status_code == 200 and r.json()["crm"] and r.json()["plan"] == "orion_trial"
    assert client.post("/api/v1/app/billing/trial", headers=u["headers"]).status_code == 409
    assert client.get("/api/v1/app/orion/status", headers=u["headers"]).json()["premium"]


def test_checkout_without_provider_is_unavailable(client, user, monkeypatch):
    monkeypatch.delenv("RAZORPAY_KEY_ID", raising=False)
    monkeypatch.setenv("BILLING_DEMO_MODE", "false")
    r = client.post("/api/v1/app/billing/checkout", headers=user["headers"], json={"plan": "orion_basic"})
    assert r.status_code == 503


def test_demo_checkout_activates_plan_and_tells_orion(client, make_user, monkeypatch):
    monkeypatch.delenv("RAZORPAY_KEY_ID", raising=False)
    monkeypatch.setenv("BILLING_DEMO_MODE", "true")
    u = make_user()
    r = client.post("/api/v1/app/billing/checkout", headers=u["headers"],
                    json={"plan": "orion_pro", "cycle": "annual", "currency": "INR"})
    assert r.status_code == 200 and r.json()["provider"] == "demo"
    assert r.json()["price"]["list"] == 192000
    ok = client.post("/api/v1/app/billing/demo-confirm", headers=u["headers"],
                     json={"checkout_token": r.json()["checkout_token"]})
    assert ok.status_code == 200 and ok.json()["plan"] == "orion_pro" and ok.json()["crm"]
    with Session(engine) as s:
        events = [e.envelope for e in s.exec(select(IntegrationOutbox).where(
            IntegrationOutbox.event_type == "subscription.changed", IntegrationOutbox.tenant_key == u["uid"]))]
    assert events and events[-1]["payload"]["mrr_inr"] == 20000


def test_demo_checkout_never_in_production(monkeypatch):
    import app.core.config as config

    monkeypatch.setenv("BILLING_DEMO_MODE", "true")
    monkeypatch.setattr(config, "IS_PRODUCTION", True)
    assert billing.demo_enabled() is False


def _signed(secret, body):
    return hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()


def test_webhook_activates_renews_and_is_idempotent(client, make_user, monkeypatch):
    monkeypatch.setenv("RAZORPAY_WEBHOOK_SECRET", "whsec")
    u = make_user()
    end = int(time.time()) + 31 * 86400
    event = {"event": "subscription.charged", "payload": {"subscription": {"entity": {
        "id": "sub_123", "current_end": end, "paid_count": 1,
        "notes": {"uid": u["uid"], "plan": "orion_basic", "cycle": "monthly", "currency": "INR"}}}}}
    body = json.dumps(event).encode()
    headers = {"Content-Type": "application/json", "X-Razorpay-Event-Id": "evt_1"}

    assert client.post("/api/v1/app/billing/webhook", content=body, headers=headers).status_code == 401
    good = {**headers, "X-Razorpay-Signature": _signed("whsec", body)}
    assert client.post("/api/v1/app/billing/webhook", content=body, headers=good).json()["status"] == "processed"
    assert client.post("/api/v1/app/billing/webhook", content=body, headers=good).json()["status"] == "duplicate"
    row = _user(u["email"])
    assert row.plan == "orion_basic" and row.billing_subscription_id == "sub_123"

    cancel = {"event": "subscription.cancelled", "payload": {"subscription": {"entity": {
        "id": "sub_123", "current_end": end, "notes": event["payload"]["subscription"]["entity"]["notes"]}}}}
    body2 = json.dumps(cancel).encode()
    client.post("/api/v1/app/billing/webhook", content=body2,
                headers={"Content-Type": "application/json", "X-Razorpay-Event-Id": "evt_2",
                         "X-Razorpay-Signature": _signed("whsec", body2)})
    row = _user(u["email"])
    assert row.billing_subscription_id is None and row.plan == "orion_basic"  # access until period end


def test_checkout_signature_verification(client, make_user, monkeypatch):
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", "keysecret")
    u = make_user()
    monkeypatch.setattr(billing_api, "_fetch_subscription_notes",
                        lambda sid: {"uid": u["uid"], "plan": "orion_pro", "cycle": "monthly", "currency": "USD"})
    sig = hmac.new(b"keysecret", b"pay_1|sub_9", hashlib.sha256).hexdigest()
    bad = client.post("/api/v1/app/billing/verify", headers=u["headers"], json={
        "razorpay_payment_id": "pay_1", "razorpay_subscription_id": "sub_9", "razorpay_signature": "0" * 64})
    assert bad.status_code == 400
    ok = client.post("/api/v1/app/billing/verify", headers=u["headers"], json={
        "razorpay_payment_id": "pay_1", "razorpay_subscription_id": "sub_9", "razorpay_signature": sig})
    assert ok.status_code == 200 and ok.json()["plan"] == "orion_pro"


def test_payment_for_another_account_is_refused(client, make_user, monkeypatch):
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", "keysecret")
    u = make_user()
    monkeypatch.setattr(billing_api, "_fetch_subscription_notes",
                        lambda sid: {"uid": str(uuid.uuid4()), "plan": "orion_pro", "cycle": "monthly"})
    sig = hmac.new(b"keysecret", b"pay_2|sub_x", hashlib.sha256).hexdigest()
    r = client.post("/api/v1/app/billing/verify", headers=u["headers"], json={
        "razorpay_payment_id": "pay_2", "razorpay_subscription_id": "sub_x", "razorpay_signature": sig})
    assert r.status_code == 400
