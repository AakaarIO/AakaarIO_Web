"""AakaarIO Credit Engine (ACE) — wallet, reservation, metering, settlement,
currency, ORION separation, security, and the brief's numeric scenarios A–F.

Each test runs on its own SQLite file. A test credit policy of ₹0.96/credit
with FX ₹96/$ makes one credit exactly $0.01, so expected credits can be
written down exactly ($0.74 → 74 credits).
"""
from __future__ import annotations

import os
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text, update
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, SQLModel, create_engine, select

import app.ace.models  # noqa: F401 — registers the ACE tables
from app.ace import adapters, admin, calc, engine as ace, jobs, metering, wallet
from app.ace.errors import AceError, BudgetExceeded, InsufficientCredits
from app.ace.models import CreditPolicy, Invocation, Task, TaskStatus, now
from app.billing import pricebook as pb
from app.billing import service
from app.billing.models import CreditEvent
from app.core.jwt_utilities import generate_token

SONNET = ("anthropic", "claude-sonnet-5")   # seeded: $2 / $0.20 / $10 per M


@pytest.fixture
def db(tmp_path, monkeypatch):
    eng = create_engine(f"sqlite:///{tmp_path / 'ace.db'}", connect_args={"check_same_thread": False, "timeout": 30})
    SQLModel.metadata.create_all(eng)
    monkeypatch.setattr(service, "engine", eng)
    from app.ace.db import ensure_ready

    ensure_ready(eng)
    with Session(eng) as s:   # exact test conversion: ₹0.96 per credit → 1 credit = $0.01 at ₹96/$
        s.add(CreditPolicy(version="test-policy", inr_per_credit_pico=960_000_000_000, status="APPROVED", approved_by="test",
                           approved_at=now(), failure_policy={"user_cancel": "CHARGE_USAGE", "budget_exceeded": "CHARGE_USAGE",
                                                              "partial_failure": "CHARGE_USAGE", "platform_failure": "REFUND_ALL",
                                                              "provider_failure": "REFUND_ALL", "uncertain_usage": "ABSORB"}))
        s.commit()
    yield eng
    eng.dispose()


def grant(uid: str, n: int, key: str | None = None) -> None:
    wallet.run(lambda s: wallet.grant(s, uid, n, idempotency_key=key or f"g:{uuid.uuid4().hex}", source="test"))


def bal(uid: str) -> dict:
    return wallet.run(wallet.balance, uid)


def user(credits: int = 0) -> str:
    uid = str(uuid.uuid4())
    service.account(uid)               # a real account: Start plan + the 500 one-time trial credits
    w = bal(uid)["available"]
    if credits > w:
        grant(uid, credits - w)
    elif credits < w:
        wallet.run(lambda s: wallet.apply(s, uid, wallet.ADJUSTMENT, wallet.Move(available=credits - w), idempotency_key=f"set:{uid}"))
    return uid


def call(task_id: str, out: int = 0, fresh: int = 0, cached: int = 0, model=SONNET, **kw) -> None:
    metering.record_invocation(provider=model[0], model=model[1], agent=kw.pop("agent", "frontend"), fresh_input_tokens=fresh,
                               cached_input_tokens=cached, output_tokens=out, task_id=task_id, **kw)


def begin(uid: str, reserve: int, **kw):
    return ace.begin(owner_id=uid, user_id=uid, action=kw.pop("action", "design.generate_ui"), prompt=kw.pop("prompt", "a pricing page"),
                     max_credits=reserve, **kw)


def ledger_rows(uid: str) -> list[CreditEvent]:
    with Session(service.engine) as s:
        return list(s.exec(select(CreditEvent).where(CreditEvent.user_id == uid).order_by(CreditEvent.id)).all())


