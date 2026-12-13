"""ORION (CRM) bridge: who may open the CRM (price book + contract add-on), and the
single sign-on hand-off token — short-lived, single-use id, audience-bound,
verifiable with the public key only, carried in the URL fragment."""
from __future__ import annotations

from uuid import UUID, uuid4

import jwt
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from slowapi.errors import RateLimitExceeded
from sqlmodel import Session, SQLModel, create_engine

import app.api.orion as orion_api
from app.billing import models as m
from app.billing import service
from app.core import sso
from app.core.config import limiter, rate_limit_handler
from app.core.jwt_utilities import generate_token
from app.maintenance.models import MaintProject
from app.models import get_session
from app.models.user import User
from app.sitehost.models import DeployTarget

P = "/api/v1/app/orion"
EMAIL = "ann@example.com"


@pytest.fixture
def c(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'a.db'}", connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine)
    monkeypatch.setattr(service, "engine", engine)
    monkeypatch.setattr(orion_api, "ORION_WEB_URL", "https://aakaar.example/crm")
    monkeypatch.setattr(orion_api, "_crm_reachable", lambda: True)
    limiter.reset()
    app = FastAPI()
    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, rate_limit_handler)
    orion_api.install(app)

    def sessions():
        with Session(engine) as s:
            yield s

    app.dependency_overrides[get_session] = sessions
    client = TestClient(app)
    client.engine = engine
    client.uid = str(uuid4())
    client.hdrs = {"Authorization": "Bearer " + generate_token({"uid": client.uid, "email": EMAIL})}
    yield client
    engine.dispose()


@pytest.fixture
def public_key(monkeypatch):
    priv, pub = sso.generate_keypair()
    monkeypatch.setattr(sso, "ORION_SSO_PRIVATE_KEY", priv)
    return pub


def set_account(uid, plan, status="active"):
    service.account(uid)
    with service.session() as s:
        acc = s.get(m.BillingAccount, uid)
        acc.plan_id, acc.status = plan, status
        s.add(acc)
        s.commit()


def token_of(r):
    url = r.json()["redirect"]
    assert url.startswith("https://aakaar.example/crm/sso#token="), "the token travels in the fragment, never the query"
    return url.split("#token=", 1)[1]


class TestAccess:
    def test_signed_out_is_refused(self, c):
        assert c.get(f"{P}/status").status_code == 401
        assert c.post(f"{P}/sso").status_code == 401

    @pytest.mark.parametrize("plan", ["start", "starter", "builder", "pro"])
    def test_plans_without_the_crm_must_upgrade(self, c, public_key, plan):
        set_account(c.uid, plan)
        st = c.get(f"{P}/status", headers=c.hdrs).json()
        assert st["upgradeRequired"] and not st["available"] and st["orionPlan"] is None
        r = c.post(f"{P}/sso", headers=c.hdrs)
        assert r.status_code == 402 and r.json()["code"] == "UPGRADE_REQUIRED"

    @pytest.mark.parametrize("plan", ["enterprise", "ecosystem"])
    def test_enterprise_and_ecosystem_get_orion_pro(self, c, public_key, plan):
        set_account(c.uid, plan)
        st = c.get(f"{P}/status", headers=c.hdrs).json()
        assert st["available"] and st["orionPlan"] == "orion_pro"
        claims = jwt.decode(token_of(c.post(f"{P}/sso", headers=c.hdrs)), public_key, algorithms=["EdDSA"], audience="orion", issuer="aakaario")
        assert claims["plan"] == "orion_pro" and claims["ent"]["automation"] is True

    def test_max_includes_orion_basic(self, c, public_key):
        set_account(c.uid, "max")
        claims = jwt.decode(token_of(c.post(f"{P}/sso", headers=c.hdrs)), public_key, algorithms=["EdDSA"], audience="orion", issuer="aakaario")
        assert claims["plan"] == "orion_basic" and claims["ent"]["plan"] == "orion_basic"

    @pytest.mark.parametrize("status", ["read_only", "suspended"])
    def test_a_frozen_account_cannot_open_it(self, c, public_key, status):
        set_account(c.uid, "enterprise", status)
        assert c.post(f"{P}/sso", headers=c.hdrs).status_code == 402

    def test_an_invited_person_needs_no_plan_and_gets_no_access_from_the_token(self, c, public_key):
        set_account(c.uid, "start")
        claims = jwt.decode(token_of(c.post(f"{P}/sso?member=true", headers=c.hdrs)), public_key, algorithms=["EdDSA"], audience="orion", issuer="aakaario")
        # ORION doesn't count "member" as a plan: it only opens a company they were invited to
        assert claims["plan"] == "member" and claims["ent"] == {} and claims["admin"] is False and "ws" not in claims
        assert claims["email"] == EMAIL and claims["sub"] == c.uid

    def test_joining_does_not_downgrade_someone_with_their_own_plan(self, c, public_key):
        set_account(c.uid, "enterprise")
        claims = jwt.decode(token_of(c.post(f"{P}/sso?member=true", headers=c.hdrs)), public_key, algorithms=["EdDSA"], audience="orion", issuer="aakaario")
        assert claims["plan"] == "orion_pro"

    def test_a_suspended_account_cannot_join_either(self, c, public_key):
        set_account(c.uid, "start", "suspended")
        assert c.post(f"{P}/sso?member=true", headers=c.hdrs).status_code == 402

    def test_not_configured_is_reported_not_crashed(self, c, monkeypatch):
        monkeypatch.setattr(sso, "ORION_SSO_PRIVATE_KEY", "")
        set_account(c.uid, "enterprise")
        st = c.get(f"{P}/status", headers=c.hdrs).json()
        assert st["entitled"] and not st["configured"] and not st["available"]
        r = c.post(f"{P}/sso", headers=c.hdrs)
        assert r.status_code == 503 and r.json()["code"] == "NOT_CONFIGURED"


