# tests/test_signin_hardening.py
#
# Sign-in that doesn't leak who has an account, 2FA that is only asked of
# people who turned it on, sessions that can be revoked, and model-backed
# routes that can't be used to spend AakaarIO's AI budget anonymously.
from __future__ import annotations

import pyotp
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from slowapi.errors import RateLimitExceeded
from sqlmodel import Session, select
from starlette.middleware.sessions import SessionMiddleware

import app.api.blueprint as blueprint_routes
from app.api import userAPI
from app.api.design import designAPI
from app.api.blueprint import blueprintAPI
from app.core import google_oauth
from app.core.config import limiter, rate_limit_handler
from app.core.jwt_utilities import generate_token, verify_token
from app.models import get_session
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

    def test_verify_otp_does_not_say_whether_the_account_exists(self, w):
        r = w.c.post(f"{U}/verify-otp", params={"email": "nobody@example.com", "code": "123456"})
        assert r.status_code == 400 and r.json()["detail"] == "Invalid OTP"


class TestTwoFactor:
    def test_new_accounts_sign_in_without_a_code(self, w):
        w.signup()
        assert not user(w).is_2FA_enabled
        assert login(w, STORED, "Original1!").status_code == 200

    def enrol(self, w):
        out = w.signup()
        h = auth(out["token"])
        assert w.c.get(f"{U}/2fa/{out['uid']}", headers=h).status_code == 200
        totp = pyotp.TOTP(user(w).twoFA_secret)
        assert not user(w).is_2FA_enabled  # showing the QR code alone changes nothing
        r = w.c.post(f"{U}/2fa/{out['uid']}", json={"code": totp.now()}, headers=h)
        assert r.status_code == 200 and user(w).is_2FA_enabled
        return out, h, totp

    def test_once_enrolled_sign_in_asks_for_the_code_and_checks_it(self, w):
        _, _, totp = self.enrol(w)
        assert login(w, STORED, "Original1!").json()["code"] == "2fa_required"
        assert login(w, STORED, "Original1!", code="000000").json()["code"] == "2fa_invalid"
        assert login(w, STORED, "Original1!", code=totp.now()).status_code == 200

    def test_a_wrong_password_never_reveals_that_2fa_is_on(self, w):
        self.enrol(w)
        assert login(w, STORED, "Wrong-pass1!").json()["code"] == "invalid_credentials"

    def test_turning_it_off_needs_a_current_code(self, w):
        out, h, totp = self.enrol(w)
        assert w.c.request("DELETE", f"{U}/2fa/{out['uid']}", json={"code": "000000"}, headers=h).status_code == 401
        assert w.c.request("DELETE", f"{U}/2fa/{out['uid']}", json={"code": totp.now()}, headers=h).status_code == 200
        assert login(w, STORED, "Original1!").status_code == 200

    def test_google_sign_in_is_refused_for_2fa_accounts(self, w, monkeypatch):
        self.enrol(w)
        app = FastAPI()
        app.state.limiter = limiter
        app.add_middleware(SessionMiddleware, secret_key="t")
        app.include_router(userAPI)

        def sessions():
            with Session(w.engine) as s:
                yield s

        app.dependency_overrides[get_session] = sessions
        monkeypatch.setattr(google_oauth, "check_state", lambda *_: None)

        async def profile(_code):
            return {"email": STORED, "name": "Ann Lee"}

        monkeypatch.setattr(google_oauth, "fetch_profile", profile)
        r = TestClient(app).get(f"{U}/google/callback", params={"code": "c", "state": "s"}, follow_redirects=False)
        assert r.status_code == 302 and "error=google_2fa" in r.headers["location"] and "token=" not in r.headers["location"]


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

    def test_a_deleted_account_s_token_stops_working(self, w):
        t = w.signup()["token"]
        with Session(w.engine) as s:
            s.delete(s.exec(select(User).where(User.email == STORED)).one())
            s.commit()
        assert verify_token(t) is None


class TestModelSpend:
    @pytest.fixture
    def c(self, monkeypatch):
        app = FastAPI()
        app.state.limiter = limiter
        app.add_exception_handler(RateLimitExceeded, rate_limit_handler)
        app.include_router(designAPI)
        app.include_router(blueprintAPI)
        limiter.reset()
        calls = []

        def fake_build(*a, **k):
            calls.append(1)
            raise RuntimeError("stub: no model in tests")

        monkeypatch.setattr(blueprint_routes, "build_blueprint", fake_build)
        yield TestClient(app, raise_server_exceptions=False), calls
        limiter.reset()

    def test_generators_need_a_signed_in_user(self, c):
        client, _ = c
        for path in ("/api/v1/app/design/generate-ui", "/api/v1/app/design/generate-ui/jsx", "/api/v1/app/design/generate-ui/stream"):
            assert client.post(path, json={"prompt": "x", "description": "x", "niche": "saas"}).status_code == 401, path

    def test_guests_get_a_few_blueprints_then_wait(self, c):
        client, calls = c
        codes = [client.post("/api/v1/app/blueprint/generate", json={"description": "a CRM for dentists"}).status_code for _ in range(7)]
        assert codes[-1] == 429 and len(calls) == 5  # the model was never reached past the limit

    def test_signed_in_users_get_their_own_larger_allowance(self, c):
        client, calls = c
        h = auth(generate_token({"uid": "u-1", "email": "a@b.co"}))
        for _ in range(7):
            client.post("/api/v1/app/blueprint/generate", json={"description": "a CRM for dentists"}, headers=h)
        assert len(calls) == 7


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
