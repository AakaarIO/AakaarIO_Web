# tests/test_workspace_roles.py
#
# Team access on a Maintenance project, end to end through the real API:
# invitations, the role ladder (viewer < developer < admin < owner), changes
# taking effect immediately, owner protection, and the invitation-hijack
# defect (QA round 2, BUG-015): an invitation must only be accepted by someone
# who proved they control the invited inbox — signing up with the address is
# not proof, because sign-up never verifies it.

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from uuid import uuid4

import pytest
from sqlmodel import Session, select

import app.api.user as user_routes
from app.api import userAPI
from app.core.jwt_utilities import generate_token
from app.models import get_session
from app.models.user import User
from app.sitehost.runtime import ctx
from tests.test_maintenance import M, w  # noqa: F401  (fixture)

U = "/api/v1/app/user/auth"


@pytest.fixture
def team(w, monkeypatch):  # noqa: F811
    """`w` plus the real sign-up / OTP routes on the same database, and a project owned by alice."""
    def sessions():
        with Session(ctx.engine) as s:
            yield s

    from starlette.middleware.sessions import SessionMiddleware

    w.app.add_middleware(SessionMiddleware, secret_key="test-session-key")
    w.app.include_router(userAPI)
    w.app.dependency_overrides[get_session] = sessions
    w.mail = []
    monkeypatch.setattr(user_routes, "send_email", lambda to, subject, body: w.mail.append({"to": to, "body": body}))
    r = w.post("/projects", {"name": "Shop", "url": "https://shop.example.com"})
    assert r.status_code == 201, r.text
    w.pid = r.json()["id"]
    return w


def invite(w, email, role, who="alice"):
    return w.post(f"/projects/{w.pid}/members", {"email": email, "role": role}, who=who)


def as_user(uid, email):
    return {"Authorization": "Bearer " + generate_token({"uid": uid, "email": email})}


def signup(w, email, password="Str0ng!pass"):
    r = w.c.post(f"{U}/signup", data={"fullname": "Someone", "email": email, "password": password})
    assert r.status_code == 200, r.text
    return r.json()


class TestInvitationHijack:
    def test_signing_up_with_an_invited_address_does_not_accept_the_invitation(self, team):
        assert invite(team, "newhire@corp.example.com", "admin").status_code == 200
        # anyone can register the address (sign-up never checks the inbox)…
        got = signup(team, "newhire@corp.example.com")
        h = {"Authorization": "Bearer " + got["token"]}
        r = team.c.get(f"{M}/projects/{team.pid}", headers=h)
        # …so that alone must not hand over an admin seat
        assert r.status_code == 403 and r.json()["error"]["code"] == "VERIFY_EMAIL", r.text
        members = team.get(f"/projects/{team.pid}/members").json()["members"]
        assert next(m for m in members if m["email"] == "newhire@corp.example.com")["joined"] is False
        # the project list shows a pending invitation only — no URL, health or incidents
        listed = team.c.get(f"{M}/portfolio", headers=h).json()["projects"]
        assert listed == [{"id": team.pid, "name": "Shop", "role": "admin", "invitation": True, "verify_email": "newhire@corp.example.com"}]

    def test_proving_the_inbox_accepts_it(self, team):
        invite(team, "newhire@corp.example.com", "developer")
        got = signup(team, "newhire@corp.example.com")
        assert team.c.post(f"{U}/send-otp", params={"email": "newhire@corp.example.com"}).status_code == 200
        code = team.mail[-1]["body"].split("OTP is ")[1][:6]
        assert team.c.post(f"{U}/verify-otp", params={"email": "newhire@corp.example.com", "code": code}).status_code == 200
        r = team.c.get(f"{M}/projects/{team.pid}", headers={"Authorization": "Bearer " + got["token"]})
        assert r.status_code == 200 and r.json()["role"] == "developer", r.text

    def test_a_seat_bound_to_one_account_is_not_reused_by_another(self, team):
        invite(team, "bob@example.com", "viewer")
        assert team.get(f"/projects/{team.pid}", who="bob").status_code in (200, 403)
        with Session(ctx.engine) as s:  # bob's seat bound to bob's account (as after a verified accept)
            from app.maintenance.models import MaintMember
            m = s.exec(select(MaintMember).where(MaintMember.email == "bob@example.com")).one()
            m.uid = team.users["bob"]["uid"]
            s.add(m)
            s.commit()
        # a different account presenting the same email (e.g. re-registered after deletion) gets nothing
        r = team.c.get(f"{M}/projects/{team.pid}", headers=as_user(str(uuid4()), "bob@example.com"))
        assert r.status_code == 404


