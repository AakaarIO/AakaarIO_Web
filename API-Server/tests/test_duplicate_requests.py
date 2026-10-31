"""Duplicate submissions reaching the server at once (QA phase 5) — enforced on the
backend, not just by disabling buttons: concurrent identical requests produce one
side effect."""
from __future__ import annotations

import pytest
from sqlmodel import select

from app.billing import models as m
from app.billing import service
from app.core.config import limiter
from tests.test_money_safety import race
from tests.test_password_reset import STORED, World


@pytest.fixture
def world(tmp_path, monkeypatch):
    limiter.reset()
    w = World(tmp_path, monkeypatch)
    yield w
    limiter.reset()


def test_concurrent_forgot_password_sends_one_code(world):
    world.signup()
    limiter.enabled = False  # the per-IP limit would hide the race; it's tested in test_password_reset
    try:
        race(8, lambda: world.forgot(STORED))
    finally:
        limiter.enabled = True
    assert len(world.mail) == 1, f"{len(world.mail)} reset emails for one request burst"


@pytest.fixture
def billing_db(tmp_path, monkeypatch):
    from sqlmodel import SQLModel, create_engine

    engine = create_engine(f"sqlite:///{tmp_path / 'b.db'}", connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine)
    monkeypatch.setattr(service, "engine", engine)
    sent = []
    monkeypatch.setattr(service, "_notify_sales", lambda row, target: sent.append(row.id))
    yield sent
    engine.dispose()


REQUEST = {"kind": "addon_request", "plan_id": "pro", "currency": "INR", "interval": "month", "name": "Ann Lee",
           "email": "ann@example.com", "interests": ["storage_basic"]}


def test_concurrent_identical_requests_store_one_and_notify_once(billing_db):
    rows = race(10, lambda: service.create_inquiry(dict(REQUEST)))
    ids = {r.id for r in rows if isinstance(r, m.PricingInquiry)}
    with service.session() as s:
        stored = s.exec(select(m.PricingInquiry)).all()
    assert len(stored) == 1 and ids == {stored[0].id}, (len(stored), rows)
    assert billing_db == [stored[0].id], "sales is emailed once"


def test_a_different_request_is_not_swallowed(billing_db):
    service.create_inquiry(dict(REQUEST))
    service.create_inquiry({**REQUEST, "interests": ["storage_pro"]})
    service.create_inquiry({**REQUEST, "email": "bob@example.com"})
    with service.session() as s:
        assert len(s.exec(select(m.PricingInquiry)).all()) == 3
