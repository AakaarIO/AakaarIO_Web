import pytest
from sqlmodel import Session, SQLModel, create_engine, select

import app.maintenance.models  # noqa: F401
from app.maintenance import telemetry
from app.maintenance.models import MaintProject, MaintSignal


@pytest.fixture
def db(monkeypatch):
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine)
    monkeypatch.setattr(telemetry, "session", lambda: Session(engine, expire_on_commit=False))
    monkeypatch.setattr(telemetry, "MAX_SIGNAL_ROWS", 5)
    with Session(engine) as s:
        p = MaintProject(owner_uid="u1", name="Shop")
        s.add(p)
        s.commit()
        key = p.ingest_key
    return engine, key


def _event(n):
    return {"type": "js_error", "message": f"boom-{'x' * n}", "route": f"/r{n}"}


def test_new_signals_stop_at_the_cap_but_known_ones_keep_counting(db):
    engine, key = db
    telemetry.ingest(key, {"events": [_event(i) for i in range(1, 9)]})
    with Session(engine) as s:
        assert len(s.exec(select(MaintSignal)).all()) == 5
    # an event that already exists still counts after the project is full
    out = telemetry.ingest(key, {"events": [_event(1), _event(99)]})
    assert out["accepted"] == 1
    with Session(engine) as s:
        rows = s.exec(select(MaintSignal)).all()
        assert len(rows) == 5
        assert max(r.count for r in rows) == 2


def test_normal_use_is_unchanged(db):
    engine, key = db
    out = telemetry.ingest(key, {"release": "v1", "events": [_event(1), _event(1), {"type": "vital", "message": "LCP", "value": 1200}]})
    assert out["accepted"] == 3