def accept(team, who):
    """Bind `who`'s invitation the way a verified sign-in does."""
    with Session(ctx.engine) as s:
        from app.maintenance.models import MaintMember
        m = s.exec(select(MaintMember).where(MaintMember.email == f"{who}@example.com")).one()
        m.uid = team.users[who]["uid"]
        s.add(m)
        s.commit()


class TestRoleLadder:
    def test_each_role_can_do_exactly_its_share(self, team):
        for who, role in (("bob", "viewer"), ("carol", "developer"), ("dave", "admin")):
            assert invite(team, f"{who}@example.com", role).status_code == 200
            accept(team, who)
        pid = team.pid
        # viewer: read only
        assert team.get(f"/projects/{pid}", who="bob").status_code == 200
        assert team.post(f"/projects/{pid}/components", {"kind": "uptime", "name": "Home", "config": {"url": "https://shop.example.com"}}, who="bob").status_code == 403
        assert invite(team, "x@example.com", "viewer", who="bob").status_code == 403
        # developer: components yes, members / policies no
        assert team.post(f"/projects/{pid}/components", {"kind": "uptime", "name": "Home", "config": {"url": "https://shop.example.com"}}, who="carol").status_code in (200, 201)
        assert invite(team, "x@example.com", "viewer", who="carol").status_code == 403
        # admin: members yes, but never above itself, and never the owner
        assert invite(team, "x@example.com", "developer", who="dave").status_code == 200
        assert invite(team, "y@example.com", "owner", who="dave").status_code == 422  # not an invitable role
        assert invite(team, "alice@example.com", "viewer", who="dave").status_code == 403
        owner = next(m for m in team.get(f"/projects/{pid}/members").json()["members"] if m["role"] == "owner")
        assert team.delete(f"/projects/{pid}/members/{owner['id']}", who="dave").status_code == 403
        # nobody but the owner deletes the project
        assert team.delete(f"/projects/{pid}", who="dave").status_code in (403, 405)

    def test_outsiders_see_404_not_403(self, team):
        r = team.c.get(f"{M}/projects/{team.pid}", headers=as_user(str(uuid4()), "stranger@example.com"))
        assert r.status_code == 404

    def test_demotion_and_removal_apply_on_the_next_request(self, team):
        invite(team, "dave@example.com", "admin")
        accept(team, "dave")
        assert invite(team, "x@example.com", "viewer", who="dave").status_code == 200
        invite(team, "dave@example.com", "viewer")  # alice demotes dave
        assert invite(team, "z@example.com", "viewer", who="dave").status_code == 403
        dave = next(m for m in team.get(f"/projects/{team.pid}/members").json()["members"] if m["email"] == "dave@example.com")
        assert team.delete(f"/projects/{team.pid}/members/{dave['id']}").status_code == 200
        assert team.get(f"/projects/{team.pid}", who="dave").status_code == 404

    def test_simultaneous_invites_of_one_address_make_one_seat_and_no_errors(self, team):
        with ThreadPoolExecutor(8) as pool:
            codes = list(pool.map(lambda _: invite(team, "rush@example.com", "viewer").status_code, range(8)))
        assert set(codes) == {200}, codes
        members = team.get(f"/projects/{team.pid}/members").json()["members"]
        assert sum(m["email"] == "rush@example.com" for m in members) == 1


