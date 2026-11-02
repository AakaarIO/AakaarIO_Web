"""Universal add-ons and extra credits: server-side validation and pricing,
verified payment before any grant, idempotent fulfilment, post-purchase
changes, usage meters and the audit trail. Razorpay is replaced by a fake
that signs exactly as Razorpay does."""
from __future__ import annotations

import hashlib
import hmac
import json
from datetime import timedelta
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from slowapi.errors import RateLimitExceeded
from sqlmodel import SQLModel, create_engine

from app.billing import checkout, payments, pricing, service
from app.billing import models as m
from app.billing import pricebook as pb
from app.billing.api import install
from app.core.config import limiter, rate_limit_handler
from app.core.jwt_utilities import generate_token

P = "/api/v1/app/pricing"
SECRET, HOOK = "test_secret", "hook_secret"
PAY1 = "pay_T0000000000001"


class FakeRazorpay:
    def __init__(self):
        self.orders, self.payments, self.n = {}, {}, 0
        self.down, self.fetches = False, 0

    def create_order(self, amount, receipt, notes):
        self.n += 1
        oid = f"order_T{self.n:013d}"
        self.orders[oid] = {"id": oid, "amount": amount, "currency": "INR"}
        return self.orders[oid]

    def pay(self, oid, amount=None, status="captured"):
        pid = f"pay_T{len(self.payments) + 1:013d}"
        self.payments[pid] = {"id": pid, "order_id": oid, "amount": amount or self.orders[oid]["amount"], "currency": "INR", "status": status}
        sig = hmac.new(SECRET.encode(), f"{oid}|{pid}".encode(), hashlib.sha256).hexdigest()
        return pid, sig

    def fetch_payment(self, pid):
        self.fetches += 1
        if self.down:
            raise payments.ProviderError("Razorpay unreachable: ConnectTimeout")
        return self.payments[pid]

    def fetch_order_payments(self, oid):
        if self.down:
            raise payments.ProviderError("Razorpay unreachable: ConnectTimeout")
        return [p for p in self.payments.values() if p["order_id"] == oid]

    def capture(self, pid, amount):
        self.payments[pid]["status"] = "captured"
        return self.payments[pid]


@pytest.fixture
def c(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'a.db'}", connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine)
    monkeypatch.setattr(service, "engine", engine)
    monkeypatch.setenv("TOPUP_CHECKOUT_ENABLED", "true")  # top-up sales are off by default (ACE); these tests buy them
    monkeypatch.delenv("SALES_EMAIL", raising=False)
    monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_test_key")
    monkeypatch.setenv("RAZORPAY_KEY_SECRET", SECRET)
    monkeypatch.setenv("RAZORPAY_WEBHOOK_SECRET", HOOK)
    rz = FakeRazorpay()
    for fn in ("create_order", "fetch_payment", "fetch_order_payments", "capture"):
        monkeypatch.setattr(payments, fn, getattr(rz, fn))
    apps = {"app_a": "Shop", "app_b": "Blog", "app_c": "Docs"}
    monkeypatch.setattr(checkout, "_apps", lambda uid: apps)
    limiter.reset()
    app = FastAPI()
    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, rate_limit_handler)
    install(app)
    client = TestClient(app)
    client.uid = str(uuid4())
    client.hdrs = {"Authorization": "Bearer " + generate_token({"uid": client.uid, "email": "ann@example.com"})}
    client.rz = rz
    yield client
    engine.dispose()


def on_plan(uid, plan):
    service.account(uid)
    with service.session() as s:
        acc = s.get(m.BillingAccount, uid)
        acc.plan_id = plan
        s.add(acc)
        s.commit()


def buy(c, items, **pay):
    o = c.post(f"{P}/checkout/orders", json={"items": items}, headers=c.hdrs)
    assert o.status_code == 201, o.json()
    o = o.json()
    pid, sig = c.rz.pay(o["provider_order_id"], **pay)
    return o, c.post(f"{P}/checkout/verify", headers=c.hdrs,
                     json={"order_id": o["id"], "razorpay_order_id": o["provider_order_id"], "razorpay_payment_id": pid, "razorpay_signature": sig})


def err(r):
    return r.json()["error"]["code"]


class TestCatalog:
    def test_book_carries_every_documented_addon(self):
        book = pricing.book()
        ids = {a["id"]: a for a in book["addons"]}
        expected = {"maint_l1": 500, "maint_l2": 1500, "nova_pro": 1000, "nova_max": 2500, "wf_10": 1000, "wf_25": 2000, "wf_50": 3000,
                    "intel_pro": 599, "intel_max": 999, "storage_basic": 599, "storage_pro": 999, "storage_max": 1799, "automation": 1499,
                    "conn_std": 499, "conn_prem": 999, "data_belt": 25000, "data_belt_growth": 68000, "data_belt_scale": 236000}
        assert {k: ids[k]["price_inr"] for k in expected} == expected
        assert [c["label"] for c in book["addon_categories"]] == ["Maintenance", "AI Intelligence", "Workforce", "Intelligence & Analytics",
                                                                   "Storage Optimisation", "Automation", "Integrations", "Data Belt"]
        assert all(a["billing"] == "quote" for a in book["addons"] if a["category"] == "data_belt")
        rates = {r["plan"]: r["rate_inr"] for r in book["credit_topup"]["rates"]}
        assert rates["starter"] == 3.5 and rates["pro"] == 3.25 and rates["max"] == 3.0
        assert pricing.validate() == []

    def test_nothing_promises_unlimited_without_fair_use(self):
        for a in pb.ADDONS:
            q = (a.get("quota") or "").lower()
            assert "unlimited" not in q or "fair use" in q