class TestAakaarioData:
    def seed(self, c):
        with Session(c.engine) as s:
            s.add(User(uid=UUID(c.uid), fullname="Ann Lee", email=EMAIL, password="x"))
            s.add(DeployTarget(owner_uid=c.uid, project_id="p1", env="production", slug="shop", name="Shop", active_deployment_id="d1"))
            s.add(DeployTarget(owner_uid=c.uid, project_id="p2", env="production", slug="blog", name="Blog"))  # never went live
            s.add(DeployTarget(owner_uid=c.uid, project_id="p1", env="preview", slug="shop-pr", name="Shop", active_deployment_id="d2"))
            s.add(DeployTarget(owner_uid="someone-else", project_id="p9", env="production", slug="other", active_deployment_id="d9"))
            s.add(MaintProject(owner_uid=c.uid, name="Shop"))
            s.add(MaintProject(owner_uid="someone-else", name="Other"))
            s.commit()

    def test_status_names_the_account_and_counts_only_their_data(self, c, public_key):
        self.seed(c)
        set_account(c.uid, "enterprise")
        st = c.get(f"{P}/status", headers=c.hdrs).json()
        assert st["account"] == {"email": EMAIL, "name": "Ann Lee"} and st["planName"] == "Enterprise"
        assert st["workspace"] == {"live_apps": 1, "monitored_projects": 1}

    def test_the_token_carries_the_same_summary(self, c, public_key):
        self.seed(c)
        set_account(c.uid, "enterprise")
        claims = jwt.decode(token_of(c.post(f"{P}/sso", headers=c.hdrs)), public_key, algorithms=["EdDSA"], audience="orion", issuer="aakaario")
        assert claims["name"] == "Ann Lee" and claims["ws"] == {"live_apps": 1, "monitored_projects": 1}

    def test_a_new_account_still_works(self, c, public_key):
        st = c.get(f"{P}/status", headers=c.hdrs).json()
        assert st["account"]["name"] == "ann" and st["workspace"] == {"live_apps": 0, "monitored_projects": 0}


class TestCrmOffline:
    def test_a_stopped_crm_is_reported_not_redirected_to(self, c, public_key, monkeypatch):
        monkeypatch.setattr(orion_api, "_crm_reachable", lambda: False)
        set_account(c.uid, "enterprise")
        st = c.get(f"{P}/status", headers=c.hdrs).json()
        assert st["entitled"] and st["configured"] and not st["online"] and not st["available"]
        r = c.post(f"{P}/sso", headers=c.hdrs)
        assert r.status_code == 503 and r.json()["code"] == "CRM_OFFLINE"

    def test_reachability_is_checked_against_the_crm_sso_page(self, monkeypatch):
        calls = []

        class Resp:
            status_code = 200

        monkeypatch.setattr(orion_api, "ORION_INTERNAL_WEB_URL", "")
        monkeypatch.setattr(orion_api, "ORION_WEB_URL", "http://crm.local/crm")
        monkeypatch.setitem(orion_api._reach, "url", None)
        monkeypatch.setattr(orion_api.httpx, "get", lambda url, **kw: calls.append(url) or Resp())
        assert orion_api._crm_reachable() and orion_api._crm_reachable()
        assert calls == ["http://crm.local/crm/sso"], "cached between calls"

    def test_docker_probe_uses_internal_url_and_caches_it(self, monkeypatch):
        calls = []
        monkeypatch.setattr(orion_api, "ORION_WEB_URL", "http://localhost:8080/crm")
        monkeypatch.setattr(orion_api, "ORION_INTERNAL_WEB_URL", "http://orion-web:3000/crm")
        monkeypatch.setitem(orion_api._reach, "url", None)

        def get(url, **kwargs):
            calls.append(url)
            assert kwargs["timeout"] == 1.5
            return type("Response", (), {"status_code": 200})()

        monkeypatch.setattr(orion_api.httpx, "get", get)
        assert orion_api._crm_reachable() and orion_api._crm_reachable()
        assert calls == ["http://orion-web:3000/crm/sso"]

    def test_internal_probe_url_never_enters_browser_redirect(self, c, public_key, monkeypatch):
        monkeypatch.setattr(orion_api, "ORION_INTERNAL_WEB_URL", "http://orion-web:3000/crm")
        set_account(c.uid, "enterprise")
        response = c.post(f"{P}/sso", headers=c.hdrs)
        assert response.status_code == 200
        token_of(response)  # asserts the redirect uses the public /crm/sso URL