def test_sign_up_alone_leaves_the_address_unproven(team):
    signup(team, "plain@example.com")
    with Session(ctx.engine) as s:
        assert s.exec(select(User).where(User.email == "plain@example.com")).one().email_verified is False


def test_google_sign_in_locks_out_a_password_someone_else_pre_registered(team, monkeypatch):
    """BUG-018: an attacker registers victim@gmail.com with a password; the real
    owner later uses "Continue with Google" and lands in that account. The
    attacker's password must stop working at that moment."""
    from app.core import google_oauth

    signup(team, "victim@gmail.example.com", password="Attacker1!pw")
    monkeypatch.setattr(google_oauth, "is_configured", lambda: True)
    monkeypatch.setattr(google_oauth, "check_state", lambda *a, **k: None)

    async def profile(code):
        return {"email": "victim@gmail.example.com", "name": "Real Owner"}

    monkeypatch.setattr(google_oauth, "fetch_profile", profile)
    r = team.c.get(f"{U}/google/callback", params={"code": "c", "state": "s"}, follow_redirects=False)
    assert r.status_code == 302 and "#token=" in r.headers["location"], r.headers.get("location")
    login = team.c.post(f"{U}/login", data={"email": "victim@gmail.example.com", "password": "Attacker1!pw"})
    assert login.status_code == 401
    with Session(ctx.engine) as s:
        assert s.exec(select(User).where(User.email == "victim@gmail.example.com")).one().email_verified is True


def test_an_emailed_code_dies_after_five_wrong_guesses(team):
    """BUG-019: the inbox code now unlocks invitation seats, so guessing it
    must not be open-ended (the only limit was 5/minute per IP)."""
    from app.core.config import limiter

    signup(team, "guess@example.com")
    assert team.c.post(f"{U}/send-otp", params={"email": "guess@example.com"}).status_code == 200
    code = team.mail[-1]["body"].split("OTP is ")[1][:6]
    wrong = f"{(int(code) + 1) % 1000000:06d}"
    for _ in range(5):
        limiter.reset()  # a different IP each time, as a distributed guesser would be
        assert team.c.post(f"{U}/verify-otp", params={"email": "guess@example.com", "code": wrong}).status_code == 400
    limiter.reset()
    r = team.c.post(f"{U}/verify-otp", params={"email": "guess@example.com", "code": code})
    assert r.status_code == 400 and "new code" in r.text.lower(), r.text
    with Session(ctx.engine) as s:
        assert s.exec(select(User).where(User.email == "guess@example.com")).one().email_verified is False


def test_existing_user_tables_get_the_new_columns(tmp_path):
    """Databases made before this round: the columns are added, old rows read as unverified."""
    from sqlalchemy import create_engine, inspect, text

    from app.models import migrate_user_columns

    eng = create_engine(f"sqlite:///{tmp_path / 'old.db'}")
    with eng.begin() as c:
        c.execute(text('CREATE TABLE "user" (uid CHAR(32), fullname VARCHAR, email VARCHAR PRIMARY KEY, password VARCHAR, credits INTEGER)'))
        c.execute(text("INSERT INTO \"user\" VALUES ('a', 'Old', 'old@example.com', 'x', 1)"))
    assert migrate_user_columns(eng) == ["email_verified", "otp_attempts", "token_version", "twofa_confirmed"]
    assert migrate_user_columns(eng) == []  # idempotent
    cols = {c["name"] for c in inspect(eng).get_columns("user")}
    assert {"email_verified", "otp_attempts", "token_version", "twofa_confirmed"} <= cols
    with eng.connect() as c:
        assert c.execute(text('SELECT email_verified, otp_attempts FROM "user"')).one() == (0, 0)