class TestValidation:
    def test_preview_prices_server_side_with_gst(self, c):
        on_plan(c.uid, "pro")
        r = c.post(f"{P}/checkout/preview", headers=c.hdrs, json={"items": [
            {"addon_id": "maint_l2", "app_ids": ["app_a", "app_b"], "quantity": 99},  # quantity follows the apps, not the client
            {"addon_id": "conn_std", "quantity": 3}, {"addon_id": "storage_basic"}]}).json()
        assert [x["amount_inr"] for x in r["lines"]] == [3000, 1497, 599]
        assert r["subtotal_inr"] == 5096 and r["gst_inr"] == 917.28 and r["total_inr"] == 6013.28 and r["recurring_inr"] == 5096

    @pytest.mark.parametrize("plan,items,code", [
        ("start", [{"addon_id": "maint_l1", "app_ids": ["app_a"]}], "NOT_ELIGIBLE"),
        ("pro", [{"addon_id": "maint_l1", "app_ids": ["app_a"]}], "ALREADY_INCLUDED"),
        ("pro", [{"addon_id": "maint_l2"}], "APPS_REQUIRED"),
        ("pro", [{"addon_id": "maint_l2", "app_ids": ["someone_elses"]}], "UNKNOWN_APP"),
        ("starter", [{"addon_id": "maint_l1", "app_ids": ["app_a"]}, {"addon_id": "maint_l2", "app_ids": ["app_a"]}], "ONE_TIER_PER_APP"),
        ("pro", [{"addon_id": "storage_basic"}, {"addon_id": "storage_max"}], "TIER_CONFLICT"),
        ("pro", [{"addon_id": "conn_std", "quantity": 21}], "BAD_QUANTITY"),
        ("pro", [{"addon_id": "storage_pro", "quantity": 2}], "BAD_QUANTITY"),
        ("max", [{"addon_id": "data_belt_growth"}], "QUOTE_ONLY"),
        ("pro", [{"addon_id": "teleport"}], "UNKNOWN_ADDON"),
        ("pro", [{"addon_id": "conn_std"}, {"addon_id": "conn_std"}], "DUPLICATE_LINE"),
    ])
    def test_rules_are_enforced_on_the_server(self, c, plan, items, code):
        on_plan(c.uid, plan)
        assert err(c.post(f"{P}/checkout/preview", headers=c.hdrs, json={"items": items})) == code

    def test_orion_addons_are_open_on_max_which_includes_orion_crm(self, c):
        on_plan(c.uid, "max")
        assert c.post(f"{P}/checkout/preview", headers=c.hdrs, json={"items": [{"addon_id": "nova_pro"}]}).status_code == 200
        on_plan(c.uid, "enterprise")  # Enterprise includes ORION and Nova Pro-level
        assert err(c.post(f"{P}/checkout/preview", headers=c.hdrs, json={"items": [{"addon_id": "nova_pro"}]})) == "ALREADY_INCLUDED"

    def test_workforce_packs_stack_up_to_the_seat_cap(self, c):
        on_plan(c.uid, "max")
        checkout.grant_contract(c.uid, "orion_crm")
        ok = c.post(f"{P}/checkout/preview", headers=c.hdrs, json={"items": [{"addon_id": "wf_25"}, {"addon_id": "wf_10", "quantity": 2}]})
        assert ok.status_code == 200 and ok.json()["subtotal_inr"] == 4000  # 10 included + 45 = 55 seats
        too_many = c.post(f"{P}/checkout/preview", headers=c.hdrs, json={"items": [{"addon_id": "wf_50"}, {"addon_id": "wf_10"}]})
        assert err(too_many) == "SEAT_CAP"

    def test_signed_out_is_refused(self, c):
        assert c.post(f"{P}/checkout/preview", json={"items": [{"addon_id": "conn_std"}]}).status_code == 401


