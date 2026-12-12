# tests/test_maintenance_scheduler.py
#
# Maintenance IO scheduler (app/maintenance/scheduler.py), offline:
#   claim()         leases: no check runs twice, expired leases are picked up, paused projects wait
#   run_component() unknown / disabled components, crash backoff, recovery, next run time
#   tick()          one crashing check doesn't stop the others
#   housekeeping()  retention clean-up, and one broken step doesn't stop the rest
#   loop()          the worker loop keeps going after errors and stops when told to
#
# Run:  python -m pytest tests/test_maintenance_scheduler.py -q

from __future__ import annotations

import threading
from datetime import timedelta
from types import SimpleNamespace

import pytest
from sqlmodel import select

from app.maintenance import components as reg
from app.maintenance import scheduler
from app.maintenance.models import MaintCheck, MaintComponent, MaintProject, MaintSignal, utcnow
from tests.test_maintenance import connected_shop, w  # noqa: F401  (the shared test world)


def _components(w, pid):
    with w.sess() as s:
        return s.exec(select(MaintComponent).where(MaintComponent.project_id == pid)).all()


def _set(w, comp_id, **fields):
    with w.sess() as s:
        row = s.get(MaintComponent, comp_id)
        for k, v in fields.items():
            setattr(row, k, v)
        s.add(row)
        s.commit()


def _get(w, comp_id):
    with w.sess() as s:
        return s.get(MaintComponent, comp_id)


def test_mode_defaults_to_inline_and_reads_the_environment(monkeypatch):
    monkeypatch.delenv("MAINT_WORKER", raising=False)
    assert scheduler.mode() == "inline"
    monkeypatch.setenv("MAINT_WORKER", "  EXTERNAL ")
    assert scheduler.mode() == "external"


# ── claim() ─────────────────────────────────────────────────────────────────
def test_claim_respects_the_limit_and_never_gives_a_component_to_two_workers(w):
    proj = connected_shop(w)
    total = len(_components(w, proj["id"]))
    assert total >= 2
    first = scheduler.claim("w1", limit=1)
    assert len(first) == 1
    second = scheduler.claim("w2", limit=50)
    assert first[0] not in second and len(second) == total - 1
    assert scheduler.claim("w3", limit=50) == []  # everything is leased now


def test_an_expired_lease_can_be_taken_over_by_another_worker(w):
    """A worker that died mid-check must not block that check forever."""
    proj = connected_shop(w)
    claimed = scheduler.claim("dead-worker", limit=50)
    assert claimed
    assert scheduler.claim("w2", limit=50) == []
    _set(w, claimed[0], lease_until=utcnow() - timedelta(seconds=1))
    again = scheduler.claim("w2", limit=50)
    assert again == [claimed[0]]
    assert _get(w, claimed[0]).lease_owner == "w2"


def test_a_component_that_is_not_due_yet_is_not_claimed(w):
    proj = connected_shop(w)
    for c in _components(w, proj["id"]):
        _set(w, c.id, next_run_at=utcnow() + timedelta(hours=1))
    assert scheduler.claim("w1", limit=50) == []


def test_disabled_components_are_not_claimed(w):
    proj = connected_shop(w)
    for c in _components(w, proj["id"]):
        _set(w, c.id, enabled=False)
    assert scheduler.claim("w1", limit=50) == []


def test_a_project_in_a_maintenance_window_is_skipped_until_it_ends(w):
    proj = connected_shop(w)
    with w.sess() as s:
        p = s.get(MaintProject, proj["id"])
        p.paused_until = utcnow() + timedelta(minutes=30)
        s.add(p)
        s.commit()
    assert scheduler.claim("w1", limit=50) == []
    with w.sess() as s:
        p = s.get(MaintProject, proj["id"])
        p.paused_until = utcnow() - timedelta(minutes=1)
        s.add(p)
        s.commit()
    assert scheduler.claim("w1", limit=50)


# ── run_component() ─────────────────────────────────────────────────────────
def test_run_component_returns_none_for_unknown_and_disabled(w):
    proj = connected_shop(w)
    assert scheduler.run_component("does-not-exist") is None
    comp = _components(w, proj["id"])[0]
    _set(w, comp.id, enabled=False)
    assert scheduler.run_component(comp.id) is None


def test_run_component_returns_none_when_the_kind_is_unavailable(w, monkeypatch):
    proj = connected_shop(w)
    comp = next(c for c in _components(w, proj["id"]) if c.kind == "uptime")
    monkeypatch.setitem(reg.REGISTRY["uptime"], "available", False)
    assert scheduler.run_component(comp.id) is None


