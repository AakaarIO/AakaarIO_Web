"""Pricing & billing: the workbook model, every price variant, Builder's
review, entitlements, the credit ledger, plan requests, the margin guardrail."""
from __future__ import annotations

from datetime import timedelta
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from slowapi.errors import RateLimitExceeded
from sqlmodel import SQLModel, create_engine

from app.billing import economics as econ
from app.billing import models as billing_models  # noqa: F401
from app.billing import pricebook as pb
from app.billing import pricing, service
from app.billing.api import install
from app.core.config import limiter, rate_limit_handler
from app.core.jwt_utilities import generate_token

P = "/api/v1/app/pricing"


@pytest.fixture
def c(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'b.db'}", connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine)
    monkeypatch.setattr(service, "engine", engine)  # never the real database
    monkeypatch.delenv("SALES_EMAIL", raising=False)
    limiter.reset()
    app = FastAPI()
    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, rate_limit_handler)
    install(app)
    client = TestClient(app)
    client.uid = str(uuid4())
    client.hdrs = {"Authorization": "Bearer " + generate_token({"uid": client.uid, "email": "ann@example.com"})}
    yield client
    engine.dispose()


class TestWorkbookModel:
    # Sheet 'Unit Economics', recommended columns
    @pytest.mark.parametrize("plan,expected,full,break_even", [
        ("starter", 0.3063, -0.0191, 0.9736),
        ("pro", 0.3322, 0.1538, 1.3017),
        ("max", 0.2686, 0.1150, 1.2245),
    ])
    def test_reproduces_the_workbook(self, plan, expected, full, break_even):
        e = econ.evaluate(econ.DOCUMENTED[plan])
        assert e.margin_expected == pytest.approx(expected, abs=5e-4)
        assert e.margin_full == pytest.approx(full, abs=5e-4)
        assert e.break_even_utilisation == pytest.approx(break_even, abs=5e-4)

    def test_break_even_customers_match_the_workbook(self):
        assert econ.break_even(econ.MIX_DOCUMENTED)["break_even_customers"] == pytest.approx(231, abs=1.5)

    def test_builder_review_runs_every_guardrail(self):
        r = econ.builder_review()
        assert len(r["checks"]) == 6 and all(c["pass"] for c in r["checks"]), r["checks"]
        assert r["margin_full"] >= econ.MARGIN_GUARDRAIL
        # a Builder that undercuts itself on top-ups is caught
        bad = econ.builder_review(econ.PlanInputs(**{**econ.BUILDER_PROPOSED.__dict__, "topup": 2.5}))
        assert not next(c for c in bad["checks"] if "undercut" in c["check"])["pass"]


class TestPrices:
    def test_price_book_is_consistent(self):
        assert pricing.validate() == []
        assert pb.PLAN_ORDER == ["start", "starter", "builder", "pro", "max", "enterprise", "ecosystem"]
        assert pb.PLANS["builder"]["status"] == "published" and "proposal_note" not in pb.PLANS["builder"]

    @pytest.mark.parametrize("currency,interval,expected", [
        ("INR", "month", [0, 1999, 7499, 15000, 24999, 50000, 120000]),
        ("INR", "year", [0, 1599, 5999, 12000, 19999, 40000, 96000]),
        ("USD", "month", [0, 24.99, 99, 199, 339, 2499, 4249]),
        ("USD", "year", [0, 19.99, 79.2, 159.2, 271.2, 1999.2, 3399.2]),
    ])
    def test_all_four_variants(self, c, currency, interval, expected):
        book = c.get(f"{P}/book", params={"currency": currency, "interval": interval}).json()
        assert [p["quote"]["per_month"] for p in book["plans"]] == expected
        for p in book["plans"]:
            q = p["quote"]
            assert q["billed_amount"] == pytest.approx(q["per_month"] * (12 if interval == "year" else 1))

    def test_usd_is_the_documented_list_not_fx(self):
        assert pb.PLANS["pro"]["price"]["USD"] == 199  # INR 15,000 / 96 would be $156
        assert pricing.quote("pro", "USD", "month")["tax_note"] == "Taxes as applicable"
        assert pricing.quote("pro", "INR", "month")["tax_note"] == "+18% GST"

    def test_bad_params_and_unknown_plan(self, c):
        assert c.get(f"{P}/book", params={"currency": "EUR"}).status_code == 422
        assert c.get(f"{P}/quote/platinum").status_code == 404