class TestPayment:
    def test_nothing_activates_before_a_verified_payment(self, c):
        on_plan(c.uid, "pro")
        o = c.post(f"{P}/checkout/orders", headers=c.hdrs, json={"items": [{"addon_id": "conn_prem", "quantity": 2}]}).json()
        assert o["status"] == "created" and o["amount_paise"] == 235764 and o["key_id"] == "rzp_test_key"
        assert c.get(f"{P}/me/addons", headers=c.hdrs).json()["items"] == []
        pid, _ = c.rz.pay(o["provider_order_id"])
        forged = c.post(f"{P}/checkout/verify", headers=c.hdrs, json={"order_id": o["id"], "razorpay_order_id": o["provider_order_id"],
                                                                     "razorpay_payment_id": pid, "razorpay_signature": "0" * 64})
        assert err(forged) == "BAD_SIGNATURE"
        assert c.get(f"{P}/me/addons", headers=c.hdrs).json()["items"] == []

    def test_wrong_amount_and_uncaptured_payments_grant_nothing(self, c):
        on_plan(c.uid, "pro")
        _, r = buy(c, [{"addon_id": "conn_std"}], amount=100)
        assert err(r) == "PAYMENT_MISMATCH"
        on_plan(c.uid, "pro")
        _, r = buy(c, [{"addon_id": "storage_pro"}], status="failed")
        assert err(r) == "PAYMENT_NOT_CAPTURED"
        assert c.get(f"{P}/me/addons", headers=c.hdrs).json()["items"] == []

    def test_verified_payment_activates_once(self, c):
        on_plan(c.uid, "pro")
        o, r = buy(c, [{"addon_id": "maint_l2", "app_ids": ["app_a"]}, {"addon_id": "conn_std", "quantity": 2}])
        assert r.status_code == 200 and r.json()["status"] == "paid"
        again = c.post(f"{P}/checkout/verify", headers=c.hdrs, json={"order_id": o["id"], "razorpay_order_id": o["provider_order_id"],
                                                                    "razorpay_payment_id": PAY1, "razorpay_signature": "0" * 64})
        assert again.json()["status"] == "paid"
        mine = c.get(f"{P}/me/addons", headers=c.hdrs).json()
        assert len(mine["items"]) == 2 and mine["recurring_inr"] == 1500 + 998
        assert mine["items"][1]["apps"] == [{"id": "app_a", "name": "Shop"}]
        # webhook replay of the same capture changes nothing
        body = json.dumps({"event": "payment.captured", "payload": {"payment": {"entity": c.rz.payments[PAY1]}}}).encode()
        sig = hmac.new(HOOK.encode(), body, hashlib.sha256).hexdigest()
        assert c.post(f"{P}/webhooks/razorpay", content=body, headers={"x-razorpay-signature": sig}).status_code == 200
        assert len(c.get(f"{P}/me/addons", headers=c.hdrs).json()["items"]) == 2
        kinds = [e["kind"] for e in c.get(f"{P}/me/billing-events", headers=c.hdrs).json()["items"]]
        assert kinds.count("activate") == 2

    def test_no_duplicate_purchase(self, c):
        on_plan(c.uid, "pro")
        buy(c, [{"addon_id": "storage_basic"}])
        assert err(c.post(f"{P}/checkout/preview", headers=c.hdrs, json={"items": [{"addon_id": "storage_basic"}]})) == "ALREADY_ACTIVE"
        assert err(c.post(f"{P}/checkout/preview", headers=c.hdrs, json={"items": [{"addon_id": "storage_max"}]})) == "TIER_CONFLICT"
        buy(c, [{"addon_id": "maint_l2", "app_ids": ["app_a"]}])
        assert err(c.post(f"{P}/checkout/preview", headers=c.hdrs, json={"items": [{"addon_id": "maint_l2", "app_ids": ["app_a"]}]})) == "APP_ALREADY_COVERED"
        assert c.post(f"{P}/checkout/preview", headers=c.hdrs, json={"items": [{"addon_id": "maint_l2", "app_ids": ["app_b"]}]}).status_code == 200

    def test_pending_orders_are_reused_not_duplicated(self, c):
        on_plan(c.uid, "pro")
        cart = {"items": [{"addon_id": "conn_std", "quantity": 2}]}
        a = c.post(f"{P}/checkout/orders", headers=c.hdrs, json=cart).json()
        b = c.post(f"{P}/checkout/orders", headers=c.hdrs, json=cart).json()
        assert a["id"] == b["id"] and c.rz.n == 1
        overlap = c.post(f"{P}/checkout/orders", headers=c.hdrs, json={"items": [{"addon_id": "conn_std", "quantity": 3}]})
        assert err(overlap) == "ORDER_PENDING"

    def test_reconcile_settles_a_payment_checkout_never_reported(self, c):
        # Checkout took the money but crashed before calling verify, and no webhook came.
        on_plan(c.uid, "pro")
        o = c.post(f"{P}/checkout/orders", headers=c.hdrs, json={"items": [{"addon_id": "storage_max"}]}).json()
        assert c.post(f"{P}/checkout/reconcile", headers=c.hdrs).json()["settled"] == []  # nothing paid yet
        c.rz.pay(o["provider_order_id"], status="authorized")
        settled = c.post(f"{P}/checkout/reconcile", headers=c.hdrs).json()["settled"]
        assert [(x["id"], x["status"]) for x in settled] == [(o["id"], "paid")]
        assert c.get(f"{P}/me/addons", headers=c.hdrs).json()["items"][0]["addon_id"] == "storage_max"
        assert c.post(f"{P}/checkout/reconcile", headers=c.hdrs).json()["settled"] == []  # exactly once

    def test_reconcile_ignores_wrong_amounts_and_survives_provider_outage(self, c):
        on_plan(c.uid, "pro")
        o = c.post(f"{P}/checkout/orders", headers=c.hdrs, json={"items": [{"addon_id": "storage_max"}]}).json()
        c.rz.pay(o["provider_order_id"], amount=100)
        assert c.post(f"{P}/checkout/reconcile", headers=c.hdrs).json()["settled"] == []
        c.rz.down = True
        assert c.post(f"{P}/checkout/reconcile", headers=c.hdrs).status_code == 200

    def test_webhook_needs_a_valid_signature_and_can_fulfil_alone(self, c):
        on_plan(c.uid, "pro")
        o = c.post(f"{P}/checkout/orders", headers=c.hdrs, json={"items": [{"addon_id": "storage_max"}]}).json()
        pid, _ = c.rz.pay(o["provider_order_id"])
        body = json.dumps({"event": "payment.captured", "payload": {"payment": {"entity": c.rz.payments[pid]}}}).encode()
        assert c.post(f"{P}/webhooks/razorpay", content=body, headers={"x-razorpay-signature": "bad"}).status_code == 400
        sig = hmac.new(HOOK.encode(), body, hashlib.sha256).hexdigest()
        assert c.post(f"{P}/webhooks/razorpay", content=body, headers={"x-razorpay-signature": sig}).json()["order"]["status"] == "paid"
        assert c.get(f"{P}/me/addons", headers=c.hdrs).json()["items"][0]["addon_id"] == "storage_max"

    def test_without_keys_checkout_says_so(self, c, monkeypatch):
        monkeypatch.delenv("RAZORPAY_KEY_SECRET")
        on_plan(c.uid, "pro")
        r = c.post(f"{P}/checkout/orders", headers=c.hdrs, json={"items": [{"addon_id": "conn_std"}]})
        assert r.status_code == 503 and err(r) == "PAYMENTS_NOT_CONFIGURED"
        assert c.get(f"{P}/addons/status", headers=c.hdrs).json()["payments"] is False
        req = c.post(f"{P}/inquiries", headers=c.hdrs, json={"kind": "addon_request", "name": "Ann Lee", "email": "ann@example.com", "interests": ["conn_std"]})
        assert req.status_code == 201