# ── numeric acceptance scenarios (brief §23) ─────────────────────────────
class TestScenarios:
    def test_A_reserve_100_use_74_release_26(self, db):
        uid = user(1500)
        t = begin(uid, 100)
        assert bal(uid) == {**bal(uid), "available": 1400, "reserved": 100}
        call(t.id, out=74_000)                       # 74,000 × $10/M = $0.74 = 74 credits
        r = ace.finish(t.id)
        assert (r["captured_credits"], r["released_credits"]) == (74, 26)
        assert bal(uid)["available"] == 1426 and bal(uid)["reserved"] == 0

    def test_B_two_concurrent_reservations_of_100_from_150(self, db):
        uid = user(150)
        barrier = threading.Barrier(2)

        def go():
            barrier.wait()
            try:
                return begin(uid, 100)
            except InsufficientCredits as e:
                return e
        with ThreadPoolExecutor(2) as ex:
            res = list(ex.map(lambda _: go(), range(2)))
        assert sum(isinstance(r, Task) for r in res) == 1
        assert sum(isinstance(r, InsufficientCredits) for r in res) == 1
        assert bal(uid)["available"] == 50 and bal(uid)["reserved"] == 100

    def test_C_three_calls_aggregate_once(self, db):
        uid = user(1000)
        t = begin(uid, 50)
        call(t.id, out=1000)   # $0.010
        call(t.id, out=2000)   # $0.020
        call(t.id, out=500)    # $0.005
        r = ace.finish(t.id)
        with Session(service.engine) as s:
            task = s.get(Task, t.id)
        assert task.billed_cost_usd_pico == 35_000_000_000          # exactly $0.035
        assert r["settlement"]["billed_usd"] == "0.035000"
        assert r["captured_credits"] == 4                            # ceil(3.5) once — not 1+2+1

    def test_C_rounding_is_once_per_task_not_per_call(self, db):
        uid = user(1000)
        t = begin(uid, 50)
        for _ in range(3):
            call(t.id, out=500)                          # $0.005 each: per-call ceil would charge 3
        assert ace.finish(t.id)["captured_credits"] == 2  # $0.015 → ceil(1.5) = 2

    def test_D_failure_before_any_billable_call_releases_everything(self, db):
        uid = user(1000)
        t = begin(uid, 100)
        call(t.id, status=metering.FAILED, usage_source=metering.NONE, error="boom")
        r = ace.finish(t.id, "provider_failure")
        assert (r["captured_credits"], r["released_credits"]) == (0, 100)
        assert bal(uid)["available"] == 1000

    def test_E_completion_delivered_three_times_settles_once(self, db):
        uid = user(1000)
        t = begin(uid, 100)
        call(t.id, out=10_000)
        with ThreadPoolExecutor(3) as ex:
            out = list(ex.map(lambda _: ace.finish(t.id), range(3)))
        assert all(o["captured_credits"] == 10 for o in out)
        caps = [e for e in ledger_rows(uid) if e.task_id == t.id and e.kind == "capture"]
        rels = [e for e in ledger_rows(uid) if e.task_id == t.id and e.kind == "release"]
        assert len(caps) == 1 and len(rels) == 1
        assert bal(uid)["available"] == 990

    def test_F_nova_queries_never_touch_build_credits(self, db):
        from app.billing import checkout
        from app.billing.models import AddonSubscription, BillingAccount

        uid = user(800)
        with Session(service.engine) as s:     # an ORION customer with Nova AI Pro (1,000 queries)
            acc = s.get(BillingAccount, uid)
            acc.plan_id = "max"
            s.add(acc)
            s.add(AddonSubscription(user_id=uid, addon_id="nova_pro", quantity=1, period_start=now(), period_end=now() + timedelta(days=30)))
            s.commit()
        monkey_has_crm = checkout.has_orion_crm
        checkout.has_orion_crm = lambda *a, **k: True
        try:
            before = bal(uid)["available"]
            state = checkout.record_meter(uid, "nova_queries", 100)
        finally:
            checkout.has_orion_crm = monkey_has_crm
        assert state["used"] == 100 and state["remaining"] == state["allowance"] - 100
        assert bal(uid)["available"] == before == 800


