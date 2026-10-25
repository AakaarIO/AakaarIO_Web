"""Stripe checkout (PAYMENT_PROVIDER=stripe): hosted Checkout Sessions priced by
the server, grants only from a session re-fetched from Stripe, webhook
signatures verified by the real SDK over the raw body, event de-duplication,
and the test/live key guard. Stripe's API is replaced by a fake; webhook
signing is done exactly as Stripe does it (t=…,v1=HMAC-SHA256)."""
from __future__ import annotations

import hashlib
import hmac
import json
import time
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from slowapi.errors import RateLimitExceeded
from sqlmodel import SQLModel, create_engine, select

from app.billing import checkout, service, stripe_provider
from app.billing import models as m
from app.billing.api import install
from app.core.config import limiter, rate_limit_handler
from app.core.jwt_utilities import generate_token

P = "/api/v1/app/pricing"
WHSEC = "whsec_test_secret"


class FakeStripe:
    def __init__(self):
        self.sessions, self.n, self.idem = {}, 0, []

    def create_session(self, *, order_id, user_id, kind, amount_minor, currency, description, idempotency_key):
        self.idem.append(idempotency_key)
        self.n += 1
        sid = f"cs_test_{self.n:04d}abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRS"  # real ids are ~66 chars
        self.sessions[sid] = {"id": sid, "object": "checkout.session", "mode": "payment", "status": "open", "payment_status": "unpaid",
                              "amount_total": amount_minor, "currency": currency.lower(), "livemode": False,
                              "metadata": {"order_id": str(order_id), "user_id": user_id, "kind": kind},
                              "url": f"https://checkout.stripe.com/c/pay/{sid}", "payment_intent": None}
        return dict(self.sessions[sid])

    def fetch_session(self, sid):
        return dict(self.sessions[sid])

    def expire_session(self, sid):
        if sid in self.sessions:
            self.sessions[sid]["status"] = "expired"

    def pay(self, sid, **overrides):
        self.sessions[sid].update({"status": "complete", "payment_status": "paid", "payment_intent": f"pi_{sid[-6:]}", **overrides})


def signed(event: dict, secret: str = WHSEC, at: int | None = None) -> tuple[bytes, str]:
    body = json.dumps(event).encode()
    t = at or int(time.time())
    v1 = hmac.new(secret.encode(), f"{t}.".encode() + body, hashlib.sha256).hexdigest()
    return body, f"t={t},v1={v1}"


def event(kind: str, session: dict, eid: str | None = None, livemode: bool = False) -> dict:
    return {"id": eid or f"evt_{uuid4().hex[:16]}", "object": "event", "type": kind, "livemode": livemode, "api_version": "2026-09-30.endive",
            "created": int(time.time()), "data": {"object": session}}


@pytest.fixture
def c(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 's.db'}", connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine)
    monkeypatch.setattr(service, "engine", engine)
    monkeypatch.delenv("SALES_EMAIL", raising=False)
    monkeypatch.setenv("PAYMENT_PROVIDER", "stripe")
    monkeypatch.setenv("STRIPE_SECRET_KEY", "rk_test_fake")
    monkeypatch.setenv("STRIPE_WEBHOOK_SECRET", WHSEC)
    monkeypatch.delenv("APP_ENV", raising=False)
    fake = FakeStripe()
    for fn in ("create_session", "fetch_session", "expire_session"):
        monkeypatch.setattr(stripe_provider, fn, getattr(fake, fn))
    monkeypatch.setattr(checkout, "_apps", lambda uid: {"app_a": "Shop"})
    limiter.reset()
    app = FastAPI()
    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, rate_limit_handler)
    install(app)
    client = TestClient(app)
    client.uid = str(uuid4())
    client.hdrs = {"Authorization": "Bearer " + generate_token({"uid": client.uid, "email": "ann@example.com"})}
    client.st = fake
    service.account(client.uid)
    with service.session() as s:
        acc = s.get(m.BillingAccount, client.uid)
        acc.plan_id = "pro"
        s.add(acc)
        s.commit()
    yield client
    engine.dispose()


def order(c, items=None):
    r = c.post(f"{P}/checkout/orders", headers=c.hdrs, json={"items": items or [{"addon_id": "conn_prem", "quantity": 2}]})
    assert r.status_code == 201, r.json()
    return r.json()


def hook(c, ev, secret=WHSEC):
    body, sig = signed(ev, secret)
    return c.post(f"{P}/webhooks/stripe", content=body, headers={"stripe-signature": sig})


def confirm(c, sid, hdrs=None):
    return c.post(f"{P}/checkout/stripe/confirm", headers=hdrs or c.hdrs, json={"session_id": sid})


def addons(c):
    return c.get(f"{P}/me/addons", headers=c.hdrs).json()["items"]


def err(r):
    return r.json()["error"]["code"]