class TestCredits:
    def test_credits_are_granted_only_after_payment(self, c):
        on_plan(c.uid, "pro")
        before = service.balance(c.uid)
        pv = c.post(f"{P}/checkout/credits/preview", headers=c.hdrs, json={"credits": 1000}).json()
        assert pv["subtotal_inr"] == 3250 and pv["gst_inr"] == 585 and pv["one_time_inr"] == 3250 and pv["recurring_inr"] == 0
        o = c.post(f"{P}/checkout/credits", headers=c.hdrs, json={"credits": 1000}).json()
        assert service.balance(c.uid) == before
        pid, sig = c.rz.pay(o["provider_order_id"])
        r = c.post(f"{P}/checkout/verify", headers=c.hdrs, json={"order_id": o["id"], "razorpay_order_id": o["provider_order_id"], "razorpay_payment_id": pid, "razorpay_signature": sig})
        assert r.json()["status"] == "paid" and service.balance(c.uid) == before + 1000
        c.post(f"{P}/checkout/verify", headers=c.hdrs, json={"order_id": o["id"], "razorpay_order_id": o["provider_order_id"], "razorpay_payment_id": pid, "razorpay_signature": sig})
        assert service.balance(c.uid) == before + 1000  # never granted twice

    @pytest.mark.parametrize("plan,credits,code", [("start", 500, "TOPUP_UNAVAILABLE"),
                                                   ("enterprise", 500, "TOPUP_UNAVAILABLE"), ("pro", 99, "BAD_QUANTITY"), ("pro", 125, "BAD_QUANTITY")])
    def test_rates_and_bounds(self, c, plan, credits, code):
        on_plan(c.uid, plan)
        assert err(c.post(f"{P}/checkout/credits/preview", headers=c.hdrs, json={"credits": credits})) == code

    def test_starter_builder_and_max_rates(self, c):
        on_plan(c.uid, "starter")
        assert c.post(f"{P}/checkout/credits/preview", headers=c.hdrs, json={"credits": 100}).json()["subtotal_inr"] == 350
        on_plan(c.uid, "builder")
        assert c.post(f"{P}/checkout/credits/preview", headers=c.hdrs, json={"credits": 100}).json()["subtotal_inr"] == 340
        on_plan(c.uid, "max")
        assert c.post(f"{P}/checkout/credits/preview", headers=c.hdrs, json={"credits": 100}).json()["subtotal_inr"] == 300