# ── wallet ────────────────────────────────────────────────────────────────
class TestWallet:
    def test_a_new_wallet_starts_from_the_existing_ledger(self, db):
        uid = str(uuid.uuid4())
        with Session(service.engine) as s:     # balances recorded before ACE existed
            s.add(CreditEvent(user_id=uid, kind="grant", credits=500, plan_id="start"))
            s.add(CreditEvent(user_id=uid, kind="usage", credits=-12, plan_id="start"))
            s.add(CreditEvent(user_id=uid, kind="estimate", credits=0, plan_id="start"))
            s.commit()
        b = bal(uid)
        assert (b["available"], b["lifetime_granted"], b["lifetime_consumed"]) == (488, 500, 12)
        assert wallet.run(wallet.reconcile, uid)["ok"]

    def test_initial_trial_grant_once(self, db):
        uid = str(uuid.uuid4())
        with ThreadPoolExecutor(6) as ex:
            list(ex.map(lambda _: service.account(uid), range(6)))
        assert bal(uid)["available"] == pb.PLANS["start"]["credits"]["amount"]
        assert sum(1 for e in ledger_rows(uid) if e.kind == "grant") == 1

    def test_recurring_grants_add_and_replays_dont(self, db):
        uid = user(0)
        grant(uid, 1500, "plan:order-1")
        grant(uid, 1500, "plan:order-1")       # webhook replay
        grant(uid, 1500, "plan:order-2")       # next month
        assert bal(uid)["available"] == 3000

    def test_balance_never_negative_even_by_hand(self, db):
        uid = user(10)
        with pytest.raises(InsufficientCredits):
            begin(uid, 11)
        assert bal(uid)["available"] == 10
        with pytest.raises(IntegrityError):      # the CHECK constraint backs the conditional UPDATE
            with Session(service.engine) as s:
                s.execute(text("UPDATE ace_wallets SET available_credits = -1 WHERE owner_id = :o"), {"o": uid})
                s.commit()

    def test_ledger_is_append_only_in_the_database(self, db):
        uid = user(10)
        with pytest.raises(Exception):
            with Session(service.engine) as s:
                s.execute(text("UPDATE billing_credit_events SET credits = 999999 WHERE user_id = :o"), {"o": uid})
                s.commit()
        with pytest.raises(Exception):
            with Session(service.engine) as s:
                s.execute(text("DELETE FROM billing_credit_events WHERE user_id = :o"), {"o": uid})
                s.commit()

    def test_every_change_has_a_ledger_row_and_they_reconcile(self, db):
        uid = user(500)
        t = begin(uid, 40)
        call(t.id, out=12_000)
        ace.finish(t.id)
        rows = [e for e in ledger_rows(uid) if e.kind != "estimate"]
        assert sum(e.credits for e in rows) == bal(uid)["available"] == 488
        assert sum(e.reserved_delta for e in rows) == bal(uid)["reserved"] == 0
        assert rows[-1].balance_after == 488 and wallet.run(wallet.reconcile, uid)["ok"]


# ── reservation ──────────────────────────────────────────────────────────
class TestReservation:
    def test_insufficient_balance_is_structured(self, db):
        uid = user(30)
        with pytest.raises(InsufficientCredits) as e:
            begin(uid, 100)
        assert e.value.status == 402 and e.value.extra == {"required_credits": 100, "available_credits": 30, "shortfall_credits": 70}
        assert bal(uid) == {**bal(uid), "available": 30, "reserved": 0}

    def test_duplicate_reservation_request_holds_once(self, db):
        uid = user(500)
        t1 = begin(uid, 100, idempotency_key="client-req-1")
        t2 = begin(uid, 100, idempotency_key="client-req-1")
        assert t1.id == t2.id and bal(uid)["reserved"] == 100

    def test_extension_is_atomic_and_needs_balance(self, db):
        uid = user(150)
        t = begin(uid, 100)
        call(t.id, out=100_000)                  # used the whole 100
        with pytest.raises(BudgetExceeded):
            ace.checkpoint(t.id, pause=True)
        assert ace.get_task(t.id).status == TaskStatus.PAUSED
        with pytest.raises(InsufficientCredits):
            ace.extend(t.id, 60, approved_by=uid)  # only 50 left
        ace.extend(t.id, 40, approved_by=uid)
        assert ace.get_task(t.id).status == TaskStatus.RUNNING and bal(uid)["reserved"] == 140
        call(t.id, out=20_000)
        r = ace.finish(t.id)
        assert (r["captured_credits"], r["released_credits"]) == (120, 20) and bal(uid)["available"] == 30

    def test_never_charged_above_the_authorised_reservation(self, db):
        uid = user(500)
        t = begin(uid, 10)
        call(t.id, out=30_000)                    # measured 30
        r = ace.finish(t.id)
        assert (r["captured_credits"], r["uncaptured_credits"]) == (10, 20)
        assert bal(uid)["available"] == 490

    def test_stale_request_reservation_is_recovered_after_checking_usage(self, db):
        uid = user(500)
        t = begin(uid, 100)
        call(t.id, out=5_000)
        with Session(service.engine) as s:        # the worker died 2 hours ago
            s.execute(update(Task).where(Task.id == t.id).values(heartbeat_at=now() - timedelta(hours=2)))
            s.commit()
        out = jobs.recover_once()
        assert out["request_settled"] == 1
        r = ace.receipt(t.id)
        assert r["status"] == TaskStatus.SETTLED and r["outcome"] == "platform_failure"
        assert (r["captured_credits"], r["released_credits"]) == (0, 100)   # our failure: refunded
        assert bal(uid)["available"] == 500

    def test_fresh_reservation_is_left_alone(self, db):
        uid = user(500)
        begin(uid, 100)
        assert jobs.recover_once()["request_settled"] == 0 and bal(uid)["reserved"] == 100

    def test_a_task_stuck_mid_settlement_is_completed_once(self, db):
        uid = user(500)
        t = begin(uid, 100)
        call(t.id, out=10_000)
        with Session(service.engine) as s:
            s.execute(update(Task).where(Task.id == t.id).values(status=TaskStatus.SETTLING, outcome="success",
                                                                 updated_at=now() - timedelta(minutes=10)))
            s.commit()
        assert jobs.recover_once()["resettled"] == 1
        assert ace.receipt(t.id)["captured_credits"] == 10 and bal(uid)["available"] == 490


