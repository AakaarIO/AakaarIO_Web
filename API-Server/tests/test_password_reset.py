# tests/test_password_reset.py
#
# Forgot / change password, as a real person would go through it — against the
# real auth routes and a throwaway database; outgoing email is captured.
from __future__ import annotations

import re
from datetime import datetime, timedelta

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from slowapi.errors import RateLimitExceeded
from sqlmodel import Session, SQLModel, create_engine, select

import app.api.user as user_routes
from app.api import userAPI
from app.core import password_reset as pr
from app.core.config import limiter, rate_limit_handler
import app.models as app_models
from app.models import get_session
from app.models.user import PasswordReset

U = "/api/v1/app/user/auth"
GOOD = "NewPassw0rd!"  # meets the policy (upper, lower, digit, symbol from @$!%*?&)
STORED = "Ann.Lee@example.com"  # sign-up keeps the local part, lower-cases the domain


class World:
    def __init__(self, tmp, monkeypatch):
        self.engine = create_engine(f"sqlite:///{tmp / 'auth.db'}", connect_args={"check_same_thread": False})
        SQLModel.metadata.create_all(self.engine)
        app = FastAPI()
        app.state.limiter = limiter
        app.add_exception_handler(RateLimitExceeded, rate_limit_handler)
        app.include_router(userAPI)

        def sessions():
            with Session(self.engine) as s:
                yield s

        app.dependency_overrides[get_session] = sessions
        monkeypatch.setattr(app_models, "engine", self.engine)  # session tokens are checked against this database
        self.c = TestClient(app)
        self.mail = []
        self.mail_fails = False

        def send(to, subject, body):
            if self.mail_fails:
                raise OSError("SMTP down")
            self.mail.append({"to": to, "subject": subject, "body": body})

        monkeypatch.setattr(user_routes, "send_email", send)
        limiter.reset()

    def signup(self, email="Ann.Lee@Example.com", password="Original1!", name="Ann Lee"):
        r = self.c.post(f"{U}/signup", data={"fullname": name, "email": email, "password": password})
        assert r.status_code == 200, r.text
        return r.json()

    def login(self, email, password):
        return self.c.post(f"{U}/login", data={"email": email, "password": password}).status_code

    def code(self, n=-1):
        return re.search(r"\b(\d{6})\b", self.mail[n]["body"]).group(1)

    def forgot(self, email):
        return self.c.post(f"{U}/password/forgot", json={"email": email})

    def verify(self, email, code):
        return self.c.post(f"{U}/password/verify", json={"email": email, "code": code})

    def reset(self, token, password):
        return self.c.post(f"{U}/password/reset", json={"reset_token": token, "password": password})

    def age_latest(self, **delta):
        with Session(self.engine) as s:
            r = s.exec(select(PasswordReset).order_by(PasswordReset.id.desc())).first()
            for k, v in delta.items():
                setattr(r, k, getattr(r, k) - v if isinstance(v, timedelta) else v)
            s.add(r)
            s.commit()


@pytest.fixture
def w(tmp_path, monkeypatch):
    return World(tmp_path, monkeypatch)


