"""ORION sold on its own, by the month (₹800 / ₹1,800) or year (₹8,000 / ₹18,000) with
GST already inside, for a whole company. It opens ORION only — never the builder or credits —
and can't be bought twice, downgraded mid-year or charged without being applied."""
from __future__ import annotations

from datetime import timedelta

import jwt
import pytest
from sqlmodel import Session

import app.api.orion as orion_api
from app.ace import models as ace_models  # noqa: F401  (tables)
from app.billing import checkout, service
from app.billing import models as m
from app.core import sso
from app.models import get_session
from app.models.user import User  # noqa: F401  (tables)
from tests.test_addons import P, c, err, on_plan  # noqa: F401  (c is the shared fixture)

O = "/api/v1/app/orion"


@pytest.fixture
def o(c, monkeypatch):  # noqa: F811
    """The add-on tests' client and fake Razorpay, with ORION's door on the same app."""
    priv, c.pub = sso.generate_keypair()
    monkeypatch.setattr(sso, "ORION_SSO_PRIVATE_KEY", priv)
    monkeypatch.setattr(orion_api, "_crm_reachable", lambda: True)
    orion_api.install(c.app)

    def sessions():
        with Session(service.engine) as s:
            yield s

    c.app.dependency_overrides[get_session] = sessions
    return c


def order(o, plan, per="year"):
    return o.post(f"{P}/checkout/orion", json={"plan_id": plan, "interval": per}, headers=o.hdrs)


def settle(o, r):
    pid, sig = o.rz.pay(r["provider_order_id"])
    return o.post(f"{P}/checkout/verify", headers=o.hdrs, json={"order_id": r["id"], "razorpay_order_id": r["provider_order_id"],
                                                               "razorpay_payment_id": pid, "razorpay_signature": sig}).json()


def buy(o, plan, per="year"):
    r = order(o, plan, per)
    assert r.status_code == 201, r.json()
    return settle(o, r.json())


def offer(o, plan, per="year"):
    return next(x for x in o.get(f"{P}/orion", headers=o.hdrs).json()["offers"] if x["id"] == plan)["terms"][per]


def subs(uid):
    with service.session() as s:
        return s.exec(checkout.select(m.AddonSubscription).where(m.AddonSubscription.user_id == uid).order_by(m.AddonSubscription.id)).all()


def ends_in(uid, **delta):
    with service.session() as s:
        sub = s.exec(checkout.select(m.AddonSubscription).where(m.AddonSubscription.user_id == uid, m.AddonSubscription.status == "active")).one()
        sub.period_end = m._now() + timedelta(**delta)
        s.add(sub)
        s.commit()


def claims(o):
    r = o.post(f"{O}/sso", headers=o.hdrs)
    assert r.status_code == 200, r.json()
    return jwt.decode(r.json()["redirect"].split("#token=")[1], o.pub, algorithms=["EdDSA"], audience=sso.AUDIENCE)


class TestPrice:
    @pytest.mark.parametrize("plan,per,total,net,gst,days", [
        ("orion_basic", "year", 8000, 6779.66, 1220.34, 365), ("orion_pro", "year", 18000, 15254.24, 2745.76, 365),
        ("orion_basic", "month", 800, 677.97, 122.03, 30), ("orion_pro", "month", 1800, 1525.42, 274.58, 30)])
    def test_the_customer_pays_exactly_the_listed_price(self, o, plan, per, total, net, gst, days):
        q = offer(o, plan, per)["quote"]
        assert (q["total_inr"], q["subtotal_inr"], q["gst_inr"], q["period_days"]) == (total, net, gst, days)
        r = order(o, plan, per).json()
        assert o.rz.orders[r["provider_order_id"]]["amount"] == total * 100
        assert (r["subtotal_inr"], r["gst_inr"], r["total_inr"]) == (net, gst, total)

    def test_addon_prices_still_add_gst(self, o):
        on_plan(o.uid, "pro")
        r = o.post(f"{P}/checkout/preview", headers=o.hdrs, json={"items": [{"addon_id": "storage_basic"}]}).json()
        assert (r["subtotal_inr"], r["gst_inr"], r["total_inr"]) == (599, 107.82, 706.82)

    def test_other_plan_names_are_refused(self, o):
        assert order(o, "orion_max").status_code == 422 and order(o, "orion_pro", "week").status_code == 422
        assert o.get(f"{P}/orion").status_code == 401
        assert o.post(f"{P}/checkout/orion", json={"plan_id": "orion_pro", "interval": "year"}).status_code == 401