class TestOrders:
    def test_browser_gets_only_a_hosted_url_for_a_server_priced_amount(self, c):
        o = order(c)
        assert o["provider"] == "stripe" and o["checkout_url"].startswith("https://checkout.stripe.com/")
        assert "key_id" not in o and o["amount_paise"] == 235764  # 2 × ₹999 + 18% GST, priced here
        cs = c.st.sessions[o["provider_order_id"]]
        assert cs["amount_total"] == 235764 and cs["currency"] == "inr" and cs["metadata"]["order_id"] == str(o["id"])
        st = c.get(f"{P}/addons/status", headers=c.hdrs).json()
        assert st["payments"] is True and st["provider"] == "stripe"

    def test_long_session_ids_are_stored(self, c):
        o = order(c)
        assert len(o["provider_order_id"]) > 64
        # SQLite doesn't enforce lengths; the column (and billing.models.migrate on Postgres) must allow them
        assert m.BillingOrder.__table__.c.provider_order_id.type.length == 255

    def test_same_cart_reuses_the_open_session(self, c):
        a, b = order(c), order(c)
        assert a["id"] == b["id"] and a["checkout_url"] == b["checkout_url"] and c.st.n == 1

    def test_an_expired_session_gets_a_fresh_order(self, c):
        a = order(c)
        c.st.expire_session(a["provider_order_id"])
        b = order(c)
        assert b["id"] != a["id"] and c.st.n == 2
        assert len(set(c.st.idem)) == 2  # every order row has its own idempotency key

    def test_same_cart_already_paid_is_never_charged_twice(self, c):
        a = order(c)
        c.st.pay(a["provider_order_id"])
        r = c.post(f"{P}/checkout/orders", headers=c.hdrs, json={"items": [{"addon_id": "conn_prem", "quantity": 2}]})
        assert err(r) == "ALREADY_PAID" and len(addons(c)) == 1


class TestFulfilment:
    def test_nothing_is_granted_before_stripe_says_paid(self, c):
        o = order(c)
        assert confirm(c, o["provider_order_id"]).json()["status"] == "created"
        assert hook(c, event("checkout.session.completed", c.st.sessions[o["provider_order_id"]])).status_code == 200
        assert addons(c) == []

    def test_webhook_grants_once_even_when_replayed(self, c):
        o = order(c)
        sid = o["provider_order_id"]
        c.st.pay(sid)
        ev = event("checkout.session.completed", c.st.sessions[sid])
        assert hook(c, ev).json()["order"]["status"] == "paid"
        assert hook(c, ev).json().get("duplicate") is True  # same event id
        assert hook(c, event("checkout.session.completed", c.st.sessions[sid])).json()["order"]["status"] == "paid"  # new id, same session
        assert confirm(c, sid).json()["status"] == "paid"
        assert len(addons(c)) == 1
        kinds = [e["kind"] for e in c.get(f"{P}/me/billing-events", headers=c.hdrs).json()["items"]]
        assert kinds.count("activate") == 1

    def test_return_page_alone_can_fulfil(self, c):
        o = order(c, [{"addon_id": "storage_max"}])
        c.st.pay(o["provider_order_id"])
        assert confirm(c, o["provider_order_id"]).json()["status"] == "paid"
        assert addons(c)[0]["addon_id"] == "storage_max"

    def test_webhook_body_is_not_trusted_the_session_is_refetched(self, c):
        o = order(c)
        sid = o["provider_order_id"]
        forged = {**c.st.sessions[sid], "payment_status": "paid", "status": "complete"}  # Stripe still says unpaid
        assert hook(c, event("checkout.session.completed", forged)).status_code == 200
        assert addons(c) == []

    @pytest.mark.parametrize("override, why", [
        ({"amount_total": 100}, "amount"),
        ({"currency": "usd"}, "amount"),
        ({"metadata": {"order_id": "999"}}, "details"),
        ({"livemode": True}, "mode"),
    ])
    def test_mismatched_sessions_grant_nothing(self, c, override, why):
        o = order(c)
        c.st.pay(o["provider_order_id"], **override)
        r = confirm(c, o["provider_order_id"])
        assert err(r) == "PAYMENT_MISMATCH" and why in r.json()["error"]["message"]
        assert addons(c) == []

    def test_async_payment_failure_and_expiry_close_the_order(self, c):
        a = order(c)
        hook(c, event("checkout.session.async_payment_failed", c.st.sessions[a["provider_order_id"]]))
        b = order(c, [{"addon_id": "storage_basic"}])
        hook(c, event("checkout.session.expired", c.st.sessions[b["provider_order_id"]]))
        status = {x["id"]: x["status"] for x in c.get(f"{P}/me/orders", headers=c.hdrs).json()["items"]}
        assert status[a["id"]] == "failed" and status[b["id"]] == "expired"

    def test_delayed_methods_wait_for_async_success(self, c):
        o = order(c)
        sid = o["provider_order_id"]
        c.st.sessions[sid].update(status="complete", payment_status="unpaid")  # e.g. bank transfer still processing
        hook(c, event("checkout.session.completed", c.st.sessions[sid]))
        assert addons(c) == []
        c.st.pay(sid)
        hook(c, event("checkout.session.async_payment_succeeded", c.st.sessions[sid]))
        assert len(addons(c)) == 1


