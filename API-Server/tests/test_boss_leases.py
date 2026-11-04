# tests/test_boss_leases.py
# A Boss run is driven by exactly one process at a time, survives the death of
# that process, and can be driven by separate worker processes
# (app/agents/boss/workflow.py leases, app/agents/boss/worker.py).

import threading
from datetime import timedelta

import pytest
from sqlmodel import Session, SQLModel, create_engine

from app.agents.boss import worker as boss_worker
from app.agents.boss import workflow
from app.models.pipeline import BossRun


@pytest.fixture
def eng(tmp_path, monkeypatch):
    e = create_engine(f"sqlite:///{tmp_path / 'l.db'}", connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(e)
    monkeypatch.setattr(workflow, "engine", e)
    yield e
    e.dispose()


def new_run(e, status="RECEIVED", **kw) -> str:
    with Session(e) as s:
        r = BossRun(user_id="u1", project_id="p1", requirement="a CRM", status=status, **kw)
        s.add(r)
        s.commit()
        return r.id


def lease(e, rid):
    with Session(e) as s:
        r = s.get(BossRun, rid)
        return r.lease_owner, r.lease_until


class TestLeases:
    def test_only_one_process_can_hold_a_run(self, eng):
        rid = new_run(eng)
        assert workflow._acquire(rid, owner="A")
        assert not workflow._acquire(rid, owner="B")
        assert lease(eng, rid)[0] == "A"

    def test_runs_that_wait_for_the_user_or_ended_are_never_claimed(self, eng):
        for st in ("AWAITING_RELEASE", "BLOCKED", "COMPLETED", "FAILED"):
            assert not workflow._acquire(new_run(eng, st), owner="A")
        assert workflow.claimable() == []

    def test_a_dead_drivers_run_is_taken_over_and_the_old_driver_learns_it(self, eng):
        rid = new_run(eng)
        assert workflow._acquire(rid, owner="A")
        assert rid not in workflow.claimable()
        with Session(eng) as s:  # A died: its lease runs out
            r = s.get(BossRun, rid)
            r.lease_until = r.lease_until - workflow.LEASE - timedelta(seconds=1)
            s.add(r)
            s.commit()
        assert workflow.claimable() == [rid]
        assert workflow._acquire(rid, owner="B")
        assert not workflow._renew(rid, owner="A")  # A can't keep a lease it lost
        assert workflow._renew(rid, owner="B")

    def test_only_the_holder_releases(self, eng):
        rid = new_run(eng)
        workflow._acquire(rid, owner="A")
        workflow._release(rid, owner="B")
        assert lease(eng, rid)[0] == "A"
        workflow._release(rid, owner="A")
        assert lease(eng, rid) == (None, None)


class TestExternalWorker:
    def test_api_only_records_runs_in_external_mode(self, eng, monkeypatch):
        monkeypatch.setenv("BOSS_WORKER", "external")
        monkeypatch.delenv("BOSS_INLINE", raising=False)
        started = []
        monkeypatch.setattr(workflow.threading, "Thread", lambda *a, **k: started.append(k) or threading.Thread())
        workflow.start(new_run(eng))
        assert started == []

    def test_worker_drives_each_claimable_run_once_and_respects_concurrency(self, eng, monkeypatch):
        ids = [new_run(eng) for _ in range(3)]
        seen, gate = [], threading.Event()

        async def fake_advance(rid):  # what advance() does with the lease, minus the agents
            if not workflow._acquire(rid):
                return
            seen.append(rid)
            gate.wait(5)
            with Session(eng) as s:
                r = s.get(BossRun, rid)
                r.status = "COMPLETED"
                s.add(r)
                s.commit()
            workflow._release(rid)

        monkeypatch.setattr(workflow, "advance", fake_advance)
        w = boss_worker.BossWorker(concurrency=2, poll=0.01)
        assert w.tick() == 2
        assert w.tick() == 0  # both slots busy; nothing started twice
        gate.set()
        for t in list(w._busy.values()):
            t.join(5)
        assert w.tick() == 1
        for t in list(w._busy.values()):
            t.join(5)
        assert sorted(seen) == sorted(ids)  # each run driven exactly once
