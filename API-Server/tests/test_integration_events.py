# tests/test_integration_events.py
# What AakaarIO tells ORION, and that it rides in the same transaction as the
# change it describes (app/services/events.py, app/services/outbox.py).

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from sqlmodel import Session, select

from app.models.integration import IntegrationOutbox
from app.models.user import User
from tests.test_password_reset import STORED, World


@pytest.fixture
def w(tmp_path, monkeypatch):
    return World(tmp_path, monkeypatch)


def events(w, kind=None):
    with Session(w.engine) as s:
        rows = s.exec(select(IntegrationOutbox).order_by(IntegrationOutbox.id)).all()
        return [r for r in rows if kind is None or r.event_type == kind]


class TestAccountEvents:
    def test_signup_becomes_a_lead_with_name_and_email_but_never_the_password(self, w):
        uid = w.signup()["uid"]
        (ev,) = events(w, "user.registered")
        p = ev.envelope["payload"]
        assert ev.tenant_key == uid and p == {"email": STORED, "fullname": "Ann Lee", "via": "email"}
        assert "password" not in str(ev.envelope).lower()

    def test_a_failed_signup_leaves_no_event(self, w):
        w.signup()
        r = w.c.post("/api/v1/app/user/auth/signup", data={"fullname": "Ann", "email": "Ann.Lee@Example.com", "password": "Original1!"})
        assert r.status_code != 200
        assert len(events(w, "user.registered")) == 1  # the duplicate's event rolled back with it

    def test_login_reports_activity_at_most_once_a_day(self, w):
        w.signup()
        assert w.login(STORED, "Original1!") == 200
        assert w.login(STORED, "Original1!") == 200
        assert len(events(w, "user.active")) == 1
        with Session(w.engine) as s:  # yesterday's activity doesn't count for today
            ev = s.exec(select(IntegrationOutbox).where(IntegrationOutbox.event_type == "user.active")).one()
            ev.created_at = datetime.now(timezone.utc).replace(tzinfo=None) - timedelta(days=1)
            s.add(ev)
            s.commit()
        assert w.login(STORED, "Original1!") == 200
        assert len(events(w, "user.active")) == 2

    def test_a_wrong_password_is_not_activity(self, w):
        w.signup()
        assert w.login(STORED, "Wrong-pass1!") == 401
        assert events(w, "user.active") == []

    def test_verifying_the_email_is_reported(self, w):
        uid = w.signup()["uid"]
        with Session(w.engine) as s:
            u = s.exec(select(User).where(User.email == STORED)).one()
            u.verification_code, u.code_expires_at = "123456", datetime.now() + timedelta(minutes=5)
            s.add(u)
            s.commit()
        r = w.c.post("/api/v1/app/user/auth/verify-otp", params={"email": STORED, "code": "123456"})
        assert r.status_code == 200, r.text
        (ev,) = events(w, "user.email_verified")
        assert ev.tenant_key == uid