class TestHandoffToken:
    def test_short_lived_unique_and_names_the_user(self, c, public_key):
        set_account(c.uid, "enterprise")
        a = jwt.decode(token_of(c.post(f"{P}/sso", headers=c.hdrs)), public_key, algorithms=["EdDSA"], audience="orion", issuer="aakaario")
        b = jwt.decode(token_of(c.post(f"{P}/sso", headers=c.hdrs)), public_key, algorithms=["EdDSA"], audience="orion", issuer="aakaario")
        assert a["sub"] == c.uid and a["email"] == EMAIL and a["admin"] is False
        assert a["exp"] - a["iat"] <= 60
        assert a["jti"] and a["jti"] != b["jti"], "every hand-off is single-use"

    def test_bound_to_orion_and_to_this_key(self, c, public_key):
        set_account(c.uid, "enterprise")
        token = token_of(c.post(f"{P}/sso", headers=c.hdrs))
        with pytest.raises(jwt.InvalidAudienceError):
            jwt.decode(token, public_key, algorithms=["EdDSA"], audience="something-else")
        _, other_pub = sso.generate_keypair()
        with pytest.raises(jwt.InvalidSignatureError):
            jwt.decode(token, other_pub, algorithms=["EdDSA"], audience="orion")
        with pytest.raises(jwt.InvalidAlgorithmError):
            jwt.decode(token, public_key, algorithms=["HS256"], audience="orion")


class TestVaultConfirmation:
    """A 2FA code checked again before ORION's vault opens."""

    def person(self, c, confirmed=True):
        import pyotp
        secret = pyotp.random_base32()
        with Session(c.engine) as s:
            s.add(User(uid=UUID(c.uid), fullname="Ann Lee", email=EMAIL, password="x", twoFA_secret=secret, twofa_confirmed=confirmed))
            s.commit()
        return pyotp.TOTP(secret)

    def test_a_right_code_gives_a_proof_that_is_not_a_sign_in(self, c, public_key):
        code = self.person(c).now()
        r = c.post(f"{P}/verify", json={"code": f"{code[:3]} {code[3:]}"}, headers=c.hdrs)
        url, _, token = r.json()["redirect"].partition("#verified=")
        assert url == "https://aakaar.example/crm/vault"
        claims = jwt.decode(token, public_key, algorithms=["EdDSA"], audience="orion-step-up", issuer="aakaario")
        assert claims["sub"] == c.uid and claims["exp"] - claims["iat"] == 60
        with pytest.raises(jwt.InvalidAudienceError):
            jwt.decode(token, public_key, algorithms=["EdDSA"], audience="orion", issuer="aakaario")

    def test_wrong_codes_and_accounts_without_2fa_get_nothing(self, c, public_key):
        self.person(c, confirmed=False)
        assert c.get(f"{P}/verify", headers=c.hdrs).json()["twofa"] is False
        assert c.post(f"{P}/verify", json={"code": "123456"}, headers=c.hdrs).json()["code"] == "TWOFA_OFF"
        with Session(c.engine) as s:
            user = s.get(User, EMAIL)
            user.twofa_confirmed = True
            s.add(user)
            s.commit()
        assert c.post(f"{P}/verify", json={"code": "000000"}, headers=c.hdrs).json()["code"] == "TOTP_INVALID"
        assert c.post(f"{P}/verify", json={"code": "000000"}).status_code == 401
        assert [c.post(f"{P}/verify", json={"code": "000000"}, headers=c.hdrs).status_code for _ in range(6)][-1] == 429