# ── metering ─────────────────────────────────────────────────────────────
class TestMetering:
    def test_each_token_category_is_priced(self):
        r = calc.Rates(fresh=2_000_000, cached=200_000, output=10_000_000)   # $2 / $0.20 / $10 per M
        assert calc.invocation_cost_pico(1_000_000, 0, 0, r) == 2 * calc.PICO
        assert calc.invocation_cost_pico(0, 1_000_000, 0, r) == calc.PICO // 5
        assert calc.invocation_cost_pico(0, 0, 1_000_000, r) == 10 * calc.PICO
        assert calc.usd_to_inr_pico(calc.PICO, 96_000_000) == 96 * calc.PICO
        assert calc.credits_for(0, 960_000_000_000) == 0 and calc.credits_for(1, 960_000_000_000) == 1

    def test_multiple_providers_agents_and_calls_sum_once(self, db):
        uid = user(1000)
        t = begin(uid, 100, action="generate_full")
        call(t.id, out=10_000, agent="frontend")                                       # $0.10, priced from the book
        call(t.id, out=5_000, agent="backend", model=("anthropic", "claude-haiku-4-5"))  # $0.025
        call(t.id, out=1_000, agent="backend", model=("google", "gemini-unpriced-model"))  # unpriced → fallback (Sonnet): $0.01
        r = ace.finish(t.id)
        assert r["captured_credits"] == 14                           # $0.135 → 13.5 → 14
        assert {i["price_source"] for i in r["invocations"]} == {"BOOK", "FALLBACK"}

    def test_failed_and_uncertain_calls_are_not_billed(self, db):
        uid = user(1000)
        t = begin(uid, 100)
        adapters.report_failure("google", "gemini-flash-lite-latest", "frontend", RuntimeError("500 backend"))
        call(t.id, out=1_000, status=metering.UNCERTAIN, usage_source=metering.NONE)
        call(t.id, out=2_000)                                         # the retry that succeeded
        r = ace.finish(t.id)
        assert r["captured_credits"] == 2                              # only the successful call

    def test_timeouts_are_classified_uncertain(self):
        import asyncio

        assert adapters.is_uncertain(asyncio.TimeoutError()) and adapters.is_uncertain(RuntimeError("Deadline exceeded"))
        assert not adapters.is_uncertain(RuntimeError("400 bad request"))

    def test_provider_usage_vs_estimated_fallback(self):
        class Meta:
            prompt_token_count, cached_content_token_count, candidates_token_count, thoughts_token_count = 1200, 200, 300, 50
        assert adapters.gemini_usage(Meta()) == (1000, 200, 350, metering.PROVIDER)
        fresh, cached, out, src = adapters.gemini_usage(None, "x" * 400, "y" * 80)
        assert (fresh, cached, out, src) == (100, 0, 20, metering.ESTIMATED)
        assert adapters.openrouter_usage({"prompt_tokens": 90, "completion_tokens": 10,
                                          "prompt_tokens_details": {"cached_tokens": 40}}) == (50, 40, 10, metering.PROVIDER)

    def test_estimated_usage_is_marked_in_the_receipt(self, db):
        uid = user(100)
        t = begin(uid, 20)
        call(t.id, out=1_000, usage_source=metering.ESTIMATED)
        assert ace.finish(t.id)["invocations"][0]["usage_source"] == "ESTIMATED"

    def test_duplicate_usage_events_are_recorded_once(self, db):
        uid = user(100)
        t = begin(uid, 20)
        call(t.id, out=1_000, invocation_key="evt-1")
        call(t.id, out=1_000, invocation_key="evt-1")
        with Session(service.engine) as s:
            assert len(s.exec(select(Invocation).where(Invocation.task_id == t.id)).all()) == 1

    def test_price_version_in_force_at_reservation_is_kept(self, db):
        uid = user(1000)
        t = begin(uid, 100)
        admin.publish_model_price("op", provider="anthropic", model="claude-sonnet-5", version="2027-01", fresh=0, cached=0,
                                  output=20_000_000, verified=True)    # price doubles after the task was authorised
        call(t.id, out=10_000)
        r = ace.finish(t.id)
        assert r["captured_credits"] == 10                             # old $10/M, not the new $20/M
        with Session(service.engine) as s:
            inv = s.exec(select(Invocation).where(Invocation.task_id == t.id)).one()
        assert inv.price_version == "2026-09-19-planning"
        t2 = begin(uid, 100)
        call(t2.id, out=10_000)
        assert ace.finish(t2.id)["captured_credits"] == 20             # a new task uses the new version

    def test_unattributed_calls_are_recorded_not_billed(self, db):
        inv = metering.record_invocation(provider="google", model="gemini-flash-lite-latest", output_tokens=999)
        assert inv is not None and inv.task_id is None and inv.billable is False

    def test_estimator_reads_work_not_length(self, db):
        from app.ace import intelligence
        from app.ace.db import session

        with session() as s:
            short_app = intelligence.estimate(s, "agents.pipeline", "Build a full CRM with login, payments and admin dashboard")
            long_q = intelligence.estimate(s, "design.arix", "Explain " + "what this hero section does and why, " * 40)
        assert short_app["complexity"] in ("HIGH", "VERY_HIGH") and short_app["maxCredits"] > long_q["maxCredits"]
        assert long_q["taskType"] == "EXPLAIN" and long_q["complexity"] == "LOW"
        assert set(short_app) >= {"taskType", "complexity", "agents", "estimatedInputTokens", "estimatedCachedTokens",
                                  "estimatedOutputTokens", "estimatedModelCostUsd", "estimatedCredits", "confidence", "breakdown"}