class TestAfterPurchase:
    def test_cancel_resume_quantity_and_renewal(self, c):
        on_plan(c.uid, "pro")
        buy(c, [{"addon_id": "conn_std", "quantity": 2}])
        sub = c.get(f"{P}/me/addons", headers=c.hdrs).json()["items"][0]
        q = c.post(f"{P}/me/addons/{sub['id']}/quantity", headers=c.hdrs, json={"quantity": 5}).json()
        assert q["quantity"] == 2 and q["pending_quantity"] == 5 and q["next_monthly_inr"] == 2495  # applies at renewal
        assert err(c.post(f"{P}/me/addons/{sub['id']}/quantity", headers=c.hdrs, json={"quantity": 30})) == "BAD_QUANTITY"
        r = c.post(f"{P}/me/addons/{sub['id']}/renew", headers=c.hdrs).json()
        assert r["total_inr"] == 2944.1 and r["lines"][0]["quantity"] == 5
        pid, sig = c.rz.pay(r["provider_order_id"])
        c.post(f"{P}/checkout/verify", headers=c.hdrs, json={"order_id": r["id"], "razorpay_order_id": r["provider_order_id"], "razorpay_payment_id": pid, "razorpay_signature": sig})
        renewed = c.get(f"{P}/me/addons", headers=c.hdrs).json()["items"][0]
        assert renewed["quantity"] == 5 and renewed["pending_quantity"] is None and renewed["period_end"] > sub["period_end"]
        cancelled = c.post(f"{P}/me/addons/{sub['id']}/cancel", headers=c.hdrs).json()
        assert cancelled["cancel_at_period_end"] and cancelled["status"] == "active" and cancelled["next_monthly_inr"] == 0
        assert err(c.post(f"{P}/me/addons/{sub['id']}/renew", headers=c.hdrs)) == "CANCELLED"
        assert not c.post(f"{P}/me/addons/{sub['id']}/resume", headers=c.hdrs).json()["cancel_at_period_end"]

    def test_period_end_expires_and_frees_the_tier(self, c):
        on_plan(c.uid, "pro")
        buy(c, [{"addon_id": "storage_basic"}])
        from sqlmodel import select

        with service.session() as s:
            sub = s.exec(select(m.AddonSubscription)).first()
            sub.period_end = service._now() - timedelta(minutes=1)
            sub.cancel_at_period_end = True
            s.add(sub)
            s.commit()
        assert c.get(f"{P}/me/addons", headers=c.hdrs).json()["items"][0]["status"] == "cancelled"
        assert c.post(f"{P}/checkout/preview", headers=c.hdrs, json={"items": [{"addon_id": "storage_max"}]}).status_code == 200

    def test_other_users_addons_are_out_of_reach(self, c):
        on_plan(c.uid, "pro")
        buy(c, [{"addon_id": "storage_basic"}])
        sub_id = c.get(f"{P}/me/addons", headers=c.hdrs).json()["items"][0]["id"]
        other = {"Authorization": "Bearer " + generate_token({"uid": "someone-else", "email": "b@example.com"})}
        assert c.post(f"{P}/me/addons/{sub_id}/cancel", headers=other).status_code == 404


class TestMeters:
    def test_nova_quota_warns_then_stops(self, c):
        on_plan(c.uid, "max")
        checkout.grant_contract(c.uid, "orion_crm")
        buy(c, [{"addon_id": "nova_pro"}])
        st = checkout.record_meter(c.uid, "nova_queries", 799)
        assert st["allowance"] == 1000 and not st["warn"]
        st = checkout.record_meter(c.uid, "nova_queries", 1)
        assert st["warn"] and st["remaining"] == 200
        with pytest.raises(service.BillingError) as e:
            checkout.record_meter(c.uid, "nova_queries", 201)
        assert e.value.code == "QUOTA_EXCEEDED"
        assert [e["kind"] for e in checkout.my_events(c.uid)].count("usage_warning") == 1
        assert c.get(f"{P}/me/usage", headers=c.hdrs).json()["items"][0]["used"] == 800

    def test_nova_max_prices_overage_and_automation_scales_with_packs(self, c):
        on_plan(c.uid, "max")
        checkout.grant_contract(c.uid, "orion_crm")
        buy(c, [{"addon_id": "nova_max"}, {"addon_id": "automation", "quantity": 3}])
        st = checkout.record_meter(c.uid, "nova_queries", 2010)
        assert st["over"] == 10 and st["overage_due_inr"] == 15.0
        assert checkout.record_meter(c.uid, "automation_runs", 100)["allowance"] == 30000
        with pytest.raises(service.BillingError):
            checkout.record_meter(c.uid, "teleports", 1)


class TestOrionWorkspace:
    """A workspace with ORION CRM buys ORION add-ons by its ORION plan (ORION pricing
    sheet) — in addition to, never instead of, what its AakaarIO plan allows."""

    def preview(self, c, *items):
        return c.post(f"{P}/checkout/preview", headers=c.hdrs, json={"items": list(items)})

    def test_orion_basic_can_buy_its_addons(self, c):
        checkout.grant_contract(c.uid, "orion_crm")  # Start + ORION CRM → ORION Basic
        r = self.preview(c, {"addon_id": "nova_pro"}, {"addon_id": "wf_10", "quantity": 2}, {"addon_id": "intel_pro"},
                         {"addon_id": "automation"}, {"addon_id": "conn_std", "quantity": 3}, {"addon_id": "whatsapp"})
        assert r.status_code == 200, r.json()
        assert c.get(f"{P}/addons/status", headers=c.hdrs).json()["orion_plan"] == "orion_basic"

    @pytest.mark.parametrize("addon", ["nova_max", "intel_max", "storage_max"])
    def test_orion_basic_cannot_buy_pro_only_addons(self, c, addon):
        checkout.grant_contract(c.uid, "orion_crm")
        r = self.preview(c, {"addon_id": addon})
        assert err(r) == "NOT_ELIGIBLE" and "ORION Pro" in r.json()["error"]["message"]

    def test_orion_pro_already_has_nova_pro_and_buys_max(self, c):
        on_plan(c.uid, "enterprise")  # Enterprise includes ORION at Pro level
        assert err(self.preview(c, {"addon_id": "nova_pro"})) == "ALREADY_INCLUDED"
        assert self.preview(c, {"addon_id": "nova_max"}).status_code == 200

    def test_without_orion_crm_nothing_changes(self, c):
        assert err(self.preview(c, {"addon_id": "nova_pro"})) == "NOT_ELIGIBLE"  # Start, no ORION
        assert err(self.preview(c, {"addon_id": "whatsapp"})) == "NOT_ELIGIBLE"

    def test_max_with_orion_keeps_what_aakaario_allows(self, c):
        on_plan(c.uid, "max")
        checkout.grant_contract(c.uid, "orion_crm")  # ORION Basic by the sheet, but Max allows Nova AI Max
        assert self.preview(c, {"addon_id": "nova_max"}).status_code == 200

    def test_whatsapp_is_in_the_book(self):
        w = {a["id"]: a for a in pricing.book()["addons"]}["whatsapp"]
        assert w["price_inr"] == 999 and w["requires"] == "ORION CRM" and w["orion"] == ["orion_basic", "orion_pro"]