class TestEntitlementsAndLedger:
    def test_new_account_is_start_with_one_time_credits(self, c):
        me = c.get(f"{P}/me", headers=c.hdrs).json()
        assert me["plan"] == "start" and me["credits"]["balance"] == 500 and me["price_book_version"] == pb.VERSION
        assert me["features"]["backend"]["state"] == "none" and me["features"]["frontend"]["state"] == "included"
        assert c.get(f"{P}/me").status_code == 401

    def test_can_resolves_from_the_plan_not_hardcoded(self, c):
        assert service.can(c.uid, "frontend") and not service.can(c.uid, "backend")
        with pytest.raises(service.BillingError):
            service.can(c.uid, "teleport")

    def test_ledger_is_append_only_and_never_negative(self, c):
        service.account(c.uid)
        service.record_estimate(c.uid, "t1", 5, 15)
        assert service.balance(c.uid) == 500  # an estimate doesn't move the balance
        service.record_usage(c.uid, "t1", 12, {"haiku": 0.4, "sonnet": 0.6}, 15.3)
        assert service.balance(c.uid) == 488
        with pytest.raises(service.BillingError) as e:
            service.record_usage(c.uid, "t2", 10_000)
        assert e.value.code == "NO_CREDITS"
        kinds = [x["kind"] for x in c.get(f"{P}/me/ledger", headers=c.hdrs).json()["items"]]
        assert kinds == ["usage", "estimate", "grant"]

    def test_margin_guardrail_flags_heavy_users(self, c, monkeypatch):
        service.account(c.uid)
        with service.session() as s:
            acc = s.get(billing_models.BillingAccount, c.uid)
            acc.plan_id = "starter"
            s.add(acc)
            s.commit()
        service.record_usage(c.uid, "big", 400, cost_inr=1900.0)  # ₹1,900 of model cost on a ₹1,999 plan
        alerts = service.margin_alerts()
        assert alerts and alerts[0]["plan"] == "starter" and alerts[0]["margin"] < econ.MARGIN_GUARDRAIL
        assert service.margin_alerts(now=service._now() + timedelta(days=45)) == []  # outside the 30-day window


class TestInquiries:
    def body(self, **kw):
        return {"kind": "request_access", "plan_id": "pro", "currency": "INR", "interval": "year", "name": "Ann Lee", "email": "ann@example.com", **kw}

    def test_each_plan_uses_its_own_flow(self, c):
        assert c.post(f"{P}/inquiries", json=self.body()).status_code == 201
        assert c.post(f"{P}/inquiries", json=self.body(plan_id="builder")).status_code == 201  # Builder is a normal plan now
        assert c.post(f"{P}/inquiries", json=self.body(kind="sales", plan_id="enterprise", company="Acme")).status_code == 201
        wrong = c.post(f"{P}/inquiries", json=self.body(kind="waitlist", plan_id="builder"))
        assert wrong.status_code == 400 and wrong.json()["error"]["code"] == "WRONG_FLOW"
        assert c.post(f"{P}/inquiries", json=self.body(kind="sales", plan_id="ecosystem")).json()["error"]["code"] == "COMPANY_REQUIRED"
        assert c.post(f"{P}/inquiries", json=self.body(email="not-an-email")).status_code == 422
        assert c.post(f"{P}/inquiries", json=self.body(plan_id="platinum")).status_code == 404

    def test_signed_in_requests_are_linked_and_rate_limited(self, c):
        r = c.post(f"{P}/inquiries", json=self.body(), headers=c.hdrs)
        with service.session() as s:
            row = s.get(billing_models.PricingInquiry, r.json()["id"])
        assert row.user_id == c.uid and row.price_book_version == pb.VERSION
        codes = [c.post(f"{P}/inquiries", json=self.body()).status_code for _ in range(8)]
        assert 429 in codes