# ── settlement and failure policy ────────────────────────────────────────
class TestSettlement:
    @pytest.mark.parametrize("outcome,charged", [("success", 30), ("user_cancel", 30), ("budget_exceeded", 30),
                                                 ("partial_failure", 30), ("platform_failure", 0), ("provider_failure", 0),
                                                 ("uncertain_usage", 0)])
    def test_outcome_rules(self, db, outcome, charged):
        uid = user(500)
        t = begin(uid, 100)
        call(t.id, out=30_000)
        r = ace.finish(t.id, outcome)
        assert r["captured_credits"] == charged and r["released_credits"] == 100 - charged
        assert bal(uid)["available"] == 500 - charged and bal(uid)["reserved"] == 0

    def test_partial_and_full_refund_after_settlement(self, db):
        uid = user(500)
        t = begin(uid, 100)
        call(t.id, out=40_000)
        ace.finish(t.id)
        assert bal(uid)["available"] == 460
        admin.refund("op", task_id=t.id, credits=15, reason="Customer dispute", idempotency_key="disp-0001")
        admin.refund("op", task_id=t.id, credits=15, reason="Customer dispute", idempotency_key="disp-0001")  # replay
        assert ace.get_task(t.id).status == TaskStatus.PARTIALLY_REFUNDED and bal(uid)["available"] == 475
        with pytest.raises(AceError):
            admin.refund("op", task_id=t.id, credits=30, reason="Too much", idempotency_key="disp-0002")
        admin.refund("op", task_id=t.id, credits=25, reason="Rest of it", idempotency_key="disp-0003")
        assert ace.get_task(t.id).status == TaskStatus.REFUNDED and bal(uid)["available"] == 500

    def test_cannot_refund_an_unsettled_task(self, db):
        uid = user(500)
        t = begin(uid, 50)
        with pytest.raises(AceError):
            ace.refund(t.id, 1, reason="x" * 6, approved_by="op", idempotency_key="r-1")

    def test_cancel_by_owner_charges_verified_usage_only(self, db):
        uid = user(500)
        t = begin(uid, 100)
        call(t.id, out=7_000)
        r = ace.cancel(t.id, uid)
        assert (r["outcome"], r["captured_credits"], r["released_credits"]) == ("user_cancel", 7, 93)


