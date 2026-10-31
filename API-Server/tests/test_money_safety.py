"""Money safety under real concurrency (QA phase 2): rapid repeated checkout,
racing credit deductions, duplicate usage reports, and Razorpay webhook replay,
tampering and out-of-order delivery. Requests are fired from threads released
together by a barrier, so races are reproduced, not hoped for."""
from __future__ import annotations

import hashlib
import hmac
import json
import threading
import time

import pytest
from sqlmodel import select

from app.billing import checkout, payments, service
from app.billing import models as m
from tests.test_addons import FakeRazorpay, buy, c, on_plan  # noqa: F401 — `c` is the fixture

P = "/api/v1/app/pricing"
HOOK = "hook_secret"


def race(n, fn):
    """Run fn() from n threads at the same instant; return results/exceptions."""
    gate = threading.Barrier(n)
    out = [None] * n

    def run(i):
        gate.wait()
        try:
            out[i] = fn()
        except Exception as e:  # noqa: BLE001
            out[i] = e

    ts = [threading.Thread(target=run, args=(i,)) for i in range(n)]
    for t in ts:
        t.start()
    for t in ts:
        t.join(30)
    return out


def hook(c, body: dict, secret=HOOK, raw: bytes | None = None):
    raw = raw if raw is not None else json.dumps(body).encode()
    sig = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    return c.post(f"{P}/webhooks/razorpay", content=raw, headers={"X-Razorpay-Signature": sig, "Content-Type": "application/json"})


def captured(order_id, pid, amount):
    return {"event": "payment.captured", "payload": {"payment": {"entity": {
        "id": pid, "order_id": order_id, "amount": amount, "currency": "INR", "status": "captured"}}}}


class TestRapidCheckout:
    def test_ten_rapid_pay_clicks_open_one_order(self, c, monkeypatch):
        on_plan(c.uid, "max")
        slow = c.rz.create_order

        def create_order(*a, **k):  # a slow provider widens the race window
            time.sleep(0.05)
            return slow(*a, **k)

        monkeypatch.setattr(payments, "create_order", create_order)
        res = race(10, lambda: checkout.create_addon_order(c.uid, [{"addon_id": "storage_basic"}]))
        ok = [r for r in res if isinstance(r, dict)]
        assert ok, res
        with service.session() as s:
            orders = s.exec(select(m.BillingOrder).where(m.BillingOrder.user_id == c.uid)).all()
        assert len(orders) == 1, f"{len(orders)} orders for one cart"
        assert len({r["id"] for r in ok}) == 1, "every click gets the same order"
        assert c.rz.n == 1, f"{c.rz.n} provider orders"

    def test_rapid_credit_topups_open_one_order(self, c):
        on_plan(c.uid, "pro")
        res = race(8, lambda: checkout.create_credit_order(c.uid, 500))
        ok = [r for r in res if isinstance(r, dict)]
        with service.session() as s:
            n = len(s.exec(select(m.BillingOrder).where(m.BillingOrder.user_id == c.uid)).all())
        assert n == 1 and len({r["id"] for r in ok}) == 1, (n, res)


class TestFirstTouch:
    def test_new_users_first_requests_at_once_dont_crash(self, c):
        res = race(8, lambda: service.account(c.uid))
        assert all(isinstance(r, m.BillingAccount) for r in res), [type(r).__name__ for r in res]
        with service.session() as s:
            grants = s.exec(select(m.CreditEvent).where(m.CreditEvent.user_id == c.uid, m.CreditEvent.kind == "grant")).all()
        assert len(grants) == 1, f"{len(grants)} welcome grants"