class TestWebhookSecurity:
    def test_bad_missing_or_wrong_secret_signatures_are_refused(self, c):
        o = order(c)
        c.st.pay(o["provider_order_id"])
        ev = event("checkout.session.completed", c.st.sessions[o["provider_order_id"]])
        body, _ = signed(ev)
        assert c.post(f"{P}/webhooks/stripe", content=body).status_code == 400
        assert c.post(f"{P}/webhooks/stripe", content=body, headers={"stripe-signature": "t=1,v1=00"}).status_code == 400
        assert hook(c, ev, secret="whsec_someone_else").status_code == 400
        assert addons(c) == []

    def test_tampered_body_is_refused(self, c):
        o = order(c)
        ev = event("checkout.session.completed", c.st.sessions[o["provider_order_id"]])
        body, sig = signed(ev)
        tampered = body.replace(b'"unpaid"', b'"paid"')
        assert c.post(f"{P}/webhooks/stripe", content=tampered, headers={"stripe-signature": sig}).status_code == 400

    def test_old_signatures_are_refused_replay_window(self, c):
        o = order(c)
        body, sig = signed(event("checkout.session.completed", c.st.sessions[o["provider_order_id"]]), at=int(time.time()) - 600)
        assert c.post(f"{P}/webhooks/stripe", content=body, headers={"stripe-signature": sig}).status_code == 400

    def test_live_events_are_ignored_by_a_test_server(self, c):
        o = order(c)
        c.st.pay(o["provider_order_id"])
        r = hook(c, event("checkout.session.completed", c.st.sessions[o["provider_order_id"]], livemode=True))
        assert r.json()["ignored"] == "mode mismatch" and addons(c) == []

    def test_unknown_sessions_are_acknowledged_and_recorded(self, c):
        r = hook(c, event("checkout.session.completed", {"id": "cs_test_not_ours"}, eid="evt_x1"))
        assert r.status_code == 200 and r.json()["ignored"]
        with service.session() as s:
            assert s.exec(select(m.ProviderEvent).where(m.ProviderEvent.event_id == "evt_x1")).first()


class TestAccess:
    def test_another_users_session_is_out_of_reach(self, c):
        o = order(c)
        c.st.pay(o["provider_order_id"])
        other = {"Authorization": "Bearer " + generate_token({"uid": str(uuid4()), "email": "eve@example.com"})}
        assert err(confirm(c, o["provider_order_id"], other)) == "NOT_FOUND"
        assert addons(c) == []

    def test_confirm_needs_sign_in_and_a_session_shaped_id(self, c):
        assert c.post(f"{P}/checkout/stripe/confirm", json={"session_id": "cs_test_abcdefgh"}).status_code in (401, 403)
        assert c.post(f"{P}/checkout/stripe/confirm", headers=c.hdrs, json={"session_id": "../../etc"}).status_code == 422


class TestKeyGuard:
    @pytest.mark.parametrize("key, env, ok", [
        ("rk_test_x", None, True), ("sk_test_x", "staging", True),
        ("rk_live_x", None, False), ("sk_live_x", "development", False),
        ("rk_live_x", "production", True), ("sk_test_x", "production", False),
        ("pk_test_x", None, False), ("", None, False),
    ])
    def test_live_money_only_in_production(self, c, monkeypatch, key, env, ok):
        monkeypatch.setenv("STRIPE_SECRET_KEY", key)
        if env:
            monkeypatch.setenv("APP_ENV", env)
        r = c.post(f"{P}/checkout/orders", headers=c.hdrs, json={"items": [{"addon_id": "conn_std"}]})
        if ok:
            assert r.status_code == 201
        else:
            assert r.status_code == 503 and err(r) == "PAYMENTS_NOT_CONFIGURED"
            assert c.get(f"{P}/addons/status", headers=c.hdrs).json()["payments"] is False

    def test_switching_provider_retires_pending_razorpay_orders(self, c, monkeypatch):
        with service.session() as s:
            s.add(m.BillingOrder(user_id=c.uid, kind="addons", lines=[{"addon_id": "conn_std", "quantity": 1, "name": "x", "amount_paise": 1}],
                                 cart_key="k", subtotal_paise=1, gst_paise=0, total_paise=1, plan_id="pro", price_book_version="v",
                                 provider="razorpay", provider_order_id="order_old"))
            s.commit()
        assert order(c, [{"addon_id": "conn_std"}])["provider"] == "stripe"
        with service.session() as s:
            old = s.exec(select(m.BillingOrder).where(m.BillingOrder.provider_order_id == "order_old")).one()
        assert old.status == "expired"