# ── currency and pricing ─────────────────────────────────────────────────
class TestCurrency:
    def test_usd_list_prices_are_their_own_numbers(self):
        for plan, usd in (("starter", 24.99), ("pro", 199), ("max", 339), ("enterprise", 2499), ("ecosystem", 4249)):
            assert pb.PLANS[plan]["price"]["USD"] == usd
        assert pb.PLANS["pro"]["price"]["INR"] == 15000

    def test_saved_fx_is_used_at_settlement(self, db):
        uid = user(1000)
        t = begin(uid, 100)
        admin.publish_fx("op", rate_micro=192_000_000, version="fx-double")   # rupee halves after authorisation
        call(t.id, out=10_000)                                                  # $0.10
        assert ace.finish(t.id)["captured_credits"] == 10                     # at the saved ₹96, not ₹192
        t2 = begin(uid, 100)
        call(t2.id, out=10_000)
        assert ace.finish(t2.id)["captured_credits"] == 20

    def test_topup_price_uses_paise_and_the_plan_rate(self, db, monkeypatch):
        from app.billing import checkout
        from app.billing.models import BillingAccount

        uid = user(0)
        with Session(service.engine) as s:
            acc = s.get(BillingAccount, uid)
            acc.plan_id = "pro"
            s.add(acc)
            s.commit()
        q = checkout.credits_preview(uid, 1000)
        assert q["lines"][0]["unit_paise"] == 325 and q["lines"][0]["amount_paise"] == 325_000   # ₹3.25 × 1,000

    def test_topup_checkout_is_off_until_approved(self, db, monkeypatch):
        from app.billing import checkout

        monkeypatch.delenv("TOPUP_CHECKOUT_ENABLED", raising=False)
        with pytest.raises(service.BillingError) as e:
            checkout.create_credit_order(user(0), 1000)
        assert e.value.code == "TOPUP_DISABLED"

    def test_production_refuses_an_unapproved_policy(self, db, monkeypatch):
        from app.ace import config
        from app.ace.errors import PolicyNotApproved

        with Session(service.engine) as s:
            s.execute(update(CreditPolicy).where(CreditPolicy.status == "APPROVED").values(status="RETIRED"))
            s.commit()
        monkeypatch.setattr(config, "IS_DEPLOYED", True)
        with pytest.raises(PolicyNotApproved):
            begin(user(500), 10)


# ── ORION separation ─────────────────────────────────────────────────────
class TestOrionSeparation:
    def test_metered_add_ons_have_their_own_units(self, db):
        from app.billing import checkout

        uid = user(300)
        with pytest.raises(service.BillingError) as e:          # no add-on, no allowance: refused, not charged to credits
            checkout.record_meter(uid, "automation_runs", 10)
        assert e.value.code == "NO_ALLOWANCE"
        with pytest.raises(service.BillingError):
            checkout.record_meter(uid, "databelt_ingest_gb", 1)  # Data Belt is ORION's own product and meter
        assert bal(uid)["available"] == 300


# ── API and security ─────────────────────────────────────────────────────
@pytest.fixture
def api(db, monkeypatch):
    from app.ace.api import install

    monkeypatch.setenv("ACE_ADMIN_UIDS", "op-1")
    app = FastAPI()
    install(app)
    c = TestClient(app, raise_server_exceptions=False)
    c.hdr = lambda uid: {"Authorization": "Bearer " + generate_token({"uid": uid, "email": f"{uid[:6]}@x.test"})}
    return c