class TestCreditRaces:
    def test_concurrent_usage_never_overdraws(self, c):
        service.account(c.uid)
        start = service.balance(c.uid)  # Start plan's one-time grant
        each = start // 3 + 1  # only two of these can fit
        res = race(10, lambda: service.record_usage(c.uid, None, each))
        won = [r for r in res if isinstance(r, m.CreditEvent)]
        assert service.balance(c.uid) >= 0, f"balance went to {service.balance(c.uid)}"
        assert len(won) == 2, f"{len(won)} deductions of {each} from {start}"
        assert all(isinstance(r, service.BillingError) and r.code == "NO_CREDITS" for r in res if r not in won)

    def test_duplicate_usage_report_deducts_once(self, c):
        service.account(c.uid)
        start = service.balance(c.uid)
        res = race(6, lambda: service.record_usage(c.uid, "task-42", 10))
        assert service.balance(c.uid) == start - 10, "a retried usage report must not charge twice"
        assert len({r.id for r in res if isinstance(r, m.CreditEvent)}) == 1


class TestWebhooks:
    def paid_credit_order(self, c):
        on_plan(c.uid, "pro")
        o = c.post(f"{P}/checkout/credits", headers=c.hdrs, json={"credits": 500}).json()
        pid, _ = c.rz.pay(o["provider_order_id"])  # a payment Razorpay actually holds
        return o, captured(o["provider_order_id"], pid, o["amount_paise"])

    def test_bad_or_missing_signature_is_rejected(self, c):
        o, ev = self.paid_credit_order(c)
        assert hook(c, ev, secret="wrong").status_code == 400
        raw = json.dumps(ev).encode()
        assert c.post(f"{P}/webhooks/razorpay", content=raw, headers={"Content-Type": "application/json"}).status_code == 400
        with service.session() as s:
            assert s.get(m.BillingOrder, o["id"]).status == "created"

    def test_tampered_amount_is_not_granted(self, c):
        o, ev = self.paid_credit_order(c)
        # The amount that counts is the one Razorpay reports for the payment
        # (the webhook body is only a hint) — a short payment grants nothing.
        c.rz.payments[ev["payload"]["payment"]["entity"]["id"]]["amount"] = 100
        before = service.balance(c.uid)
        assert hook(c, ev).status_code == 200
        assert service.balance(c.uid) == before

    def test_replayed_webhook_grants_once(self, c):
        o, ev = self.paid_credit_order(c)
        before = service.balance(c.uid)
        for _ in range(5):
            assert hook(c, ev).status_code == 200
        assert service.balance(c.uid) == before + 500

    def test_concurrent_duplicate_delivery_grants_once(self, c):
        o, ev = self.paid_credit_order(c)
        before = service.balance(c.uid)
        race(8, lambda: hook(c, ev))
        assert service.balance(c.uid) == before + 500

    def test_browser_verify_and_webhook_together_grant_once(self, c):
        on_plan(c.uid, "pro")
        o = c.post(f"{P}/checkout/credits", headers=c.hdrs, json={"credits": 500}).json()
        pid, sig = c.rz.pay(o["provider_order_id"])
        before = service.balance(c.uid)
        body = {"order_id": o["id"], "razorpay_order_id": o["provider_order_id"], "razorpay_payment_id": pid, "razorpay_signature": sig}
        ev = captured(o["provider_order_id"], pid, o["amount_paise"])
        race(6, lambda: c.post(f"{P}/checkout/verify", headers=c.hdrs, json=body) if threading.current_thread().name[-1] in "024" else hook(c, ev))
        assert service.balance(c.uid) == before + 500

    def test_late_failure_event_does_not_undo_a_paid_order(self, c):
        o, ev = self.paid_credit_order(c)
        hook(c, ev)
        late, _ = c.rz.pay(o["provider_order_id"], status="failed")
        failed = {"event": "payment.failed", "payload": {"payment": {"entity": {"id": late, "order_id": o["provider_order_id"], "error_description": "declined"}}}}
        hook(c, failed)
        with service.session() as s:
            assert s.get(m.BillingOrder, o["id"]).status == "paid"

    def test_unknown_event_and_malformed_body_are_safe(self, c):
        assert hook(c, {"event": "refund.created", "payload": {}}).status_code == 200
        r = hook(c, {}, raw=b"{not json")
        assert r.status_code in (400, 422), r.status_code
