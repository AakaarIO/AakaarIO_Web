"""Login, signup, OTP, password reset, 2FA, token revocation."""
import uuid

import pyotp
from sqlmodel import Session, select

from app.core.auth import hash_otp
from app.core.jwt_utilities import generate_token
from app.models import engine
from app.models.integration import IntegrationOutbox
from app.models.user import User

LOGIN = "/api/v1/app/user/auth/login"
ME = "/api/v1/app/user/auth/me"


def _user(email: str) -> User:
    with Session(engine) as s:
        return s.get(User, email)


def test_login_works_without_remember_me(client, user):
    # The UI never sent remember_me and the form required it: every login was a 422.
    r = client.post(LOGIN, data={"email": user["email"], "password": user["password"]})
    assert r.status_code == 200, r.text
    assert r.json()["token"]


def test_login_is_case_insensitive_on_email(client, user):
    r = client.post(LOGIN, data={"email": user["email"].upper(), "password": user["password"]})
    assert r.status_code == 200


def test_unknown_email_and_wrong_password_are_indistinguishable(client, user):
    unknown = client.post(LOGIN, data={"email": "nobody@example.com", "password": "whatever1"})
    wrong = client.post(LOGIN, data={"email": user["email"], "password": "wrongpass1"})
    assert unknown.status_code == wrong.status_code == 401
    assert unknown.json() == wrong.json()


def test_account_locks_after_repeated_failures(client, make_user):
    u = make_user()
    for _ in range(10):
        client.post(LOGIN, data={"email": u["email"], "password": "wrongpass1"})
    locked = client.post(LOGIN, data={"email": u["email"], "password": u["password"]})
    assert locked.status_code == 429


def test_weak_password_rejected_at_signup(client):
    r = client.post("/api/v1/app/user/auth/signup",
                    data={"fullname": "W", "email": "weak@example.com", "password": "short"})
    assert r.status_code == 422


def test_duplicate_signup_does_not_leak_driver_errors(client, user):
    r = client.post("/api/v1/app/user/auth/signup",
                    data={"fullname": "Dup", "email": user["email"], "password": "correcthorse9"})
    assert r.status_code == 409
    assert "IntegrityError" not in r.text and "UNIQUE" not in r.text


def test_signup_emits_user_registered_in_same_transaction(client):
    email = f"lead-{uuid.uuid4().hex[:8]}@example.com"
    client.post("/api/v1/app/user/auth/signup",
                data={"fullname": "Lead", "email": email, "password": "correcthorse1"})
    with Session(engine) as s:
        rows = s.exec(select(IntegrationOutbox).where(IntegrationOutbox.event_type == "user.registered")).all()
    payloads = [r.envelope for r in rows if r.envelope["payload"].get("email") == email]
    assert payloads, "IP-01 event missing"
    env = payloads[0]
    assert "password" not in env["payload"]
    assert env["event_id"] and env["schema_version"] == 1 and env["tenant_key"]


def test_forged_and_wrong_issuer_tokens_rejected(client, user):
    import jwt

    bad = jwt.encode({"uid": user["uid"], "iss": "someone-else", "iat": 0, "exp": 9999999999}, "x", "HS256")
    assert client.get(ME, headers={"Authorization": f"Bearer {bad}"}).status_code == 401
    assert client.get(ME, headers={"Authorization": "Bearer nope"}).status_code == 401


def test_password_change_revokes_old_tokens(client, make_user):
    u = make_user()
    old = u["headers"]
    assert client.get(ME, headers=old).status_code == 200
    r = client.post("/api/v1/app/user/auth/change-password", headers=old,
                    json={"current_password": u["password"], "new_password": "brandnewpass2"})
    assert r.status_code == 200
    assert client.get(ME, headers=old).status_code == 401
    assert client.get(ME, headers={"Authorization": f"Bearer {r.json()['token']}"}).status_code == 200


def test_logout_all_revokes(client, make_user):
    u = make_user()
    assert client.post("/api/v1/app/user/auth/logout-all", headers=u["headers"]).status_code == 200
    assert client.get(ME, headers=u["headers"]).status_code == 401


