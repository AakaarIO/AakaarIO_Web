"""Sign-in hardening (security review F8, F16, F17).

F8  tokens are revocable: a password change, a reset or "sign out everywhere"
    ends every earlier session; a confirmed 2FA is required at sign-in.
F16 unknown emails get the same answers as known ones.
F17 emailed codes come from a CSPRNG.
"""
from __future__ import annotations

import pyotp
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from slowapi.errors import RateLimitExceeded
from sqlmodel import Session, SQLModel, create_engine

import app.api.user as user_api
import app.core.jwt_utilities as jwt_util
import app.models as models
from app.api import userAPI
from app.core.config import limiter, rate_limit_handler
from app.core.deps import require_user
from app.models.user import User
from app.core.totp_secret import PREFIX, reveal

PASSWORD = "Correct@horse1!"
NEW_PASSWORD = "Battery@staple2!"
P = "/api/v1/app/user"


@pytest.fixture
def c(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'u.db'}", connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine)
    monkeypatch.setattr(models, "engine", engine)
    monkeypatch.setattr(jwt_util, "_schema_checked", True)
    sent = []
    monkeypatch.setattr(user_api, "send_email", lambda to, subject, text: sent.append((to, text)))
    limiter.reset()
    app = FastAPI()
    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, rate_limit_handler)
    app.include_router(userAPI)
    from starlette.middleware.sessions import SessionMiddleware
    app.add_middleware(SessionMiddleware, secret_key="test-session")

    def sessions():
        with Session(engine) as s:
            yield s

    app.dependency_overrides[models.get_session] = sessions

    @app.get("/whoami")
    def whoami(request: __import__("fastapi").Request):
        return require_user(request)

    client = TestClient(app)
    client.engine, client.sent = engine, sent
    r = client.post(f"{P}/auth/signup", data={"fullname": "Ann", "email": "ann@example.com", "password": PASSWORD})
    assert r.status_code == 200, r.text
    client.uid = r.json()["uid"]
    yield client
    engine.dispose()


def login(c, password=PASSWORD, **extra):
    limiter.reset()
    return c.post(f"{P}/auth/login", data={"email": "ann@example.com", "password": password, **extra})


def hdr(token):
    return {"Authorization": f"Bearer {token}"}


def test_password_change_signs_out_every_other_session(c):
    old = login(c).json()["token"]
    other = login(c).json()["token"]
    assert c.get("/whoami", headers=hdr(other)).status_code == 200
    r = c.post(f"{P}/auth/password/change", json={"current_password": PASSWORD, "new_password": NEW_PASSWORD}, headers=hdr(old))
    assert r.status_code == 200, r.text
    assert c.get("/whoami", headers=hdr(other)).status_code == 401
    assert c.get("/whoami", headers=hdr(old)).status_code == 401
    assert c.get("/whoami", headers=hdr(r.json()["token"])).status_code == 200   # the session that changed it carries on


def test_sign_out_everywhere(c):
    t1, t2 = login(c).json()["token"], login(c).json()["token"]
    assert c.post(f"{P}/auth/logout-all", headers=hdr(t1)).status_code == 200
    assert c.get("/whoami", headers=hdr(t1)).status_code == 401
    assert c.get("/whoami", headers=hdr(t2)).status_code == 401
    assert c.get("/whoami", headers=hdr(login(c).json()["token"])).status_code == 200


def test_confirmed_2fa_is_required_at_sign_in(c):
    token = login(c).json()["token"]
    with Session(c.engine) as s:
        secret = reveal(s.get(User, "ann@example.com").twoFA_secret)
    # Before confirming, a password is enough (2FA isn't switched on yet).
    assert login(c).status_code == 200
    assert c.post(f"{P}/auth/2fa/{c.uid}", json={"code": pyotp.TOTP(secret).now()}, headers=hdr(token)).status_code == 200

    r = login(c)
    assert r.status_code == 401 and r.json()["code"] == "TOTP_REQUIRED" and "token" not in r.json()
    assert login(c, totp="000000").json().get("code") == "TOTP_INVALID"
    assert login(c, totp=pyotp.TOTP(secret).now()).status_code == 200


def test_the_2fa_secret_is_never_shown_once_it_is_on(c):
    token = login(c).json()["token"]
    url = f"{P}/auth/2fa/{c.uid}"

    def secret():
        with Session(c.engine) as s:
            return reveal(s.get(User, "ann@example.com").twoFA_secret)

    before = secret()
    assert c.get(url, headers=hdr(token)).json()["data"].startswith("data:image/png")
    assert secret() != before  # a fresh one each time it's shown
    code = pyotp.TOTP(secret()).now()
    assert c.post(url, json={"code": f"{code[:3]} {code[3:]}"}, headers=hdr(token)).status_code == 200
    on = secret()
    r = c.get(url, headers=hdr(token))
    assert r.status_code == 409 and r.json()["code"] == "TWOFA_ON" and "data" not in r.json()
    assert secret() == on  # and asking again doesn't break the phone that's set up