class TestForgotPassword:
    def test_the_whole_journey(self, w):
        w.signup()
        assert w.login("Ann.Lee@Example.com", "Original1!") == 200
        r = w.forgot("ann.lee@example.com")  # typed in lower case
        assert r.status_code == 200 and r.json()["message"].startswith("If an account exists")
        assert len(w.mail) == 1 and w.mail[0]["to"] == STORED and "expires in 10 minutes" in w.mail[0]["body"]
        token = w.verify("ann.lee@example.com", w.code()).json()["reset_token"]
        r = w.reset(token, GOOD)
        assert r.status_code == 200 and r.json()["email"] == STORED
        assert w.login("Ann.Lee@Example.com", "Original1!") == 401  # the old password no longer works
        assert w.login("Ann.Lee@Example.com", GOOD) == 200

    def test_unknown_email_gets_the_same_answer_and_no_email(self, w):
        w.signup()
        known, unknown = w.forgot("Ann.Lee@Example.com"), w.forgot("nobody@example.com")
        assert unknown.status_code == known.status_code == 200 and unknown.json() == known.json()
        assert [m["to"] for m in w.mail] == [STORED]
        assert w.verify("nobody@example.com", "123456").json()["code"] == "INVALID_CODE"

    def test_resend_cooldown_and_a_new_code_cancels_the_old(self, w):
        w.signup()
        w.forgot("Ann.Lee@Example.com")
        w.forgot("Ann.Lee@Example.com")  # pressed again within a minute
        assert len(w.mail) == 1
        first = w.code()
        w.age_latest(created_at=timedelta(seconds=61))
        w.forgot("Ann.Lee@Example.com")
        assert len(w.mail) == 2  # a fresh code is sent …
        if w.code() != first:  # … and the old one stops working (1-in-a-million they're equal)
            assert w.verify("Ann.Lee@Example.com", first).json()["code"] == "WRONG_CODE"
        assert "reset_token" in w.verify("Ann.Lee@Example.com", w.code()).json()

    def test_wrong_codes_count_down_then_lock(self, w):
        w.signup()
        w.forgot("Ann.Lee@Example.com")
        right = w.code()
        wrong = "000000" if right != "000000" else "111111"
        msgs = [w.verify("Ann.Lee@Example.com", wrong).json()["message"] for _ in range(4)]
        assert msgs == ["That code isn't right. 4 attempts left.", "That code isn't right. 3 attempts left.", "That code isn't right. 2 attempts left.", "That code isn't right. 1 attempt left."]
        r = w.verify("Ann.Lee@Example.com", wrong)
        assert r.status_code == 429 and r.json()["code"] == "TOO_MANY_ATTEMPTS"
        assert w.verify("Ann.Lee@Example.com", right).status_code == 429  # locked, even with the right code
        assert w.verify("Ann.Lee@Example.com", "12ab").json()["code"] == "BAD_CODE"

    def test_expired_code(self, w):
        w.signup()
        w.forgot("Ann.Lee@Example.com")
        w.age_latest(expires_at=timedelta(minutes=11))
        assert w.verify("Ann.Lee@Example.com", w.code()).json()["code"] == "INVALID_CODE"

    def test_password_rules_and_one_time_token(self, w):
        w.signup()
        w.forgot("Ann.Lee@Example.com")
        token = w.verify("Ann.Lee@Example.com", w.code()).json()["reset_token"]
        for weak in ("short1!", "alllowercase1!", "NoNumbers!!", "NoSymbols123", "Spaces Not1!"):
            r = w.reset(token, weak)
            assert r.status_code == 422 and r.json()["code"] == "WEAK_PASSWORD", weak
        assert w.reset(token, "Original1!").json()["code"] == "SAME_PASSWORD"
        assert w.reset(token, GOOD).status_code == 200
        again = w.reset(token, "Another1!")
        assert again.status_code == 400 and again.json()["code"] == "INVALID_TOKEN"  # used once
        assert w.reset("x" * 43, GOOD).json()["code"] == "INVALID_TOKEN"  # made up

    def test_expired_token(self, w):
        w.signup()
        w.forgot("Ann.Lee@Example.com")
        token = w.verify("Ann.Lee@Example.com", w.code()).json()["reset_token"]
        w.age_latest(token_expires_at=timedelta(minutes=16))
        assert w.reset(token, GOOD).json()["code"] == "INVALID_TOKEN"

    def test_email_failure_is_reported_and_retry_works(self, w):
        w.signup()
        w.mail_fails = True
        r = w.forgot("Ann.Lee@Example.com")
        assert r.status_code == 503 and "couldn't send" in r.json()["message"]
        w.mail_fails = False
        w.age_latest(created_at=timedelta(seconds=61))
        assert w.forgot("Ann.Lee@Example.com").status_code == 200 and len(w.mail) == 1

    def test_google_account_can_set_a_password(self, w):
        from uuid import uuid4

        from passlib.hash import pbkdf2_sha256

        from app.models.user import User

        with Session(w.engine) as s:  # created by "Continue with Google": a random password nobody knows
            s.add(User(uid=uuid4(), fullname="G User", email="g@example.com", password=pbkdf2_sha256.hash("random-unknown"), twoFA_secret="X"))
            s.commit()
        w.forgot("g@example.com")
        token = w.verify("g@example.com", w.code()).json()["reset_token"]
        assert w.reset(token, GOOD).status_code == 200 and w.login("g@example.com", GOOD) == 200

    def test_forgot_is_rate_limited(self, w):
        codes = [w.forgot(f"x{i}@example.com").status_code for i in range(7)]
        assert 429 in codes


class TestChangePassword:
    def test_signed_in_change(self, w):
        tok = w.signup()["token"]
        h = {"Authorization": f"Bearer {tok}"}
        body = lambda cur, new: {"current_password": cur, "new_password": new}  # noqa: E731
        assert w.c.post(f"{U}/password/change", json=body("Original1!", GOOD)).status_code == 401  # signed out
        assert w.c.post(f"{U}/password/change", json=body("Wrong1!xx", GOOD), headers=h).json()["code"] == "WRONG_PASSWORD"
        assert w.c.post(f"{U}/password/change", json=body("Original1!", "weak"), headers=h).json()["code"] == "WEAK_PASSWORD"
        assert w.c.post(f"{U}/password/change", json=body("Original1!", "Original1!"), headers=h).json()["code"] == "SAME_PASSWORD"
        assert w.c.post(f"{U}/password/change", json=body("Original1!", GOOD), headers=h).status_code == 200
        assert w.login("Ann.Lee@Example.com", GOOD) == 200 and w.login("Ann.Lee@Example.com", "Original1!") == 401


def test_policy_matches_the_signup_form():
    assert pr.POLICY.match("Original1!") and not pr.POLICY.match("original1!")
    assert datetime.now() < datetime.now() + pr.CODE_TTL