class TestQuotes:
    def test_data_belt_is_quoted_with_company(self, c):
        body = {"kind": "addon_quote", "name": "Ann Lee", "email": "ann@example.com", "interests": ["data_belt_growth"]}
        assert err(c.post(f"{P}/inquiries", json=body)) == "COMPANY_REQUIRED"
        assert c.post(f"{P}/inquiries", json={**body, "company": "Acme"}).status_code == 201
        assert err(c.post(f"{P}/inquiries", json={**body, "company": "Acme", "interests": ["conn_std"]})) == "WRONG_FLOW"


class TestLatePayment:
    def test_a_late_payment_that_conflicts_is_flagged_not_double_granted(self, c):
        on_plan(c.uid, "pro")
        stale = c.post(f"{P}/checkout/orders", headers=c.hdrs, json={"items": [{"addon_id": "storage_basic"}]}).json()
        from sqlmodel import select
        with service.session() as s:  # abandoned: older than the pending window
            o = s.exec(select(m.BillingOrder).where(m.BillingOrder.id == stale["id"])).one()
            o.created_at = service._now() - timedelta(hours=2)
            s.add(o)
            s.commit()
        buy(c, [{"addon_id": "storage_max"}])
        pid, sig = c.rz.pay(stale["provider_order_id"])
        r = c.post(f"{P}/checkout/verify", headers=c.hdrs, json={"order_id": stale["id"], "razorpay_order_id": stale["provider_order_id"], "razorpay_payment_id": pid, "razorpay_signature": sig})
        assert r.json()["status"] == "conflict" and "refund" in r.json()["note"]
        assert [x["addon_id"] for x in c.get(f"{P}/me/addons", headers=c.hdrs).json()["items"]] == ["storage_max"]
        assert "conflict" in [e["kind"] for e in c.get(f"{P}/me/billing-events", headers=c.hdrs).json()["items"]]


def hook(c, event, entity, event_id="", secret=HOOK):
    body = json.dumps({"event": event, "payload": {"payment": {"entity": entity}}}).encode()
    sig = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    return c.post(f"{P}/webhooks/razorpay", content=body, headers={"x-razorpay-signature": sig, "x-razorpay-event-id": event_id})