class TestOnlyOrion:
    def test_nothing_is_granted_before_payment(self, o):
        assert order(o, "orion_basic").status_code == 201
        assert subs(o.uid) == [] and not checkout.has_orion_crm(o.uid)
        assert o.post(f"{O}/sso", headers=o.hdrs).status_code == 402

    def test_it_opens_orion_and_nothing_in_aakaario(self, o):
        before = o.get(f"{P}/me", headers=o.hdrs).json()
        assert buy(o, "orion_pro")["status"] == "paid"
        after = o.get(f"{P}/me", headers=o.hdrs).json()
        assert (after["plan"], after["credits"]) == (before["plan"], before["credits"]) and after["plan"] == "start"
        st = o.get(f"{O}/status", headers=o.hdrs).json()
        assert st["available"] and st["orionPlan"] == "orion_pro" and st["orionUntil"]

    @pytest.mark.parametrize("plan,people", [("orion_basic", 10), ("orion_pro", 20)])
    def test_orion_is_told_the_plan_the_people_and_the_end_date(self, o, plan, people):
        buy(o, plan)
        cl = claims(o)
        assert cl["plan"] == plan and cl["ent"]["plan"] == plan and cl["ent"]["max_users"] == people
        assert abs(cl["plan_exp"] - (checkout._now() + timedelta(days=365)).replace(tzinfo=__import__("datetime").timezone.utc).timestamp()) < 60

    def test_seat_packs_add_people_up_to_the_plan_limit(self, o):
        buy(o, "orion_basic")
        items = {"items": [{"addon_id": "wf_10", "quantity": 1}]}
        r = o.post(f"{P}/checkout/orders", json=items, headers=o.hdrs).json()
        assert settle(o, r)["status"] == "paid"
        assert claims(o)["ent"]["max_users"] == 20
        r = o.post(f"{P}/checkout/preview", json={"items": [{"addon_id": "wf_25"}]}, headers=o.hdrs)
        assert err(r) == "SEAT_CAP"

    def test_nova_addons_raise_the_questions_a_month(self, o):
        buy(o, "orion_pro")
        assert claims(o)["ent"]["nova_queries"] == 2000
        r = o.post(f"{P}/checkout/orders", json={"items": [{"addon_id": "nova_max"}]}, headers=o.hdrs).json()
        assert settle(o, r)["status"] == "paid"
        assert claims(o)["ent"]["nova_queries"] == 4000

    def test_the_automation_addon_turns_automations_on(self, o):
        buy(o, "orion_basic")
        ent = claims(o)["ent"]
        assert (ent["automation"], ent["automation_runs"]) == (False, 0)
        r = o.post(f"{P}/checkout/orders", json={"items": [{"addon_id": "automation", "quantity": 2}]}, headers=o.hdrs).json()
        assert settle(o, r)["status"] == "paid"
        ent = claims(o)["ent"]
        assert (ent["automation"], ent["automation_runs"]) == (True, 20000)

    def test_orion_addons_follow_the_bought_plan(self, o):
        prev = lambda a: o.post(f"{P}/checkout/preview", json={"items": [{"addon_id": a}]}, headers=o.hdrs)  # noqa: E731
        assert err(prev("nova_pro")) == "NOT_ELIGIBLE"            # no ORION at all yet
        buy(o, "orion_pro")
        assert prev("nova_max").status_code == 200
        assert err(prev("nova_pro")) == "ALREADY_INCLUDED"


class TestIncludedPlans:
    @pytest.mark.parametrize("plan,level,people", [("max", "orion_basic", 25), ("enterprise", "orion_pro", 60), ("ecosystem", "orion_pro", 60)])
    def test_aakaario_plans_keep_orion_as_before(self, o, plan, level, people):
        on_plan(o.uid, plan)
        cl = claims(o)
        assert (cl["plan"], cl["ent"]["max_users"]) == (level, people) and "plan_exp" not in cl

    def test_nobody_pays_for_what_they_already_have(self, o):
        on_plan(o.uid, "max")
        assert err(order(o, "orion_basic")) == "ALREADY_INCLUDED"
        on_plan(o.uid, "enterprise")
        assert err(order(o, "orion_pro")) == "ALREADY_INCLUDED"

    def test_max_can_add_pro_and_stays_open_when_it_ends(self, o):
        on_plan(o.uid, "max")
        buy(o, "orion_pro")
        cl = claims(o)
        assert cl["plan"] == "orion_pro" and "plan_exp" not in cl
        ends_in(o.uid, days=-1)
        assert claims(o)["plan"] == "orion_basic"


class TestChanges:
    def test_same_plan_twice_then_renewal_extends(self, o):
        buy(o, "orion_basic")
        assert err(order(o, "orion_basic")) == "RENEW_EARLY"
        ends_in(o.uid, days=20)
        end = subs(o.uid)[0].period_end
        assert buy(o, "orion_basic")["status"] == "paid"
        (only,) = subs(o.uid)
        assert only.period_end == end + timedelta(days=365)

    def test_settings_renew_button_uses_the_yearly_price(self, o):
        buy(o, "orion_basic")
        ends_in(o.uid, days=20)
        row = o.get(f"{P}/me/addons", headers=o.hdrs).json()["items"][0]
        assert (row["name"], row["orion_inr"], row["monthly_inr"], row["renewable"]) == ("ORION Basic", 8000, 0, True)
        assert o.post(f"{P}/me/addons/{row['id']}/renew", headers=o.hdrs).json()["total_inr"] == 8000
        assert err(o.post(f"{P}/me/addons/{row['id']}/quantity", json={"quantity": 2}, headers=o.hdrs)) == "FIXED_QUANTITY"

    def test_upgrade_takes_off_the_unused_days(self, o):
        buy(o, "orion_basic")
        ends_in(o.uid, days=182, hours=1)
        line = offer(o, "orion_pro")["quote"]
        assert line["total_inr"] == 18000 - 8000 * 182 // 365
        assert buy(o, "orion_pro")["status"] == "paid"
        old, new = subs(o.uid)
        assert (old.status, new.status, new.addon_id) == ("upgraded", "active", "orion_pro")
        assert new.period_end - m._now() > timedelta(days=364)

    def test_no_downgrade_until_the_year_ends(self, o):
        buy(o, "orion_pro")
        assert err(order(o, "orion_basic")) == "PLAN_DOWNGRADE"
        ends_in(o.uid, days=-1)
        assert order(o, "orion_basic").status_code == 201

    def test_access_stops_when_the_year_ends(self, o):
        buy(o, "orion_basic")
        ends_in(o.uid, minutes=-1)
        st = o.get(f"{O}/status", headers=o.hdrs).json()
        assert st["upgradeRequired"] and st["orionEnded"]["name"] == "ORION Basic"
        assert o.post(f"{O}/sso", headers=o.hdrs).status_code == 402