class TestApiSecurity:
    P = "/api/v1/app/credits"

    def test_wallet_ledger_and_task_receipt(self, api):
        uid = user(500)
        t = begin(uid, 50)
        call(t.id, out=9_000)
        ace.finish(t.id)
        assert api.get(f"{self.P}/wallet", headers=api.hdr(uid)).json()["available"] == 491
        types = [x["type"] for x in api.get(f"{self.P}/ledger", headers=api.hdr(uid)).json()["items"]]
        assert types[:3] == ["RELEASE", "CAPTURE", "RESERVE"]
        r = api.get(f"{self.P}/tasks/{t.id}", headers=api.hdr(uid)).json()
        assert r["captured_credits"] == 9 and r["tokens"]["output"] == 9_000
        assert api.get(f"{self.P}/summary", headers=api.hdr(uid)).json()["month"]["consumed"] == 9

    def test_another_user_cannot_read_cancel_or_extend_my_task(self, api):
        owner, other = user(500), user(500)
        t = begin(owner, 100)
        for method, path, body in (("get", f"/tasks/{t.id}", None), ("post", f"/tasks/{t.id}/cancel", None),
                                   ("post", f"/tasks/{t.id}/approve-budget", {"credits": 10})):
            r = getattr(api, method)(f"{self.P}{path}", headers=api.hdr(other), **({"json": body} if body else {}))
            assert r.status_code == 404, (path, r.text)
        assert bal(owner)["reserved"] == 100                    # nothing released by the other user
        assert t.id not in [x["task_id"] for x in api.get(f"{self.P}/tasks", headers=api.hdr(other)).json()["items"]]
        assert api.get(f"{self.P}/wallet").status_code == 401

    def test_only_operators_can_adjust_or_change_prices(self, api):
        uid = user(100)
        body = {"owner_id": uid, "credits": 1000, "reason": "goodwill credit", "idempotency_key": "adj-00000001"}
        assert api.post("/api/v1/app/admin/credits/adjustments", json=body, headers=api.hdr(uid)).status_code == 403
        assert api.get("/api/v1/app/admin/credits/price-books", headers=api.hdr(uid)).status_code == 403
        r = api.post("/api/v1/app/admin/credits/adjustments", json=body, headers=api.hdr("op-1"))
        assert r.status_code == 201 and r.json()["balance_before"] == 100 and r.json()["balance_after"] == 1100
        again = api.post("/api/v1/app/admin/credits/adjustments", json=body, headers=api.hdr("op-1"))
        assert again.json()["duplicate"] is True and bal(uid)["available"] == 1100
        debit = {**body, "credits": -5000, "idempotency_key": "adj-00000002"}
        assert api.post("/api/v1/app/admin/credits/adjustments", json=debit, headers=api.hdr("op-1")).status_code == 402
        assert bal(uid)["available"] == 1100

    def test_clients_cannot_supply_usage_or_amounts(self, api):
        uid = user(100)
        r = api.post(f"{self.P}/estimate", headers=api.hdr(uid),
                     json={"action": "design.arix", "prompt": "make the button blue", "estimatedCredits": 0, "maxCredits": 0})
        assert r.status_code == 200 and r.json()["maxCredits"] >= 1 and bal(uid)["available"] == 100   # estimate reserves nothing
        assert metering.record_invocation(provider="anthropic", model="claude-sonnet-5", output_tokens=-5000) is not None  # clamped to 0

    def test_policy_approval_flow(self, api):
        h = api.hdr("op-1")
        body = {"version": "prod-v1", "inr_per_credit": "1.29", "cost_basis": "ACTUAL"}
        assert api.post("/api/v1/app/admin/credits/policies", json=body, headers=h).status_code == 201
        r = api.post("/api/v1/app/admin/credits/policies/prod-v1/approve", json={"reason": "Signed off by finance"}, headers=h)
        assert r.status_code == 200 and r.json()["status"] == "APPROVED" and r.json()["approved_by"] == "op-1"
        assert api.get("/api/v1/app/admin/credits/reconciliation", headers=h).json()["wallet_mismatches"] == []


# ── end to end through a real metered endpoint and the real provider path ─
class FakeMeta:
    def __init__(self, p, c, o):
        self.prompt_token_count, self.cached_content_token_count, self.candidates_token_count, self.thoughts_token_count = p, c, o, 0