class TestPaymentSecurity:
    @pytest.mark.parametrize("key, env, webhook", [
        ("rzp_live_abc", "development", True),   # live money outside production
        ("rzp_test_key", "production", True),    # free "sales" in production
        ("key_abc", "development", True),        # not a Razorpay key id
        ("rzp_live_abc", "production", False),   # production without a webhook secret
    ])
    def test_keys_in_the_wrong_mode_are_refused(self, c, monkeypatch, key, env, webhook):
        monkeypatch.setenv("RAZORPAY_KEY_ID", key)
        monkeypatch.setenv("APP_ENV", env)
        if not webhook:
            monkeypatch.delenv("RAZORPAY_WEBHOOK_SECRET")
        on_plan(c.uid, "pro")
        r = c.post(f"{P}/checkout/orders", headers=c.hdrs, json={"items": [{"addon_id": "conn_std"}]})
        assert r.status_code == 503 and err(r) == "PAYMENTS_NOT_CONFIGURED"
        assert "APP_ENV" not in r.text and c.rz.n == 0
        assert c.get(f"{P}/addons/status", headers=c.hdrs).json()["payments"] is False

    def test_live_keys_work_in_production(self, c, monkeypatch):
        monkeypatch.setenv("RAZORPAY_KEY_ID", "rzp_live_abc")
        monkeypatch.setenv("APP_ENV", "production")
        on_plan(c.uid, "pro")
        assert c.post(f"{P}/checkout/orders", headers=c.hdrs, json={"items": [{"addon_id": "conn_std"}]}).status_code == 201

    def test_webhook_trusts_razorpay_not_the_body(self, c):
        on_plan(c.uid, "pro")
        o = c.post(f"{P}/checkout/orders", headers=c.hdrs, json={"items": [{"addon_id": "storage_max"}]}).json()
        pid, _ = c.rz.pay(o["provider_order_id"], status="failed")
        claimed = {**c.rz.payments[pid], "status": "captured"}
        assert hook(c, "payment.captured", claimed, "evt_1").json()["ignored"] == "payment is failed"
        pid, _ = c.rz.pay(o["provider_order_id"], amount=100)
        claimed = {**c.rz.payments[pid], "amount": o["amount_paise"]}
        assert "amount" in hook(c, "payment.captured", claimed, "evt_2").json()["ignored"]
        assert c.get(f"{P}/me/addons", headers=c.hdrs).json()["items"] == []

    def test_webhook_redelivery_is_a_no_op(self, c):
        on_plan(c.uid, "pro")
        o = c.post(f"{P}/checkout/orders", headers=c.hdrs, json={"items": [{"addon_id": "storage_max"}]}).json()
        pid, _ = c.rz.pay(o["provider_order_id"])
        assert hook(c, "payment.captured", c.rz.payments[pid], "evt_9").json()["order"]["status"] == "paid"
        fetched = c.rz.fetches
        assert hook(c, "payment.captured", c.rz.payments[pid], "evt_9").json() == {"ok": True, "duplicate": True}
        assert c.rz.fetches == fetched
        with service.session() as s:
            from sqlmodel import select
            assert len(s.exec(select(m.ProviderEvent)).all()) == 1

    def test_provider_outage_makes_razorpay_retry(self, c):
        on_plan(c.uid, "pro")
        o = c.post(f"{P}/checkout/orders", headers=c.hdrs, json={"items": [{"addon_id": "storage_max"}]}).json()
        pid, _ = c.rz.pay(o["provider_order_id"])
        c.rz.down = True
        r = hook(c, "payment.captured", c.rz.payments[pid], "evt_r")
        assert r.status_code == 502 and err(r) == "PAYMENT_PROVIDER_ERROR"
        c.rz.down = False  # the retry carries the same event id and must still be processed
        assert hook(c, "payment.captured", c.rz.payments[pid], "evt_r").json()["order"]["status"] == "paid"

    def test_an_authorized_payment_is_captured_from_the_webhook(self, c):
        on_plan(c.uid, "pro")
        o = c.post(f"{P}/checkout/orders", headers=c.hdrs, json={"items": [{"addon_id": "storage_max"}]}).json()
        pid, _ = c.rz.pay(o["provider_order_id"], status="authorized")
        assert hook(c, "payment.authorized", c.rz.payments[pid], "evt_a").json()["order"]["status"] == "paid"
        assert c.rz.payments[pid]["status"] == "captured"

    def test_webhook_rejects_junk(self, c):
        junk = b"not json"
        sig = hmac.new(HOOK.encode(), junk, hashlib.sha256).hexdigest()
        r = c.post(f"{P}/webhooks/razorpay", content=junk, headers={"x-razorpay-signature": sig})
        assert r.status_code == 400 and err(r) == "BAD_PAYLOAD"
        assert hook(c, "payment.captured", {}, "evt_x", secret="someone_elses").status_code == 400
        assert c.post(f"{P}/webhooks/razorpay", content=b"{}" + b" " * 300_000, headers={"x-razorpay-signature": "x"}).status_code == 413

    def test_verify_refuses_malformed_ids(self, c):
        on_plan(c.uid, "pro")
        o = c.post(f"{P}/checkout/orders", headers=c.hdrs, json={"items": [{"addon_id": "conn_std"}]}).json()
        pid, sig = c.rz.pay(o["provider_order_id"])
        base = {"order_id": o["id"], "razorpay_order_id": o["provider_order_id"], "razorpay_payment_id": pid, "razorpay_signature": sig}
        for bad in ({"razorpay_payment_id": "../orders"}, {"razorpay_signature": "x"}, {"razorpay_order_id": "order_1/../x"}):
            assert c.post(f"{P}/checkout/verify", headers=c.hdrs, json={**base, **bad}).status_code == 422
        assert c.rz.fetches == 0


def buy_plan(c, plan_id, **pay):
    o = c.post(f"{P}/checkout/plan", headers=c.hdrs, json={"plan_id": plan_id})
    assert o.status_code == 201, o.json()
    o = o.json()
    pid, sig = c.rz.pay(o["provider_order_id"], **pay)
    return o, c.post(f"{P}/checkout/verify", headers=c.hdrs,
                     json={"order_id": o["id"], "razorpay_order_id": o["provider_order_id"], "razorpay_payment_id": pid, "razorpay_signature": sig})


def shift_term(uid, days):
    """Move the user's active plan term `days` into the past."""
    from sqlmodel import select
    with service.session() as s:
        for t in s.exec(select(m.PlanTerm).where(m.PlanTerm.user_id == uid, m.PlanTerm.status == "active")).all():
            t.period_start -= timedelta(days=days)
            t.period_end -= timedelta(days=days)
            s.add(t)
        s.commit()