def test_otp_request_does_not_enumerate_accounts(client, user):
    known = client.post("/api/v1/app/user/auth/send-otp", json={"email": user["email"]})
    unknown = client.post("/api/v1/app/user/auth/send-otp", json={"email": "ghost@example.com"})
    assert known.status_code == unknown.status_code == 200
    assert known.json() == unknown.json()
    stored = _user(user["email"]).verification_code
    assert stored and len(stored) == 64, "OTP must be stored hashed"


def _set_code(email: str, code: str, purpose: str):
    from datetime import datetime, timedelta, timezone

    with Session(engine) as s:
        u = s.get(User, email)
        u.verification_code = hash_otp(code)
        u.code_expires_at = datetime.now(timezone.utc) + timedelta(minutes=10)
        u.code_purpose = purpose
        u.code_attempts = 0
        s.add(u)
        s.commit()


def test_password_reset_flow_and_code_is_single_use(client, make_user):
    u = make_user()
    _set_code(u["email"], "123456", "reset_password")
    r = client.post("/api/v1/app/user/auth/reset-password",
                    json={"email": u["email"], "code": "123456", "new_password": "resetpass77"})
    assert r.status_code == 200, r.text
    assert client.post(LOGIN, data={"email": u["email"], "password": "resetpass77"}).status_code == 200
    again = client.post("/api/v1/app/user/auth/reset-password",
                        json={"email": u["email"], "code": "123456", "new_password": "resetpass88"})
    assert again.status_code == 400
    assert client.get(ME, headers=u["headers"]).status_code == 401  # old sessions revoked


def test_verification_code_cannot_reset_password(client, make_user):
    u = make_user()
    _set_code(u["email"], "222222", "verify_email")
    r = client.post("/api/v1/app/user/auth/reset-password",
                    json={"email": u["email"], "code": "222222", "new_password": "resetpass77"})
    assert r.status_code == 400


def test_otp_is_burned_after_too_many_guesses(client, make_user):
    u = make_user()
    _set_code(u["email"], "654321", "verify_email")
    for guess in ("000001", "000002", "000003", "000004", "000005"):
        client.post("/api/v1/app/user/auth/verify-otp", json={"email": u["email"], "code": guess})
    r = client.post("/api/v1/app/user/auth/verify-otp", json={"email": u["email"], "code": "654321"})
    assert r.status_code == 400


def test_2fa_enrol_then_login_requires_code(client, make_user):
    u = make_user()
    uid = u["uid"]
    assert client.get(f"/api/v1/app/user/auth/2fa/{uid}", headers=u["headers"]).status_code == 200
    secret = _user(u["email"]).twoFA_secret
    code = pyotp.TOTP(secret).now()
    assert client.post(f"/api/v1/app/user/auth/2fa/{uid}", headers=u["headers"],
                       json={"code": code}).status_code == 200
    assert _user(u["email"]).is_2FA_enabled

    no_code = client.post(LOGIN, data={"email": u["email"], "password": u["password"]})
    assert no_code.status_code == 401 and no_code.json().get("requires_2fa")
    bad = client.post(LOGIN, data={"email": u["email"], "password": u["password"], "totp_code": "000000"})
    assert bad.status_code == 401
    good = client.post(LOGIN, data={"email": u["email"], "password": u["password"],
                                    "totp_code": pyotp.TOTP(secret).now()})
    assert good.status_code == 200
    # Re-enrolment would re-expose the seed to whoever holds a session.
    assert client.get(f"/api/v1/app/user/auth/2fa/{uid}", headers=u["headers"]).status_code == 409


def test_secret_key_never_literal_none():
    from app.core import config

    assert config.SECRET_KEY not in ("None", "", "SERVER-SECRET-KEY")


def test_deleted_account_emits_erasure_event(client, make_user):
    u = make_user()
    r = client.request("DELETE", "/api/v1/app/user/auth/account", headers=u["headers"],
                       json={"current_password": u["password"], "new_password": u["password"]})
    assert r.status_code == 200
    with Session(engine) as s:
        rows = s.exec(select(IntegrationOutbox).where(IntegrationOutbox.event_type == "user.deleted")).all()
    assert any(r.tenant_key == u["uid"] for r in rows)
    assert client.get(ME, headers=u["headers"]).status_code == 401


def test_token_for_deleted_user_is_rejected(client):
    t = generate_token({"uid": str(uuid.uuid4()), "email": "x@example.com"})
    assert client.get(ME, headers={"Authorization": f"Bearer {t}"}).status_code == 401
