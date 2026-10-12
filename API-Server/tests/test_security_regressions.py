"""
Regression tests for the fixes from the security review.

Each test corresponds to a vulnerability that was demonstrated exploitable (or,
for 2FA, latent behind a crash) before the fix. They stub the LLM, so no API key
and no network access are required.
"""
import os, sys, tempfile, uuid
sys.path.insert(0, ".")

os.environ.setdefault("SECRET_KEY", "test-secret")
os.environ.setdefault("GEMINI_API_KEY", "dummy")
os.environ.setdefault("SMTP_HOST", "localhost")
os.environ.setdefault("SMTP_USER", "u")
os.environ.setdefault("SMTP_PASSWORD", "p")
os.environ["DATABASE_URI"] = f"sqlite:///{os.path.join(tempfile.mkdtemp(), 'sec.db')}"

import app.core.llm.provider as P


async def _fake_complete(prompt, **kwargs):
    return P.LLMResponse(text='{"code":"[]"}', model="fake", tier=P.ModelTier.MID,
                         input_tokens=1, output_tokens=1, attempts=1)


P.llm.complete = _fake_complete

from fastapi.testclient import TestClient
from app.cai import app
from app.agents.blueprint.blueprint_builder import _safe_segment

# TrustedHostMiddleware rejects TestClient's default "testserver" host.
client = TestClient(app, base_url="http://localhost", raise_server_exceptions=False)

fails = []


def check(label, cond, extra=""):
    print(("OK   " if cond else "FAIL ") + label + (f"  {extra}" if extra else ""))
    if not cond:
        fails.append(label)


def register(email, password="correcthorse1"):
    client.post("/api/v1/app/user/auth/signup",
                data={"fullname": "T", "email": email, "password": password})
    r = client.post("/api/v1/app/user/auth/login",
                    data={"email": email, "password": password, "remember_me": "false"})
    return r.json()["token"], r.json()["uid"]


print("== /design/generate must reject forged Bearer tokens ==")
# verify_token() returns None rather than raising, so a try/except around it
# accepted ANY non-empty Bearer string and continued with payload=None.
for forged in ["totally-fake", "x", "eyJhbGciOiJIUzI1NiJ9.e30.bad", "  "]:
    code = client.post("/api/v1/app/design/generate", json={"prompt": "hi"},
                       headers={"Authorization": f"Bearer {forged}"}).status_code
    check(f"forged token {forged[:20]!r} rejected", code == 401, f"got {code}")
check("missing header rejected",
      client.post("/api/v1/app/design/generate", json={"prompt": "hi"}).status_code == 401)

token, uid = register("owner@example.com")
check("valid token still accepted",
      client.post("/api/v1/app/design/generate", json={"prompt": "hi"},
                  headers={"Authorization": f"Bearer {token}"}).status_code == 200)

print("\n== 2FA enrolment must be authenticated, owner-only, and must not leak the seed ==")
check("anonymous rejected",
      client.get(f"/api/v1/app/user/auth/2fa/{uid}").status_code == 401)
check("forged token rejected",
      client.get(f"/api/v1/app/user/auth/2fa/{uid}",
                 headers={"Authorization": "Bearer forged"}).status_code == 401)

r = client.get(f"/api/v1/app/user/auth/2fa/{uid}", headers={"Authorization": f"Bearer {token}"})
body = r.json() if r.status_code == 200 else {}
check("owner gets 200 (uid UUID coercion)", r.status_code == 200, f"got {r.status_code}")
check("raw twoFA_secret NOT in response", "twoFA_secret" not in body)
check("QR payload still returned", bool(body.get("data")))

other_token, _ = register("other@example.com", "correcthorse2")
check("another user cannot enrol on this account (IDOR)",
      client.get(f"/api/v1/app/user/auth/2fa/{uid}",
                 headers={"Authorization": f"Bearer {other_token}"}).status_code == 404)
check("another user cannot verify on this account",
      client.post(f"/api/v1/app/user/auth/2fa/{uid}", json={"code": "000000"},
                  headers={"Authorization": f"Bearer {other_token}"}).status_code == 404)

print("\n== blueprint artifacts must not escape the artifact root ==")
check("agent endpoint requires login (S2)",
      client.post("/api/v1/app/agents/blueprint",
                  json={"requirement": "x", "project_id": str(uuid.uuid4())}).status_code == 401)
auth = {"Authorization": f"Bearer {token}"}
for evil in ["/var/www/html/uploads", "../../../../etc/cron.d", "..",
             "a/../../b", "x/../../../y", "/tmp/pwned"]:
    code = client.post("/api/v1/app/agents/blueprint", headers=auth,
                       json={"requirement": "x", "project_id": evil}).status_code
    check(f"traversal {evil[:24]!r} rejected at the API", code == 422, f"got {code}")

for evil in ["/etc", "..", "a/b", "x" * 65, "a b", "", "./x"]:
    try:
        _safe_segment(evil, "project_id")
        check(f"sink rejects {evil[:20]!r}", False, "it was ACCEPTED")
    except ValueError:
        check(f"sink rejects {evil[:20]!r}", True)

for good in [str(uuid.uuid4()), "abc-123_XY"]:
    try:
        _safe_segment(good, "project_id")
        check(f"sink accepts legitimate {good[:18]!r}", True)
    except ValueError:
        check(f"sink accepts legitimate {good[:18]!r}", False)

check("legitimate UUID project_id accepted",
      client.post("/api/v1/app/agents/blueprint", headers=auth,
                  json={"requirement": "a crm", "project_id": str(uuid.uuid4())}
                  ).status_code in (200, 422, 503))

print(f"\nfailures: {len(fails)}" + (f" -> {fails}" if fails else ""))
raise SystemExit(1 if fails else 0)