class TestPlanCheckout:
    def test_the_book_offers_online_checkout_only_where_it_exists(self, c, monkeypatch):
        online = lambda cur, iv: {p["id"] for p in c.get(f"{P}/book?currency={cur}&interval={iv}").json()["plans"] if p["buy_online"]}
        assert online("INR", "month") == {"starter", "builder", "pro", "max"}
        assert online("INR", "year") == online("USD", "month") == set()
        monkeypatch.delenv("RAZORPAY_KEY_SECRET")
        assert online("INR", "month") == set()

    def test_buying_pro_switches_the_plan_and_adds_the_months_credits(self, c):
        service.account(c.uid)
        before = service.balance(c.uid)
        prev = c.post(f"{P}/checkout/plan/preview", headers=c.hdrs, json={"plan_id": "pro"}).json()
        assert prev["subtotal_inr"] == 15000 and prev["gst_inr"] == 2700 and prev["total_inr"] == 17700
        o, r = buy_plan(c, "pro")
        assert o["amount_paise"] == 1770000 and r.json()["status"] == "paid"
        st = c.get(f"{P}/addons/status", headers=c.hdrs).json()
        assert st["plan"] == "pro" and st["account_status"] == "active" and st["plan_term"]["plan"] == "pro"
        assert service.balance(c.uid) == before + 6000
        assert "plan" in [e["kind"] for e in c.get(f"{P}/me/billing-events", headers=c.hdrs).json()["items"]]

    def test_a_replayed_webhook_grants_the_plan_once(self, c):
        service.account(c.uid)
        before = service.balance(c.uid)
        o = c.post(f"{P}/checkout/plan", headers=c.hdrs, json={"plan_id": "starter"}).json()
        pid, _ = c.rz.pay(o["provider_order_id"])
        for evt in ("evt_p1", "evt_p2"):  # two deliveries with different ids, e.g. payment.captured + order.paid
            assert hook(c, "payment.captured", c.rz.payments[pid], evt).status_code == 200
        assert service.balance(c.uid) == before + 1500
        with service.session() as s:
            from sqlmodel import select
            assert len(s.exec(select(m.PlanTerm).where(m.PlanTerm.user_id == c.uid)).all()) == 1

    @pytest.mark.parametrize("body, code", [
        ({"plan_id": "enterprise"}, "NOT_SOLD_ONLINE"), ({"plan_id": "start"}, "NOT_SOLD_ONLINE"),
        ({"plan_id": "pro", "interval": "year"}, "NOT_SOLD_ONLINE"), ({"plan_id": "gold"}, "UNKNOWN_PLAN"),
    ])
    def test_only_self_serve_plans_and_max_monthly_are_sold_here(self, c, body, code):
        assert err(c.post(f"{P}/checkout/plan", headers=c.hdrs, json=body)) == code
        assert c.rz.n == 0

    def test_no_self_serve_downgrade_or_contract_change(self, c):
        buy_plan(c, "pro")
        assert err(c.post(f"{P}/checkout/plan", headers=c.hdrs, json={"plan_id": "starter"})) == "PLAN_DOWNGRADE"
        on_plan(c.uid, "enterprise")
        assert err(c.post(f"{P}/checkout/plan", headers=c.hdrs, json={"plan_id": "pro"})) == "CONTRACT_PLAN"

    def test_renewal_opens_a_week_before_and_extends_from_the_end(self, c):
        buy_plan(c, "starter")
        assert err(c.post(f"{P}/checkout/plan", headers=c.hdrs, json={"plan_id": "starter"})) == "RENEW_EARLY"
        shift_term(c.uid, 25)
        end = c.get(f"{P}/addons/status", headers=c.hdrs).json()["plan_term"]["until"]
        _, r = buy_plan(c, "starter")
        assert r.json()["status"] == "paid"
        term = c.get(f"{P}/addons/status", headers=c.hdrs).json()["plan_term"]
        assert term["from"] == end and term["until"] > end

    def test_upgrading_replaces_the_current_term(self, c):
        buy_plan(c, "starter")
        _, r = buy_plan(c, "pro")
        assert r.json()["status"] == "paid"
        from sqlmodel import select
        with service.session() as s:
            terms = {t.plan_id: t.status for t in s.exec(select(m.PlanTerm).where(m.PlanTerm.user_id == c.uid)).all()}
        assert terms == {"starter": "superseded", "pro": "active"}

    def test_an_unrenewed_plan_goes_to_grace_then_back_to_start(self, c):
        buy_plan(c, "pro")
        shift_term(c.uid, 31)
        st = c.get(f"{P}/addons/status", headers=c.hdrs).json()
        assert st["plan"] == "pro" and st["account_status"] == "grace"
        shift_term(c.uid, 3)
        st = c.get(f"{P}/addons/status", headers=c.hdrs).json()
        assert st["plan"] == "start" and st["account_status"] == "active" and st["plan_term"] is None
        assert "plan_lapse" in [e["kind"] for e in c.get(f"{P}/me/billing-events", headers=c.hdrs).json()["items"]]

    def test_buying_max_opens_orion_crm(self, c):
        buy_plan(c, "pro")
        assert c.get(f"{P}/addons/status", headers=c.hdrs).json()["orion_crm"] is False
        _, r = buy_plan(c, "max")
        assert r.json()["status"] == "paid"
        st = c.get(f"{P}/addons/status", headers=c.hdrs).json()
        assert st["plan"] == "max" and st["orion_crm"] is True
        assert err(c.post(f"{P}/checkout/plan", headers=c.hdrs, json={"plan_id": "pro"})) == "PLAN_DOWNGRADE"

    def test_a_plan_changed_after_checkout_is_flagged_not_downgraded(self, c):
        o = c.post(f"{P}/checkout/plan", headers=c.hdrs, json={"plan_id": "starter"}).json()
        on_plan(c.uid, "pro")  # e.g. our team moved them up while the payment window was open
        pid, sig = c.rz.pay(o["provider_order_id"])
        r = c.post(f"{P}/checkout/verify", headers=c.hdrs, json={"order_id": o["id"], "razorpay_order_id": o["provider_order_id"],
                                                                "razorpay_payment_id": pid, "razorpay_signature": sig})
        assert r.json()["status"] == "conflict"
        assert c.get(f"{P}/addons/status", headers=c.hdrs).json()["plan"] == "pro"
