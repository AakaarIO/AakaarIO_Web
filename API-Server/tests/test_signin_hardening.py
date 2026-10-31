# tests/test_signin_hardening.py
#
# Sign-in that doesn't leak who has an account, sessions that can be revoked,
# and one password rule for sign-up, reset and change. (2FA and the AI guard
# have their own tests: test_security_review*.py, test_ai_guard_and_config.py.)
from __future__ import annotations

import pytest
from sqlmodel import Session, select

from app.core.jwt_utilities import verify_token
from app.models.user import User
from tests.test_password_reset import GOOD, STORED, U, World


@pytest.fixture
def w(tmp_path, monkeypatch):
    return World(tmp_path, monkeypatch)


def login(w, email, password, code=None):
    data = {"email": email, "password": password, **({"code": code} if code else {})}
    return w.c.post(f"{U}/login", data=data)


def user(w) -> User:
    with Session(w.engine) as s:
        return s.exec(select(User).where(User.email == STORED)).one()


def auth(token):
    return {"Authorization": f"Bearer {token}"}


class TestNoAccountProbing:
    def test_unknown_email_and_wrong_password_get_the_same_answer(self, w):
        w.signup()
        a, b = login(w, "nobody@example.com", "Original1!"), login(w, STORED, "Wrong-pass1!")
        assert a.status_code == b.status_code == 401
        assert a.json() == b.json()

    def test_send_otp_answers_the_same_for_unknown_emails_and_sends_nothing(self, w):
        r = w.c.post(f"{U}/send-otp", params={"email": "nobody@example.com"})
        assert r.status_code == 200 and w.mail == []


class TestRevocableSessions:
    def test_changing_the_password_signs_other_devices_out(self, w):
        old = w.signup()["token"]
        r = w.c.post(f"{U}/password/change", json={"current_password": "Original1!", "new_password": GOOD}, headers=auth(old))
        assert r.status_code == 200
        assert verify_token(old) is None
        assert verify_token(r.json()["token"]) is not None  # this device carries on

    def test_resetting_the_password_signs_everyone_out(self, w):
        old = w.signup()["token"]
        w.forgot(STORED)
        token = w.verify(STORED, w.code()).json()["reset_token"]
        assert w.reset(token, GOOD).status_code == 200
        assert verify_token(old) is None

    def test_sign_out_everywhere(self, w):
        a = w.signup()["token"]
        b = login(w, STORED, "Original1!").json()["token"]
        assert w.c.post(f"{U}/logout-all", headers=auth(a)).status_code == 200
        assert verify_token(a) is None and verify_token(b) is None
        assert w.c.post(f"{U}/logout-all", headers=auth(b)).status_code == 401



class TestPasswordRule:
    @pytest.mark.parametrize("pw", ["Hash#tag99", "Dash-ed-1A", "Under_s1Core", "Dot.ted1A"])
    def test_any_symbol_counts(self, w, pw):
        r = w.c.post(f"{U}/signup", data={"fullname": "Ann", "email": "ann@example.com", "password": pw})
        assert r.status_code == 200, r.text

    @pytest.mark.parametrize("pw", ["short1A!", "alllower1!", "NoNumber!!", "NoSymbol12"])
    def test_sign_up_enforces_the_same_rule_as_reset(self, w, pw):
        r = w.c.post(f"{U}/signup", data={"fullname": "Ann", "email": "ann@example.com", "password": pw})
        if pw == "short1A!":  # exactly 8 characters with every class is allowed
            assert r.status_code == 200
        else:
            assert r.status_code == 422 and r.json()["code"] == "WEAK_PASSWORD"