def test_a_successful_run_schedules_the_next_one_and_releases_the_lease(w):
    proj = connected_shop(w)
    comp = next(c for c in _components(w, proj["id"]) if c.kind == "uptime")
    scheduler.claim("w1", limit=50)
    out = scheduler.run_component(comp.id)
    assert out and out["ok"]
    row = _get(w, comp.id)
    assert row.lease_owner is None and row.lease_until is None
    assert row.status == "passing" and row.job_errors == 0
    gap = (row.next_run_at.replace(tzinfo=None) - utcnow().replace(tzinfo=None)).total_seconds()
    assert row.interval_s - 5 <= gap <= row.interval_s + 5


def test_crashing_checks_back_off_then_recover_when_fixed(w, monkeypatch):
    proj = connected_shop(w)
    comp = next(c for c in _components(w, proj["id"]) if c.kind == "uptime")
    original = reg.REGISTRY["uptime"]["check"]

    def boom(*a, **k):
        raise RuntimeError("bug")

    monkeypatch.setitem(reg.REGISTRY["uptime"], "check", boom)
    waits = []
    for n in (1, 2, 3):
        assert scheduler.run_component(comp.id) is None
        row = _get(w, comp.id)
        assert row.job_errors == n and "retrying in" in row.status_detail
        waits.append(round((row.next_run_at.replace(tzinfo=None) - utcnow().replace(tzinfo=None)).total_seconds() / 60))
        assert row.lease_owner is None  # a crash must not keep the lease
    assert waits == [1, 2, 4]  # 2 ** (errors - 1) minutes: backing off, not hammering
    assert _get(w, comp.id).status != "error"  # not dead-lettered yet

    monkeypatch.setitem(reg.REGISTRY["uptime"], "check", original)
    out = scheduler.run_component(comp.id)
    assert out and out["ok"]
    assert _get(w, comp.id).job_errors == 0  # the error counter resets after a good run


def test_run_now_does_not_push_a_sooner_scheduled_run_later(w):
    """reason != 'scheduled' keeps a run that is already due soon."""
    proj = connected_shop(w)
    comp = next(c for c in _components(w, proj["id"]) if c.kind == "uptime")
    soon = utcnow() + timedelta(seconds=30)
    _set(w, comp.id, next_run_at=soon)
    scheduler.run_component(comp.id, reason="manual")
    row = _get(w, comp.id)
    assert abs((row.next_run_at.replace(tzinfo=None) - soon.replace(tzinfo=None)).total_seconds()) < 2


def test_a_failing_site_is_recorded_as_failing_with_a_check_row(w, monkeypatch):
    proj = connected_shop(w)
    comp = next(c for c in _components(w, proj["id"]) if c.kind == "uptime")
    w.deploy({"index.html": "<!doctype html><title>x</title>"}, project="other")  # unrelated deploy must not matter
    from app.maintenance.components import Outcome

    monkeypatch.setitem(reg.REGISTRY["uptime"], "check", lambda *a, **k: Outcome(False, "HTTP 500", status_code=500))
    out = scheduler.run_component(comp.id)
    assert out["ok"] is False and out["status_code"] == 500
    row = _get(w, comp.id)
    assert row.status == "failing" and row.consecutive_failures >= 1 and row.consecutive_successes == 0
    with w.sess() as s:
        assert s.exec(select(MaintCheck).where(MaintCheck.component_id == comp.id, MaintCheck.ok == False)).first()  # noqa: E712


# ── tick() ──────────────────────────────────────────────────────────────────
def test_tick_runs_what_it_claimed_and_survives_one_crash(w, monkeypatch):
    proj = connected_shop(w)
    due = len(_components(w, proj["id"]))
    ran, real = [], scheduler.run_component

    def flaky(cid, *a, **k):
        ran.append(cid)
        if len(ran) == 1:
            raise RuntimeError("unexpected")
        return real(cid, *a, **k)

    monkeypatch.setattr(scheduler, "run_component", flaky)
    assert scheduler.tick("w1", limit=50) == due
    assert len(ran) == due  # the first one crashed; the others still ran


def test_tick_with_nothing_due_does_nothing(w):
    connected_shop(w)
    scheduler.claim("hold", limit=50)
    assert scheduler.tick("w2", limit=50) == 0


# ── housekeeping() ──────────────────────────────────────────────────────────
def _check(pid, cid, age_days):
    return MaintCheck(project_id=pid, component_id=cid, ok=True, summary=f"age {age_days}", checked_at=utcnow() - timedelta(days=age_days))