def test_the_2fa_secret_is_encrypted_at_rest(c):
    token = login(c).json()["token"]
    c.get(f"{P}/auth/2fa/{c.uid}", headers=hdr(token))
    with Session(c.engine) as s:
        stored = s.get(User, "ann@example.com").twoFA_secret
    plain = reveal(stored)
    assert stored.startswith(PREFIX) and plain not in stored and len(plain) == 32


def _google_sign_in(c, monkeypatch):
    """Run the Google callback with Google itself faked out."""
    from urllib.parse import parse_qs, urlparse
    import app.core.google_oauth as g

    async def profile(code):
        return {"email": "ann@example.com", "name": "Ann"}

    monkeypatch.setattr(g, "check_state", lambda session, state: None)
    monkeypatch.setattr(g, "fetch_profile", profile)
    limiter.reset()
    r = c.get(f"{P}/auth/google/callback?code=x&state=y", follow_redirects=False)
    assert r.status_code == 302, r.text
    return {k: v[0] for k, v in parse_qs(urlparse(r.headers["location"]).fragment).items()}


def test_google_sign_in_asks_for_2fa_once_confirmed(c, monkeypatch):
    # Without 2FA on, Google signs straight in.
    first = _google_sign_in(c, monkeypatch)
    assert "token" in first and "twofa" not in first
    token = first["token"]
    with Session(c.engine) as s:
        secret = reveal(s.get(User, "ann@example.com").twoFA_secret)
    assert c.post(f"{P}/auth/2fa/{c.uid}", json={"code": pyotp.TOTP(secret).now()}, headers=hdr(token)).status_code == 200

    # With 2FA confirmed, Google only gives a ticket, and the ticket is no session.
    frag = _google_sign_in(c, monkeypatch)
    assert "token" not in frag and frag.get("twofa")
    ticket = frag["twofa"]
    assert c.get("/whoami", headers=hdr(ticket)).status_code == 401

    limiter.reset()
    bad = c.post(f"{P}/auth/google/2fa", json={"ticket": ticket, "totp": "000000"})
    assert bad.status_code == 401 and bad.json()["code"] == "TOTP_INVALID"
    assert c.post(f"{P}/auth/google/2fa", json={"ticket": "x" * 40, "totp": "123456"}).json()["code"] == "TICKET_INVALID"
    ok = c.post(f"{P}/auth/google/2fa", json={"ticket": ticket, "totp": pyotp.TOTP(secret).now()})
    assert ok.status_code == 200, ok.text
    assert c.get("/whoami", headers=hdr(ok.json()["token"])).status_code == 200

    # "Sign out everywhere" also kills tickets still waiting for a code.
    ticket2 = _google_sign_in(c, monkeypatch)["twofa"]
    assert c.post(f"{P}/auth/logout-all", headers=hdr(ok.json()["token"])).status_code == 200
    limiter.reset()
    late = c.post(f"{P}/auth/google/2fa", json={"ticket": ticket2, "totp": pyotp.TOTP(secret).now()})
    assert late.json()["code"] == "TICKET_INVALID"


def test_login_does_not_reveal_which_emails_exist(c):
    limiter.reset()
    unknown = c.post(f"{P}/auth/login", data={"email": "nobody@example.com", "password": PASSWORD})
    wrong = login(c, password="Wrong-pass9!")
    assert unknown.status_code == wrong.status_code == 401
    assert unknown.json() == wrong.json()


def test_otp_endpoints_do_not_reveal_which_emails_exist(c):
    limiter.reset()
    known = c.post(f"{P}/auth/send-otp", params={"email": "ann@example.com"})
    unknown = c.post(f"{P}/auth/send-otp", params={"email": "nobody@example.com"})
    again = c.post(f"{P}/auth/send-otp", params={"email": "ann@example.com"})   # inside the resend cooldown
    assert known.status_code == unknown.status_code == again.status_code == 200
    assert known.json() == unknown.json() == again.json()
    assert len(c.sent) == 1                                                      # only the real, un-throttled one
    limiter.reset()
    v_unknown = c.post(f"{P}/auth/verify-otp", params={"email": "nobody@example.com", "code": "123456"})
    v_wrong = c.post(f"{P}/auth/verify-otp", params={"email": "ann@example.com", "code": "000000" if "000000" not in c.sent[0][1] else "111111"})
    assert v_unknown.status_code == v_wrong.status_code == 400
    assert v_unknown.json() == v_wrong.json()


def test_emailed_codes_use_the_os_csprng(c, monkeypatch):
    calls = []
    monkeypatch.setattr(user_api, "randbelow", lambda n: calls.append(n) or 42)
    limiter.reset()
    c.post(f"{P}/auth/send-otp", params={"email": "ann@example.com"})
    assert calls == [1_000_000] and "000042" in c.sent[-1][1]