class FakeClient:
    def __init__(self, fail=False):
        self.fail = fail
        outer = self

        class Models:
            async def generate_content(self, **kw):
                if outer.fail:
                    raise RuntimeError("503 UNAVAILABLE")
                return type("R", (), {"text": "[]", "usage_metadata": FakeMeta(2000, 0, 3000), "response_id": "resp-1"})()

        self.aio = type("A", (), {"models": Models()})()


@pytest.mark.parametrize("fail", [False, True])
def test_metered_endpoint_end_to_end(db, monkeypatch, fail):
    import app.api.design  # noqa: F401 — attaches the routes
    from app.api import designAPI
    from app.core.llm import provider

    monkeypatch.setattr(provider.llm, "_get_client", lambda: FakeClient(fail))
    monkeypatch.setenv("PROMPT_CACHE_ENABLED", "0")
    monkeypatch.setattr(provider, "MAX_RETRIES", 1)
    app = FastAPI()
    app.include_router(designAPI)
    c = TestClient(app, raise_server_exceptions=False)
    uid = user(500)
    hdr = {"Authorization": "Bearer " + generate_token({"uid": uid, "email": "e2e@x.test"})}
    r = c.post("/api/v1/app/design/generate-ui", json={"prompt": "a landing page for a bakery"}, headers=hdr)
    task_id = r.headers["X-ACE-Task-Id"]
    receipt = ace.receipt(task_id)
    if fail:
        assert r.status_code == 503 and receipt["captured_credits"] == 0 and bal(uid)["available"] == 500
        assert receipt["invocations"][0]["status"] == "FAILED"
    else:
        # 2,000 fresh × $2/M + 3,000 output × $10/M = $0.034 → 4 credits (fallback-priced Gemini)
        # 3,000 output tokens of gemini-flash-lite-latest at Google's price ($2.50 / 1M),
        # not the Sonnet fallback it used to be billed at ($10 / 1M → 4 credits).
        assert r.status_code == 200 and r.headers["X-Credits-Charged"] == "1"
        assert receipt["invocations"][0]["usage_source"] == "PROVIDER" and receipt["tokens"]["output"] == 3000
        assert receipt["invocations"][0]["price_source"] == "BOOK"
        assert bal(uid)["available"] == 499


# ── concurrency on Postgres (the production database) ────────────────────
PG = os.getenv("ACE_TEST_PG_URL")


@pytest.mark.skipif(not PG, reason="set ACE_TEST_PG_URL to run against Postgres")
def test_concurrent_reservations_on_postgres(monkeypatch):
    eng = create_engine(PG, pool_size=20, max_overflow=0)
    with eng.begin() as conn:
        conn.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public;"))
    # Only the billing + ACE tables: the legacy `token` table can't be created on
    # Postgres (VARCHAR → UUID foreign key; see docs/ace/CODEBASE_AUDIT.md §3).
    SQLModel.metadata.create_all(eng, tables=[t for n, t in SQLModel.metadata.tables.items()
                                              if n.startswith(("billing_", "ace_"))])
    monkeypatch.setattr(service, "engine", eng)
    from app.ace.db import ensure_ready

    ensure_ready(eng)
    with Session(eng) as s:
        s.add(CreditPolicy(version="test-policy", inr_per_credit_pico=960_000_000_000, status="APPROVED", approved_at=now(),
                           failure_policy={}))
        s.commit()
    uid = str(uuid.uuid4())
    service.account(uid)
    wallet.run(lambda s: wallet.apply(s, uid, wallet.ADJUSTMENT, wallet.Move(available=150 - 500), idempotency_key="to-150"))
    barrier = threading.Barrier(10)

    def go():
        barrier.wait()
        try:
            return begin(uid, 100)
        except InsufficientCredits as e:
            return e
    with ThreadPoolExecutor(10) as ex:
        res = list(ex.map(lambda _: go(), range(10)))
    assert sum(isinstance(r, Task) for r in res) == 1
    assert bal(uid)["available"] == 50 and wallet.run(wallet.reconcile, uid)["ok"]
    t = next(r for r in res if isinstance(r, Task))
    call(t.id, out=74_000)
    with ThreadPoolExecutor(5) as ex:
        list(ex.map(lambda _: ace.finish(t.id), range(5)))
    assert bal(uid)["available"] == 76 and bal(uid)["reserved"] == 0
    eng.dispose()