def test_housekeeping_deletes_only_expired_data(w, monkeypatch):
    monkeypatch.setenv("MAINT_RETENTION_DAYS", "30")
    proj = connected_shop(w)
    cid = _components(w, proj["id"])[0].id
    with w.sess() as s:
        for age in (1, 29, 31, 90):
            s.add(_check(proj["id"], cid, age))
        s.add(MaintSignal(project_id=proj["id"], fingerprint="old", kind="js_error", last_seen=utcnow() - timedelta(days=15)))
        s.add(MaintSignal(project_id=proj["id"], fingerprint="new", kind="js_error", last_seen=utcnow() - timedelta(days=13)))
        s.commit()
        before = {c.summary for c in s.exec(select(MaintCheck).where(MaintCheck.summary.like("age %"))).all()}  # type: ignore[attr-defined]
    assert before == {"age 1", "age 29", "age 31", "age 90"}
    scheduler.housekeeping()
    with w.sess() as s:
        after = {c.summary for c in s.exec(select(MaintCheck).where(MaintCheck.summary.like("age %"))).all()}  # type: ignore[attr-defined]
        sigs = {x.fingerprint for x in s.exec(select(MaintSignal)).all()}
    assert after == {"age 1", "age 29"}  # older than 30 days is gone
    assert sigs == {"new"}  # signals older than 14 days are gone


def test_housekeeping_keeps_going_when_a_step_breaks(w, monkeypatch):
    monkeypatch.setenv("MAINT_RETENTION_DAYS", "30")
    proj = connected_shop(w)
    cid = _components(w, proj["id"])[0].id
    with w.sess() as s:
        s.add(_check(proj["id"], cid, 60))
        s.commit()
    from app.maintenance import insights, notify, tasks

    def boom(*a, **k):
        raise RuntimeError("step failed")

    monkeypatch.setattr(notify, "escalate", boom)
    monkeypatch.setattr(insights, "send_weekly_digests", boom)
    monkeypatch.setattr(tasks, "recover", boom)
    scheduler.housekeeping()  # must not raise
    with w.sess() as s:
        assert not s.exec(select(MaintCheck).where(MaintCheck.summary == "age 60")).first()  # clean-up still happened


# ── loop() ──────────────────────────────────────────────────────────────────
def test_loop_survives_errors_and_stops_when_told(w, monkeypatch):
    calls = {"tick": 0, "seo": 0, "house": 0}
    stop = threading.Event()

    def tick(wid, concurrency):
        calls["tick"] += 1
        if calls["tick"] == 1:
            raise RuntimeError("round failed")
        stop.set()
        return 1

    from app.maintenance import seo

    def seo_tick(wid):
        calls["seo"] += 1
        raise RuntimeError("seo failed")

    monkeypatch.setattr(scheduler, "tick", tick)
    monkeypatch.setattr(seo, "tick", seo_tick)
    monkeypatch.setattr(scheduler, "housekeeping", lambda: calls.__setitem__("house", calls["house"] + 1))
    monkeypatch.setattr(scheduler, "time", SimpleNamespace(monotonic=lambda: 1000.0, sleep=lambda s: None))
    monkeypatch.setattr(stop, "wait", lambda t: None)  # don't actually sleep

    t = threading.Thread(target=scheduler.loop, args=(stop, "test-worker", 2), daemon=True)
    t.start()
    t.join(timeout=10)
    assert not t.is_alive(), "the loop did not stop"
    assert calls["tick"] >= 2  # it carried on after the first round failed
    assert calls["seo"] == 1 and calls["house"] == 1  # the periodic jobs ran once and their errors were contained


# ── SEO audits use the same lease idea ─────────────────────────────────────
def _audit(w, pid, lease_until, status="running"):
    from app.maintenance.models import MaintSeoAudit

    with w.sess() as s:
        a = MaintSeoAudit(project_id=pid, idempotency_key="lease-test", status=status, attempts=1, max_retries=3, lease_until=lease_until)
        s.add(a)
        s.commit()
        s.refresh(a)
        return a.id


def test_a_seo_audit_whose_worker_died_can_be_taken_over(w):
    from app.maintenance import seo

    pid = connected_shop(w)["id"]
    aid = _audit(w, pid, utcnow() - timedelta(minutes=1))
    got = seo._claim(aid, "w2")
    assert got is not None and got.status == "running"


def test_a_seo_audit_with_a_live_lease_is_not_taken_over(w):
    from app.maintenance import seo

    pid = connected_shop(w)["id"]
    aid = _audit(w, pid, utcnow() + timedelta(minutes=5))
    assert seo._claim(aid, "w2") is None  # must say "no", not crash