"""SSO hand-off into Orion (premium only) and signed Orion -> Maintenance webhooks."""
import hashlib
import hmac
import json
import time

import jwt
import pytest
from sqlmodel import Session

import app.api.orion as orion_api
import app.core.sso as sso
from app.models import engine
from app.models.user import User


@pytest.fixture
def keys(monkeypatch):
    priv, pub = sso.generate_keypair()
    monkeypatch.setattr(sso, "ORION_SSO_PRIVATE_KEY", priv)
    monkeypatch.setattr(orion_api, "ORION_SSO_PRIVATE_KEY", priv)
    return pub


def _make_premium(email):
    with Session(engine) as s:
        u = s.get(User, email)
        u.plan = "orion_pro"
        s.add(u)
        s.commit()


def test_crm_is_premium_only(client, user, keys):
    assert client.post("/api/v1/app/orion/sso", headers=user["headers"]).status_code == 402
    assert client.get("/api/v1/app/orion/status", headers=user["headers"]).json()["upgradeRequired"]


def test_sso_token_is_short_lived_audience_bound_and_public_key_verifiable(client, make_user, keys):
    u = make_user()
    _make_premium(u["email"])
    r = client.post("/api/v1/app/orion/sso", headers=u["headers"])
    assert r.status_code == 200
    url = r.json()["redirect"]
    assert "/sso#token=" in url, "token must travel in the fragment, never the query"
    token = url.split("#token=", 1)[1]
    claims = jwt.decode(token, keys, algorithms=["EdDSA"], audience="orion", issuer="aakaario")
    assert claims["email"] == u["email"] and claims["sub"] == u["uid"] and claims["plan"] == "orion_pro"
    assert claims["exp"] - claims["iat"] <= 60 and claims["jti"]
    with pytest.raises(jwt.InvalidAudienceError):
        jwt.decode(token, keys, algorithms=["EdDSA"], audience="something-else")


def _sign(secret, body: bytes, ts: int | None = None):
    ts = ts or int(time.time())
    sig = hmac.new(secret.encode(), str(ts).encode() + b"." + body, hashlib.sha256).hexdigest()
    return {"X-Orion-Signature": sig, "X-Orion-Timestamp": str(ts), "Content-Type": "application/json"}


def test_webhook_rejects_unsigned_stale_and_replayed(client, make_user, monkeypatch):
    monkeypatch.setattr(orion_api, "ORION_WEBHOOK_SECRET", "whsec")
    u = make_user()
    body = json.dumps({"type": "deal.won", "delivery_id": "d-1", "external_ref": f"aakaario:user:{u['uid']}"}).encode()
    assert client.post("/api/v1/app/orion/webhooks", content=body).status_code == 401
    stale = _sign("whsec", body, ts=int(time.time()) - 3600)
    assert client.post("/api/v1/app/orion/webhooks", content=body, headers=stale).status_code == 401
    ok = client.post("/api/v1/app/orion/webhooks", content=body, headers=_sign("whsec", body))
    assert ok.status_code == 200 and ok.json()["status"] == "accepted"
    replay = client.post("/api/v1/app/orion/webhooks", content=body, headers=_sign("whsec", body))
    assert replay.json()["status"] == "duplicate"
    with Session(engine) as s:
        row = s.get(User, u["email"])
        assert row.plan == "orion_pro" and row.credits >= 1000