class TestMonthly:
    def test_a_month_opens_orion_for_30_days(self, o):
        assert buy(o, "orion_pro", "month")["status"] == "paid"
        cl = claims(o)
        assert cl["plan"] == "orion_pro" and cl["ent"]["max_users"] == 20
        (sub,) = subs(o.uid)
        assert abs(sub.period_end - m._now() - timedelta(days=30)) < timedelta(minutes=1)

    def test_renewal_opens_a_week_before_and_adds_a_month(self, o):
        buy(o, "orion_basic", "month")
        assert err(order(o, "orion_basic", "month")) == "RENEW_EARLY"
        ends_in(o.uid, days=6)
        end = subs(o.uid)[0].period_end
        row = o.get(f"{P}/me/addons", headers=o.hdrs).json()
        assert (row["items"][0]["orion_inr"], row["items"][0]["interval"], row["items"][0]["renewable"], row["recurring_inr"]) == (800, "month", True, 0)
        buy(o, "orion_basic", "month")
        (only,) = subs(o.uid)
        assert only.period_end == end + timedelta(days=30)

    def test_monthly_to_yearly_takes_off_the_unused_days(self, o):
        buy(o, "orion_basic", "month")
        ends_in(o.uid, days=15, hours=1)
        assert offer(o, "orion_basic", "year")["quote"]["total_inr"] == 8000 - 400
        assert offer(o, "orion_pro", "month")["quote"]["total_inr"] == 1800 - 400
        assert buy(o, "orion_basic", "year")["status"] == "paid"
        old, new = subs(o.uid)
        assert (old.status, new.addon_id) == ("upgraded", "orion_basic") and new.period_end - m._now() > timedelta(days=364)

    @pytest.mark.parametrize("plan", ["orion_basic", "orion_pro"])
    def test_a_paid_year_cannot_become_a_month(self, o, plan):
        buy(o, "orion_basic")
        assert err(order(o, plan, "month")) == "YEAR_RUNNING"
        ends_in(o.uid, minutes=-1)
        assert order(o, plan, "month").status_code == 201

    def test_monthly_pro_cannot_drop_to_basic_early(self, o):
        buy(o, "orion_pro", "month")
        assert err(order(o, "orion_basic", "month")) == err(order(o, "orion_basic")) == "PLAN_DOWNGRADE"

    def test_month_and_year_paid_at_once_keeps_one(self, o):
        a, b = order(o, "orion_basic", "month").json(), order(o, "orion_basic").json()
        assert settle(o, a)["status"] == "paid" and settle(o, b)["status"] == "conflict"
        assert len(subs(o.uid)) == 1


class TestPaidOnce:
    def test_pressing_pay_twice_opens_one_order_and_verifying_twice_grants_one_year(self, o):
        a, b = order(o, "orion_basic").json(), order(o, "orion_basic").json()
        assert a["id"] == b["id"]
        settle(o, a)
        settle(o, a)
        assert len(subs(o.uid)) == 1

    def test_two_plans_paid_at_once_keeps_one_and_flags_the_other(self, o):
        a, b = order(o, "orion_basic").json(), order(o, "orion_pro").json()
        assert settle(o, a)["status"] == "paid"
        assert settle(o, b)["status"] == "conflict"
        assert [x.addon_id for x in subs(o.uid)] == ["orion_basic"]

    def test_plan_gained_before_paying_is_flagged(self, o):
        a = order(o, "orion_pro").json()
        on_plan(o.uid, "enterprise")
        assert settle(o, a)["status"] == "conflict" and subs(o.uid) == []

    def test_a_short_payment_grants_nothing(self, o):
        r = order(o, "orion_pro").json()
        pid, sig = o.rz.pay(r["provider_order_id"], amount=100)
        v = o.post(f"{P}/checkout/verify", headers=o.hdrs, json={"order_id": r["id"], "razorpay_order_id": r["provider_order_id"], "razorpay_payment_id": pid, "razorpay_signature": sig})
        assert err(v) == "PAYMENT_MISMATCH" and subs(o.uid) == []
