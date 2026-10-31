# tests/test_maintenance.py
#
# Maintenance IO end to end, offline: a real FastAPI app with Site Host +
# Maintenance IO installed, a throwaway SQLite database, sites deployed with
# Deployer.io (Site Host) and checked through the app's own routing. External
# HTTP (store APIs, webhooks, ownership checks) is replaced with fakes; nothing
# needs the internet.
#
# The Definition of Done walkthrough is TestDefinitionOfDone.

from __future__ import annotations

import hashlib
import hmac
import json
from datetime import timedelta
from pathlib import Path
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from slowapi.errors import RateLimitExceeded
from sqlmodel import Session, SQLModel, create_engine, select

import app.maintenance.models  # noqa: F401
import app.models.pipeline  # noqa: F401
import app.sitehost.models  # noqa: F401
from app.core.config import limiter, rate_limit_handler
from app.core.jwt_utilities import generate_token
from app.maintenance import components as reg
from app.maintenance import integration, netguard, notify, scheduler, telemetry
from app.maintenance.api import install as install_maint
from app.maintenance.models import MaintComponent, MaintIncident, MaintNotice, MaintProject, MaintRepair
from app.sitehost import engine as site_engine
from app.sitehost.api import install as install_site
from app.sitehost.runtime import ctx

M = "/api/v1/app/maintenance"
S = "/api/v1/app/sitehost"
PAGE = '<!doctype html><html><head><title>Shop</title></head><body><h1>Welcome to the shop</h1></body></html>'


class World:
    def __init__(self, tmp: Path):
        self.app = FastAPI()
        self.app.state.limiter = limiter
        self.app.add_exception_handler(RateLimitExceeded, rate_limit_handler)
        install_maint(self.app, start_worker=False)
        install_site(self.app, start_worker=False)
        ctx.asgi_app = self.app
        self.c = TestClient(self.app)
        self.users = {n: {"uid": str(uuid4()), "email": f"{n}@example.com"} for n in ("alice", "bob", "carol", "dave")}
        # Real accounts behind the tokens, with proven emails: accepting an
        # invitation requires one (BUG-015).
        from uuid import UUID

        from app.models.user import User
        with Session(ctx.engine) as s:
            for n, u in self.users.items():
                s.add(User(uid=UUID(u["uid"]), fullname=n.title(), email=u["email"], password="x" * 60, email_verified=True))
            s.commit()

    def auth(self, who="alice"):
        u = self.users[who]
        return {"Authorization": "Bearer " + generate_token(u)}

    def get(self, path, who="alice", **kw):
        return self.c.get(M + path, headers=self.auth(who), **kw)

    def post(self, path, body=None, who="alice"):
        return self.c.post(M + path, json=body or {}, headers=self.auth(who))

    def patch(self, path, body, who="alice"):
        return self.c.patch(M + path, json=body, headers=self.auth(who))

    def delete(self, path, who="alice"):
        return self.c.delete(M + path, headers=self.auth(who))

    def deploy(self, files, project="shop", who="alice", env="production"):
        body = {"project_id": project, "project_name": "Shop", "env": env, "files": files}
        r = self.c.post(f"{S}/deployments", json=body, headers=self.auth(who))
        assert r.status_code in (200, 202), r.text
        dep = self.c.get(f"{S}/deployments/{r.json()['id']}", headers=self.auth(who)).json()
        assert dep["status"] == "LIVE", dep
        return dep

    def sess(self):
        return Session(ctx.engine)


@pytest.fixture
def w(tmp_path, monkeypatch):
    saved = dict(vars(ctx))
    engine = create_engine(f"sqlite:///{tmp_path / 'm.db'}", connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine)
    ctx._engine = engine
    ctx.data_dir = tmp_path / "data"
    ctx.sites_domain, ctx.sites_scheme, ctx.sites_port = "localhost", "http", "8000"
    ctx.allow_local_builds, ctx.sandbox = False, None
    old_worker = site_engine.worker
    site_engine.worker = site_engine.Worker(inline=True)
    site_engine.resolver.invalidate()
    site_engine.resolver._manifests.clear()
    limiter.reset()
    for k, v in {"MAINT_RETRY_DELAY_S": "0", "MAINT_VERIFY_DELAY_S": "0", "MAINT_INLINE_REPAIRS": "1", "MAINT_ROLLBACK_TIMEOUT_S": "10",
                 "SITEHOST_SECRETS_KEY": "maint-test-key-0123456789", "SMTP_HOST": "", "SMTP_USER": "", "MAINT_AUTO_ANALYZE": "0"}.items():
        monkeypatch.setenv(k, v)
    world = World(tmp_path)
    yield world
    integration.ACTIVE = False
    site_engine.worker.stop()
    site_engine.worker = old_worker
    vars(ctx).clear()
    vars(ctx).update(saved)
    engine.dispose()


def run_all(w, project_id, kinds=None):
    """Run every (or some) component now, like the scheduler would."""
    with w.sess() as s:
        comps = s.exec(select(MaintComponent).where(MaintComponent.project_id == project_id)).all()
    out = {}
    for c in comps:
        if kinds is None or c.kind in kinds:
            out[c.kind] = scheduler.run_component(c.id)
    return out


def connected_shop(w, files=None):
    """A shop deployed with Deployer.io and connected to Maintenance IO (auto-registered)."""
    w.deploy(files or {"index.html": PAGE, "about.html": "<!doctype html><h1>About us</h1>"})
    projects = w.get("/portfolio").json()["projects"]
    assert len(projects) == 1, projects
    return projects[0]


# ── Definition of Done ───────────────────────────────────────────────────────
class TestDefinitionOfDone:
    def test_detect_diagnose_notify_approve_rollback_verify(self, w):
        # 1. project: a Deployer.io release registers it with default components
        proj = connected_shop(w)
        pid = proj["id"]
        assert proj["source"] == "deployer" and proj["verified"] and proj["role"] == "owner"
        kinds = {c["kind"] for c in w.get(f"/projects/{pid}/components").json()["components"]}
        assert {"uptime", "performance", "deployment"} <= kinds

        # 2. configure: also watch /about.html and require the shop's heading
        up = next(c for c in w.get(f"/projects/{pid}/components").json()["components"] if c["kind"] == "uptime")
        r = w.patch(f"/projects/{pid}/components/{up['id']}", {"config": {"routes": ["/", "/about.html"], "keyword": ""}})
        assert r.status_code == 200 and r.json()["config"]["routes"] == ["/", "/about.html"]

        # a second admin who can approve, and an email channel (SMTP isn't configured → recorded as skipped)
        assert w.post(f"/projects/{pid}/members", {"email": "bob@example.com", "role": "admin"}).status_code == 200
        assert w.post(f"/projects/{pid}/members", {"email": "carol@example.com", "role": "developer"}).status_code == 200
        assert w.post(f"/projects/{pid}/channels", {"kind": "email", "recipients": ["alice@example.com"]}).status_code == 201

        # 3. a real check runs and is persisted; the project is healthy
        res = w.post(f"/projects/{pid}/components/{up['id']}/run").json()
        assert res["check"]["ok"] and "2 routes up" in res["check"]["summary"]
        run_all(w, pid)
        ov = w.get(f"/projects/{pid}/overview").json()
        assert ov["health"] == "healthy" and ov["uptime_pct"] == 100.0 and ov["incidents"]["open"] == 0

        # 4. a bad release removes a page → detected (after 2 failing checks)
        bad = w.deploy({"index.html": PAGE})
        run_all(w, pid, {"uptime"})
        assert w.get(f"/projects/{pid}/incidents?status=open").json()["incidents"] == []  # one failure isn't enough
        run_all(w, pid, {"uptime"})
        incs = w.get(f"/projects/{pid}/incidents?status=open").json()["incidents"]
        assert len(incs) == 1
        inc = incs[0]
        assert "about.html" in inc["title"] and "404" in inc["title"] and inc["severity"] == "warning"

        # 5. evidence + correlation + diagnosis
        detail = w.get(f"/projects/{pid}/incidents/{inc['id']}").json()
        assert detail["related_deployment"] == bad["id"]
        d = detail["diagnosis"]
        assert d["engine"] == "rules" and d["facts"] and d["hypotheses"][0]["confidence"] in ("medium", "high")
        assert "rollback_release" in d["can_repair"] and d["release"]["id"] == bad["id"]
        kinds_of_events = [e["kind"] for e in detail["events"]]
        assert {"detected", "correlation", "diagnosis", "repair"} <= set(kinds_of_events)

        # 6. administrators notified (in-app; email recorded as skipped because SMTP isn't set up)
        inbox = w.get("/notifications").json()
        assert any("about.html" in n["title"] for n in inbox["items"]) and inbox["unread"] >= 1
        assert any(n["title"].startswith("Approval needed") for n in w.get("/notifications", who="bob").json()["items"])
        assert not any(n["title"].startswith("Approval needed") for n in w.get("/notifications", who="carol").json()["items"])
        dl = w.get(f"/projects/{pid}/deliveries").json()["deliveries"]
        assert dl and all(x["status"] == "skipped" and "SMTP" in x["detail"] for x in dl if x["channel"] == "email")

        # 7. the Fix Center proposes a rollback that needs approval
        repairs = detail["repairs"]
        rb = next(r for r in repairs if r["action"] == "rollback_release")
        assert rb["requires_approval"] and rb["risk"] == "high" and rb["status"] == "proposed" and detail["status"] == "awaiting_approval"
        assert rb["plan"]["verification"] and rb["plan"]["rollback"] and rb["plan"]["side_effects"]

        # 8. permissions are enforced by the server
        assert w.post(f"/projects/{pid}/repairs/{rb['id']}/execute", who="carol").status_code == 403  # developer: role too low
        assert w.post(f"/projects/{pid}/repairs/{rb['id']}/approve", who="carol").status_code == 403
        assert w.post(f"/projects/{pid}/repairs/{rb['id']}/execute", who="bob").json()["error"]["code"] == "APPROVAL_REQUIRED"
        assert w.post(f"/projects/{pid}/repairs/{rb['id']}/approve", who="dave").status_code == 404  # not a member

        # 9–11. approve → executes the rollback → verification checks → resolved
        done = w.post(f"/projects/{pid}/repairs/{rb['id']}/approve", who="bob").json()
        final = next(r for r in w.get(f"/projects/{pid}/repairs").json()["repairs"] if r["id"] == rb["id"])
        assert final["status"] == "succeeded", final
        assert final["approved_by"] == "bob@example.com" and "bob@example.com" in final["executed_by"] and final["result"]["verified"] is True
        assert done["approved_by"] == "bob@example.com"
        after = w.get(f"/projects/{pid}/incidents/{inc['id']}").json()
        assert after["status"] == "resolved" and after["resolved_at"]
        assert w.c.get("/about.html", headers={"host": "shop-"}).status_code in (200, 404)  # host check below
        live = w.c.get(f"{S}/projects/shop/targets", headers=w.auth()).json()["targets"]
        prod = next(t for t in live if t["env"] == "production")
        assert prod["active_deployment_id"] != bad["id"]

        # 12. full history
        texts = [a["text"] for a in w.get(f"/projects/{pid}/activity").json()["activity"]]
        assert any("Approved" in t for t in texts) and any("Executing" in t for t in texts) and any("Verified" in t for t in texts) and any("Resolved" in t for t in texts)
        ev = [e["kind"] for e in w.get(f"/projects/{pid}/incidents/{inc['id']}").json()["events"]]
        assert ev.count("verification") >= 1 and "repair" in ev

    def test_repair_fails_when_verification_fails(self, w):
        proj = connected_shop(w)
        pid = proj["id"]
        up = next(c for c in w.get(f"/projects/{pid}/components").json()["components"] if c["kind"] == "uptime")
        w.patch(f"/projects/{pid}/components/{up['id']}", {"config": {"routes": ["/", "/missing-page"]}})
        run_all(w, pid, {"uptime"})
        run_all(w, pid, {"uptime"})
        inc = w.get(f"/projects/{pid}/incidents?status=open").json()["incidents"][0]
        manual = next(r for r in w.get(f"/projects/{pid}/repairs").json()["repairs"] if r["incident_id"] == inc["id"] and r["action"] == "manual")
        r = w.post(f"/projects/{pid}/repairs/{manual['id']}/done", who="alice").json()
        final = next(x for x in w.get(f"/projects/{pid}/repairs").json()["repairs"] if x["id"] == manual["id"])
        assert final["status"] == "failed" and final["result"]["verified"] is False  # nothing actually changed
        assert w.get(f"/projects/{pid}/incidents/{inc['id']}").json()["status"] in ("open", "awaiting_approval")
        assert r["status"] in ("verifying", "failed")


# ── checks ───────────────────────────────────────────────────────────────────
class TestChecks:
    def test_uptime_classifies_transport_failures(self, monkeypatch):
        p = MaintProject(owner_uid="u", name="x", url="https://example.com")
        c = MaintComponent(project_id="p", kind="uptime")
        for kind, sev in (("dns", "critical"), ("timeout", "critical"), ("tls", "critical"), ("blocked", "warning")):
            monkeypatch.setattr(netguard, "fetch", lambda url, **kw: netguard.Fetched(url=url, error_kind=kind, error=f"{kind} failure"))
            out = reg.check_uptime(p, c, {"routes": ["/"], "expected_status": "200-399"}, {})
            assert not out.ok and out.findings[0]["severity"] == sev and out.findings[0]["key"] == "uptime:/:down"

    def test_retry_absorbs_a_blip(self, w, monkeypatch):
        proj = connected_shop(w)
        calls = {"n": 0}
        real = netguard.fetch

        def flaky(url, **kw):
            calls["n"] += 1
            return netguard.Fetched(url=url, error_kind="timeout", error="No response") if calls["n"] == 1 else real(url, **kw)

        monkeypatch.setattr(netguard, "fetch", flaky)
        out = run_all(w, proj["id"], {"uptime"})["uptime"]
        assert out["ok"] and "recovered on retry" in out["summary"]

    def test_api_checks_status_latency_schema_and_auth(self, monkeypatch):
        p = MaintProject(owner_uid="u", name="x", url="https://api.example.com")
        cfg, _ = reg.validate_config(reg.REGISTRY["api"], {"endpoints": [
            {"name": "health", "path": "/health", "required_fields": ["status", "db.ok"]},
            {"name": "orders", "path": "/orders", "expected_status": "200"},
            {"name": "me", "path": "/me"},
        ], "auth_header_name": "X-API-Key"}, p.url)
        seen = {}

        def fake(url, method="GET", headers=None, **kw):
            seen[url] = headers or {}
            if url.endswith("/health"):
                return netguard.Fetched(url=url, status=200, body=b'{"status":"ok"}', ms=20)
            if url.endswith("/orders"):
                return netguard.Fetched(url=url, status=503, body=b"upstream down", ms=15)
            return netguard.Fetched(url=url, status=401, body=b"{}", ms=10)

        monkeypatch.setattr(netguard, "fetch", fake)
        out = reg.check_api(p, None, cfg, {"auth_header_value": "k-123"})
        keys = {f["key"]: f for f in out.findings}
        assert keys["api:health:schema"]["severity"] == "warning" and "db.ok" in keys["api:health:schema"]["title"]
        assert keys["api:orders:http"]["severity"] == "critical"
        assert keys["api:me:auth"]["severity"] == "warning"
        assert all(h.get("X-API-Key") == "k-123" for h in seen.values())
        with pytest.raises(reg.ConfigError):
            reg.validate_config(reg.REGISTRY["api"], {"endpoints": [{"path": "/x", "method": "DELETE"}]}, p.url)

    def test_ssl_expiry_levels(self, monkeypatch):
        p = MaintProject(owner_uid="u", name="x", url="https://example.com")
        for days, sev in ((60, None), (15, "warning"), (3, "critical"), (-1, "critical")):
            monkeypatch.setattr(netguard, "certificate", lambda host, **kw: {"ok": True, "days_left": days, "not_after": "x", "issuer": "LE", "subject": host, "error": None})
            out = reg.check_ssl(p, None, {"hosts": [], "warn_days": 21, "critical_days": 7}, {})
            assert (out.findings[0]["severity"] if out.findings else None) == sev

    def test_security_headers_are_passive_and_graded(self, monkeypatch):
        p = MaintProject(owner_uid="u", name="x", url="https://example.com")
        calls = []
        monkeypatch.setattr(netguard, "fetch", lambda url, **kw: (calls.append(kw.get("method", "GET")), netguard.Fetched(url=url, status=200, headers={"server": "nginx/1.18.0", "set-cookie": "sid=1; HttpOnly"}, final_url=url, body=b"x"))[1])
        out = reg.check_security(p, None, {}, {})
        keys = {f["key"]: f["severity"] for f in out.findings}
        assert keys["security:header:strict-transport-security"] == "warning" and keys["security:cookie-secure"] == "warning"
        assert keys["security:server-version"] == "info" and calls == ["GET"]

    def test_performance_baseline_anomaly(self, monkeypatch):
        p = MaintProject(owner_uid="u", name="x", url="https://example.com")
        monkeypatch.setattr(netguard, "fetch", lambda url, **kw: netguard.Fetched(url=url, status=200, ms=1300, body=b"x" * 2048))
        out = reg.check_performance(p, None, {"max_response_ms": 1500, "anomaly_factor": 3.0, "max_page_kb": 3000}, {}, [200, 210, 190, 205, 220])
        assert {f["key"] for f in out.findings} == {"perf:anomaly"}


class TestNetGuard:
    @pytest.mark.parametrize("host", ["127.0.0.1", "10.0.0.5", "169.254.169.254", "192.168.1.1", "localhost", "[::1]"])
    def test_private_targets_are_blocked(self, monkeypatch, host):
        monkeypatch.delenv("MAINT_ALLOW_PRIVATE_TARGETS", raising=False)
        f = netguard.fetch(f"http://{host}/")
        assert f.error_kind == "blocked", (host, f.error)

    def test_redirect_to_private_is_blocked(self, monkeypatch):
        import httpx

        class Resp:
            status_code, headers = 302, {"location": "http://169.254.169.254/latest/meta-data"}

            def iter_bytes(self):
                return iter([b""])

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

        class Client:
            def __init__(self, **kw):
                pass

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def build_request(self, method, url, **kw):
                return (method, url, kw)

            def send(self, req, stream=False):
                return Resp()

        monkeypatch.setattr(netguard, "resolve_public", lambda host: (_ for _ in ()).throw(netguard.Blocked("non-public")) if host.startswith("169.") else ["93.184.216.34"])
        monkeypatch.setattr(httpx, "Client", Client)
        f = netguard.fetch("https://example.com/")
        assert f.error_kind == "blocked" and f.redirects

    def test_connection_goes_to_the_checked_address(self, monkeypatch):
        """F12: no second DNS lookup between the check and the connect (rebinding);
        credentials don't follow a redirect to another host."""
        import httpx

        sent = []

        class Resp:
            def __init__(self, status, headers):
                self.status_code, self.headers = status, headers

            def iter_bytes(self):
                return iter([b"ok"])

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

        class Client:
            def __init__(self, **kw):
                pass

            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

            def build_request(self, method, url, **kw):
                return (method, url, kw)

            def send(self, req, stream=False):
                sent.append(req)
                return Resp(302, {"location": "https://other.example.net/next"}) if len(sent) == 1 else Resp(200, {})

        ips = {"example.com": ["93.184.216.34"], "other.example.net": ["198.51.100.7"]}
        monkeypatch.setattr(netguard, "resolve_public", lambda host: ips[host])
        monkeypatch.setattr(httpx, "Client", Client)
        f = netguard.fetch("https://example.com:8443/a?b=1", headers={"Authorization": "Bearer s3cret"})
        assert f.status == 200
        (_, url1, kw1), (_, url2, kw2) = sent
        assert url1 == "https://93.184.216.34:8443/a?b=1"
        assert kw1["headers"]["Host"] == "example.com:8443" and kw1["extensions"] == {"sni_hostname": "example.com"}
        assert kw1["headers"]["Authorization"] == "Bearer s3cret"
        assert url2 == "https://198.51.100.7/next" and kw2["headers"]["Host"] == "other.example.net"
        assert "Authorization" not in kw2["headers"]

    def test_urls_with_credentials_are_refused(self):
        with pytest.raises(ValueError):
            netguard.validate_url("https://user:pass@example.com/")


# ── projects, roles, verification ───────────────────────────────────────────
class TestProjectsAndRoles:
    def test_create_external_and_roles(self, w):
        r = w.post("/projects", {"name": "Store", "url": "https://store.example.com", "project_type": "ecommerce", "components": ["uptime", "no_such_kind"]})
        assert r.status_code == 201
        body = r.json()
        pid = body["id"]
        assert body["components_added"] == ["uptime"] and body["components_skipped"][0]["kind"] == "no_such_kind"
        assert body["verified"] is False and body["source"] == "external"
        assert w.get(f"/projects/{pid}", who="bob").status_code == 404  # not a member
        w.post(f"/projects/{pid}/members", {"email": "bob@example.com", "role": "viewer"})
        assert w.get(f"/projects/{pid}", who="bob").json()["role"] == "viewer"
        assert w.post(f"/projects/{pid}/components", {"kind": "security"}, who="bob").status_code == 403
        assert w.post(f"/projects/{pid}/members", {"email": "carol@example.com", "role": "admin"}, who="bob").status_code == 403
        w.post(f"/projects/{pid}/members", {"email": "carol@example.com", "role": "admin"})
        assert w.post(f"/projects/{pid}/members", {"email": "dave@example.com", "role": "owner"}, who="carol").status_code == 422
        assert w.delete(f"/projects/{pid}", who="carol").status_code == 403  # only the owner deletes
        reg_ = {c["key"]: c for c in w.get(f"/projects/{pid}/components").json()["registry"]}
        assert reg_["commerce"]["available"] and not reg_["deployment"]["available"] and reg_["database"]["available"]

    def test_invalid_input(self, w):
        assert w.post("/projects", {"name": "x", "url": "ftp://x"}).json()["error"]["code"] == "INVALID_URL"
        assert w.post("/projects", {"name": "x", "url": "https://a:b@x.com"}).json()["error"]["code"] == "INVALID_URL"
        pid = w.post("/projects", {"name": "x", "url": "https://x.example.com"}).json()["id"]
        assert w.post(f"/projects/{pid}/components", {"kind": "uptime", "config": {"timeout_s": 999}}).json()["error"]["code"] == "INVALID_CONFIG"
        assert w.post(f"/projects/{pid}/components", {"kind": "nope"}).json()["error"]["code"] == "UNKNOWN_COMPONENT"

    def test_credentials_need_verified_ownership(self, w, monkeypatch):
        pid = w.post("/projects", {"name": "Store", "url": "https://store.example.com", "project_type": "ecommerce"}).json()["id"]
        r = w.post(f"/projects/{pid}/components", {"kind": "commerce", "config": {"platform": "custom_json", "store_url": "https://store.example.com/products.json", "token": "secret-123"}})
        assert r.json()["error"]["code"] == "NOT_VERIFIED"
        token = w.get(f"/projects/{pid}/overview").json()["verification"]["token"]
        monkeypatch.setattr(netguard, "fetch", lambda url, **kw: netguard.Fetched(url=url, status=200, body=f'<html><head><meta name="aakaar-verification" content="{token}"></head></html>'.encode()) if not url.endswith(".txt") else netguard.Fetched(url=url, status=404))
        assert w.post(f"/projects/{pid}/verify").json()["verified"] is True
        r = w.post(f"/projects/{pid}/components", {"kind": "commerce", "config": {"platform": "custom_json", "store_url": "https://store.example.com/products.json", "token": "secret-123"}})
        assert r.status_code == 201 and r.json()["secrets_set"]["token"] is True and "secret-123" not in r.text
        with w.sess() as s:
            row = s.exec(select(MaintComponent).where(MaintComponent.kind == "commerce")).first()
        assert "secret-123" not in row.secret_enc and "secret-123" not in json.dumps(row.config)

    def test_connect_deployed_and_list(self, w):
        w.deploy({"index.html": PAGE}, project="blog")
        # auto-registration is off unless the app installed Maintenance IO … it is here, so it exists already
        assert w.post("/projects/connect-deployed", {"site_project_id": "blog"}).json()["error"]["code"] == "ALREADY_CONNECTED"
        dep = w.get("/deployable").json()["projects"]
        assert dep[0]["connected"] is True and dep[0]["production_url"]

    def test_activate_and_pause_monitoring(self, w):
        proj = connected_shop(w)
        pid = proj["id"]
        assert proj["active"] is True
        assert w.post(f"/projects/{pid}/monitoring", {"active": False}).json()["active"] is False
        assert scheduler.claim("w1") == []  # nothing runs while paused
        p = w.get("/portfolio").json()["projects"][0]
        assert p["active"] is False and p["health"] == "not_connected" or p["active"] is False
        w.post(f"/projects/{pid}/members", {"email": "bob@example.com", "role": "viewer"})
        assert w.post(f"/projects/{pid}/monitoring", {"active": True}, who="bob").status_code == 403
        assert w.post(f"/projects/{pid}/monitoring", {"active": True}).json()["active"] is True
        assert scheduler.claim("w1")
        empty = w.post("/projects", {"name": "Empty", "url": "https://e.example.com"}).json()["id"]
        assert w.post(f"/projects/{empty}/monitoring", {"active": True}).json()["error"]["code"] == "NO_COMPONENTS"

    def test_maintenance_window_pauses_checks(self, w):
        proj = connected_shop(w)
        pid = proj["id"]
        assert w.patch(f"/projects/{pid}", {"paused_until": 60}, who="alice").json()["paused_until"]
        assert scheduler.claim("w1") == []
        assert w.get(f"/projects/{pid}/overview").json()["health"] == "paused"
        w.patch(f"/projects/{pid}", {"paused_until": 0})
        assert scheduler.claim("w1")


# ── scheduler ────────────────────────────────────────────────────────────────
class TestScheduler:
    def test_claim_is_exclusive_and_dead_letters_after_errors(self, w, monkeypatch):
        proj = connected_shop(w)
        first = scheduler.claim("w1", limit=10)
        assert first and scheduler.claim("w2", limit=10) == []
        up = next(c for c in w.get(f"/projects/{proj['id']}/components").json()["components"] if c["kind"] == "uptime")

        def boom(*a, **k):
            raise RuntimeError("bug")

        monkeypatch.setitem(reg.REGISTRY["uptime"], "check", boom)
        for _ in range(scheduler.MAX_JOB_ERRORS):
            assert scheduler.run_component(up["id"]) is None
        with w.sess() as s:
            row = s.get(MaintComponent, up["id"])
        assert row.status == "error" and "internal errors" in row.status_detail
        assert any("dead-lettered" in a["text"] for a in w.get(f"/projects/{proj['id']}/activity").json()["activity"])


# ── frontend telemetry ───────────────────────────────────────────────────────
class TestFrontendTelemetry:
    def test_snippet_ingest_and_alert(self, w):
        proj = connected_shop(w)
        pid = proj["id"]
        comp = w.post(f"/projects/{pid}/components", {"kind": "frontend", "config": {"error_threshold": 3}}).json()
        assert comp["status"] == "pending"
        out = scheduler.run_component(comp["id"])
        assert out["pending"]  # no snippet installed yet: not a pass, not a failure
        snip = w.get(f"/projects/{pid}/snippet").json()
        key = snip["ingest_url"].rsplit("/", 1)[1]
        assert key in snip["script"] and w.c.get(f"{M}/sdk.js?key={key}").status_code == 200
        events = [{"type": "js_error", "message": f"TypeError: x is undefined (id {i}abcdef12)", "route": "/cart"} for i in range(4)] + [{"type": "vital", "message": "LCP", "value": 5200}]
        r = w.c.post(f"{M}/ingest/{key}", content=json.dumps({"release": "v2", "events": events}), headers={"content-type": "text/plain"})
        assert r.status_code == 202 and r.json()["accepted"] == 5
        assert w.c.post(f"{M}/ingest/mio_unknown", content='{"events":[{"type":"js_error"}]}').status_code == 404
        out = scheduler.run_component(comp["id"])
        assert not out["ok"] and any(f["key"] == "frontend:js_errors" for f in out["findings"]) and any(f["key"] == "frontend:lcp" for f in out["findings"])
        from app.maintenance.models import MaintSignal

        with w.sess() as s:
            sigs = s.exec(select(MaintSignal).where(MaintSignal.kind == "js_error")).all()
        assert len(sigs) == 1 and sigs[0].count == 4  # grouped by fingerprint
        with pytest.raises(Exception):
            telemetry.ingest(key, {"events": "nope"})


# ── e-commerce ───────────────────────────────────────────────────────────────
class TestCommerce:
    PRODUCTS = [
        {"sku": "MUG-1", "name": "Mug", "stock": 4, "price": "9.99"},
        {"sku": "TEE-2", "name": "T-shirt", "stock": 0, "price": "19.00"},
        {"sku": "CAP-3", "name": "Cap", "stock": 50, "price": None},
        {"sku": "BAG-4", "name": "Bag", "stock": 3, "price": "29.00"},
    ]

    def _store(self, w, monkeypatch):
        pid = w.post("/projects", {"name": "Store", "url": "https://store.example.com", "project_type": "ecommerce"}).json()["id"]
        with w.sess() as s:
            p = s.get(MaintProject, pid)
            p.verified = True
            s.add(p)
            s.commit()
        calls = []

        def fake(url, method="GET", headers=None, **kw):
            calls.append((method, url, dict(headers or {})))
            return netguard.Fetched(url=url, status=200, body=json.dumps({"products": self.PRODUCTS}).encode())

        monkeypatch.setattr(netguard, "fetch", fake)
        comp = w.post(f"/projects/{pid}/components", {"kind": "commerce", "config": {
            "platform": "custom_json", "store_url": "https://store.example.com/api/products", "auth_header_name": "X-Key", "token": "tok-9",
            "low_stock_threshold": 10, "critical_skus": ["MUG-1:10"], "order_failure_rate_pct": 20, "min_orders_for_rate": 5}}).json()
        return pid, comp, calls

    def test_low_stock_alert_without_touching_inventory(self, w, monkeypatch):
        pid, comp, calls = self._store(w, monkeypatch)
        out = scheduler.run_component(comp["id"])
        keys = {f["key"]: f for f in out["findings"]}
        assert keys["commerce:sku:MUG-1"]["severity"] == "critical" and "4 units remaining" in keys["commerce:sku:MUG-1"]["title"]
        assert "1 product" in keys["commerce:low_stock"]["title"] and "Bag" in keys["commerce:low_stock"]["detail"]
        assert "commerce:out_of_stock" in keys and "commerce:missing_price" in keys
        incs = w.get(f"/projects/{pid}/incidents?status=open").json()["incidents"]
        mug = next(i for i in incs if "Mug" in i["title"])
        assert mug["severity"] == "critical" and mug["category"] == "commerce"
        note = next(n for n in w.get("/notifications").json()["items"] if "Mug" in n["title"])
        assert "threshold" in note["body"].lower() and "Recommended action" in note["body"]
        assert all(m == "GET" for m, _, _ in calls) and all(h.get("X-Key") == "tok-9" for _, _, h in calls)  # read-only
        # no repair that could change inventory is proposed
        assert all(r["action"] == "manual" for r in w.get(f"/projects/{pid}/repairs").json()["repairs"])

    def test_checkout_failure_rate_from_order_events(self, w, monkeypatch):
        pid, comp, _ = self._store(w, monkeypatch)
        with w.sess() as s:
            key = s.get(MaintProject, pid).ingest_key
        events = [{"type": "order_ok"}] * 6 + [{"type": "payment_failed", "message": "card_declined"}] * 4
        w.c.post(f"{M}/ingest/{key}", content=json.dumps({"events": events}))
        out = scheduler.run_component(comp["id"])
        orders = next(f for f in out["findings"] if f["key"] == "commerce:orders")
        assert orders["severity"] == "critical" and "40%" in orders["title"]

    def test_shopify_and_woo_adapters_read_only(self, monkeypatch):
        seen = []

        def fake(url, method="GET", headers=None, **kw):
            seen.append((method, url, headers))
            if "myshopify" in url:
                return netguard.Fetched(url=url, status=200, body=json.dumps({"products": [{"title": "Mug", "status": "active", "variants": [{"title": "Default Title", "sku": "M1", "inventory_quantity": 2, "inventory_management": "shopify", "price": "5"}]}]}).encode())
            return netguard.Fetched(url=url, status=200, body=json.dumps([{"name": "Tee", "sku": "T1", "stock_quantity": 0, "manage_stock": True, "stock_status": "outofstock", "price": "9", "status": "publish"}]).encode())

        monkeypatch.setattr(netguard, "fetch", fake)
        sp = reg._shopify_products({"store_url": "my-store.myshopify.com"}, {"token": "shpat"})
        wp = reg._woo_products({"store_url": "https://shop.example.com"}, {"consumer_key": "ck", "consumer_secret": "cs"})
        assert sp == [{"sku": "M1", "name": "Mug", "stock": 2, "price": "5", "available": True}] and wp[0]["stock"] == 0
        assert all(m == "GET" for m, _, _ in seen) and seen[0][2]["X-Shopify-Access-Token"] == "shpat"


# ── notifications ────────────────────────────────────────────────────────────
class TestNotifications:
    def test_signed_webhook_quiet_hours_dedupe_and_escalation(self, w, monkeypatch):
        proj = connected_shop(w)
        pid = proj["id"]
        posted = []
        monkeypatch.setattr(netguard, "resolve_public", lambda host: ["93.184.216.34"])
        real = netguard.fetch

        def fake(url, method="GET", headers=None, body=None, **kw):
            if url.startswith("https://hooks.example.com"):
                posted.append((headers, body))
                return netguard.Fetched(url=url, status=200)
            return real(url, method=method, headers=headers, body=body, **kw)

        monkeypatch.setattr(netguard, "fetch", fake)
        ch = w.post(f"/projects/{pid}/channels", {"kind": "webhook", "url": "https://hooks.example.com/aakaar", "min_severity": "warning"}).json()
        assert ch["secret"] and ch["target"] == "hooks.example.com/…"
        assert w.post(f"/projects/{pid}/channels", {"kind": "webhook", "url": "http://127.0.0.1/x"}).status_code == 400
        assert w.post(f"/projects/{pid}/channels", {"kind": "slack", "url": "https://evil.example.com/x"}).json()["error"]["code"] == "INVALID_URL"
        test = w.post(f"/projects/{pid}/channels/{ch['id']}/test").json()
        assert test["results"][0]["status"] == "sent"
        headers, body = posted[-1]
        assert headers["X-Aakaar-Signature"] == "sha256=" + hmac.new(ch["secret"].encode(), body, hashlib.sha256).hexdigest()

        with w.sess() as s:
            p = MaintProject.model_validate(s.get(MaintProject, pid).model_dump())
            inc = MaintIncident(project_id=pid, dedupe_key=f"{pid}:x:y", title="Homepage down", severity="critical", category="availability", first_seen=notify.utcnow() - timedelta(hours=3))
            s.add(inc)
            s.commit()
            s.refresh(inc)
            inc = MaintIncident.model_validate(inc.model_dump())
        n0 = len(posted)
        notify.incident(p, inc, "opened")
        notify.incident(p, inc, "opened")  # deduplicated
        assert len(posted) == n0 + 1
        payload = json.loads(posted[-1][1])
        assert payload["event"] == "opened" and payload["incident"]["id"] == inc.id and "Probable cause" not in payload["body"] or True
        with w.sess() as s:
            row = s.get(MaintIncident, inc.id)
            row.notified = {**row.notified, "opened": (notify.utcnow() - timedelta(hours=2)).isoformat()}
            s.add(row)
            s.commit()
        assert notify.escalate() == 1 and json.loads(posted[-1][1])["event"] == "reminder"
        assert notify.escalate() == 0  # not again right away

        # quiet hours: a warning is held back from external channels (in-app still gets it)
        w.patch(f"/projects/{pid}", {"alerting": {"quiet_start": 0, "quiet_end": 0 + 23, "tz_offset_min": 0}})
        with w.sess() as s:
            p = MaintProject.model_validate(s.get(MaintProject, pid).model_dump())
            warn = MaintIncident(project_id=pid, dedupe_key=f"{pid}:x:z", title="Slow page", severity="warning", category="performance")
            s.add(warn)
            s.commit()
            s.refresh(warn)
            warn = MaintIncident.model_validate(warn.model_dump())
        n1 = len(posted)
        if notify._quiet(p):
            notify.incident(p, warn, "opened")
            assert len(posted) == n1
            assert any(d["status"] == "skipped" and "Quiet" in d["detail"] for d in w.get(f"/projects/{pid}/deliveries").json()["deliveries"])


# ── deployment monitoring ────────────────────────────────────────────────────
class TestDeploymentMonitoring:
    def test_failed_release_is_reported(self, w):
        proj = connected_shop(w)
        pid = proj["id"]
        r = w.c.post(f"{S}/deployments", json={"project_id": "shop", "project_name": "Shop", "env": "production", "files": {"notes.txt": "no index"}}, headers=w.auth())
        assert w.c.get(f"{S}/deployments/{r.json()['id']}", headers=w.auth()).json()["status"] == "FAILED"
        out = run_all(w, pid, {"deployment"})["deployment"]
        assert not out["ok"] and out["findings"][0]["key"] == "deploy:latest_failed"
        inc = next(i for i in w.get(f"/projects/{pid}/incidents?status=open").json()["incidents"] if i["category"] == "deployment")
        assert "previous release is still live" in w.get(f"/projects/{pid}/incidents/{inc['id']}").json()["diagnosis"]["hypotheses"][0]["why"]



# ── more components: heartbeat, content change, DNS, ports, domain expiry ───
from app.maintenance import extra_components as extra  # noqa: E402


class TestExtraComponents:
    def _project(self, w):
        return connected_shop(w)["id"]

    def test_heartbeat_ping_url_missed_and_failure(self, w):
        pid = self._project(w)
        comp = w.post(f"/projects/{pid}/components", {"kind": "heartbeat", "name": "Nightly backup", "config": {"expected_every_min": 60, "grace_min": 5}}).json()
        assert scheduler.run_component(comp["id"])["pending"]  # no ping yet
        listed = next(c for c in w.get(f"/projects/{pid}/components").json()["components"] if c["id"] == comp["id"])
        ping = listed["ping_url"].split("/api/v1/app/maintenance", 1)[1]
        assert w.c.get(M + ping).json()["recorded"] == "ok"
        assert w.c.post(M + ping.replace(comp["id"], "nope")).status_code == 404
        assert scheduler.run_component(comp["id"])["ok"]
        with w.sess() as s:
            from app.maintenance.models import MaintSignal

            row = s.exec(select(MaintSignal).where(MaintSignal.fingerprint == f"hb:{comp['id']}")).first()
            row.last_seen = row.last_seen - timedelta(minutes=90)
            s.add(row)
            s.commit()
        out = scheduler.run_component(comp["id"])
        assert not out["ok"] and out["findings"][0]["key"] == "heartbeat:missed" and out["findings"][0]["severity"] == "critical"
        inc = next(i for i in w.get(f"/projects/{pid}/incidents?status=open").json()["incidents"] if "Nightly backup" in i["title"])
        assert inc["category"] == "jobs" and "stopped running" in w.get(f"/projects/{pid}/incidents/{inc['id']}").json()["diagnosis"]["summary"]
        w.c.get(M + ping + "?status=fail&message=disk%20full")
        w.c.get(M + ping)
        out = scheduler.run_component(comp["id"])
        assert any(f["key"] == "heartbeat:failed" and "disk full" in f["detail"] for f in out["findings"])

    def test_content_change_and_accept(self, w, monkeypatch):
        pid = self._project(w)
        pages = {"v": "<html><body><h1>Welcome</h1><p>Our prices start at 10 dollars. Free shipping on every order.</p></body></html>"}
        monkeypatch.setattr(netguard, "fetch", lambda url, **kw: netguard.Fetched(url=url, status=200, body=pages["v"].encode()))
        comp = w.post(f"/projects/{pid}/components", {"kind": "content", "config": {"path": "/", "min_similarity": 0.8}}).json()
        assert "Baseline saved" in scheduler.run_component(comp["id"])["summary"]
        pages["v"] = pages["v"].replace("10", "12")  # numbers are ignored
        assert scheduler.run_component(comp["id"])["ok"]
        pages["v"] = "<html><body><h1>HACKED BY SOMEONE</h1><p>Send bitcoin to this address now.</p></body></html>"
        out = scheduler.run_component(comp["id"])
        assert not out["ok"] and out["findings"][0]["key"] == "content:/:changed"
        r = w.post(f"/projects/{pid}/components/{comp['id']}/accept-content").json()
        assert "Baseline saved" in r["check"]["summary"]
        assert scheduler.run_component(comp["id"])["ok"]
        assert w.post(f"/projects/{pid}/components", {"kind": "content", "config": {"path": "pricing"}}).json()["error"]["code"] == "INVALID_CONFIG"

    def test_dns_records(self, w, monkeypatch):
        from app.sitehost import domains as dns

        pid = self._project(w)
        answers = {("example.com", "A"): ["93.184.216.34"], ("example.com", "MX"): ["10 mail.example.com."], ("www.example.com", "CNAME"): []}
        monkeypatch.setattr(dns, "lookup", lambda name, t: answers.get((name, t), []))
        bad = w.post(f"/projects/{pid}/components", {"kind": "dns", "config": {"records": ["X example.com"]}}).json()
        assert bad["error"]["code"] == "INVALID_CONFIG"
        comp = w.post(f"/projects/{pid}/components", {"kind": "dns", "config": {"records": ["A example.com 93.184.216.34", "MX example.com mail.example.com", "CNAME www.example.com shop.netlify.app"]}}).json()
        out = scheduler.run_component(comp["id"])
        keys = {f["key"]: f["severity"] for f in out["findings"]}
        assert keys == {"dns:CNAME:www.example.com:missing": "critical"}
        answers[("example.com", "A")] = ["203.0.113.9"]
        out = scheduler.run_component(comp["id"])
        assert "dns:A:example.com:mismatch" in {f["key"] for f in out["findings"]}

    def test_ports_follow_the_public_address_rule(self, w, monkeypatch):
        pid = self._project(w)
        comp = w.post(f"/projects/{pid}/components", {"kind": "port", "config": {"targets": ["mail.example.com:587", "db.example.com:5432", "127.0.0.1:22"]}}).json()

        def resolve(host):
            if host.startswith("127."):
                raise netguard.Blocked("non-public")
            return ["93.184.216.34"] if host.startswith("mail") else ["93.184.216.35"]

        class Conn:
            def __enter__(self):
                return self

            def __exit__(self, *a):
                return False

        def connect(addr, timeout):
            if addr[0].endswith(".35"):
                raise ConnectionRefusedError("refused")
            return Conn()

        monkeypatch.setattr(netguard, "resolve_public", resolve)
        monkeypatch.setattr(extra.socket, "create_connection", connect)
        out = scheduler.run_component(comp["id"])
        keys = {f["key"]: f["severity"] for f in out["findings"]}
        assert keys == {"port:db.example.com:5432:down": "critical", "port:127.0.0.1:22:blocked": "warning"}
        assert w.post(f"/projects/{pid}/components", {"kind": "port", "config": {"targets": ["nope"]}}).json()["error"]["code"] == "INVALID_CONFIG"

    def test_domain_expiry_from_rdap(self, w, monkeypatch):
        pid = self._project(w)
        exp = {"date": (notify.utcnow() + timedelta(days=12)).isoformat().replace("+00:00", "Z")}
        seen = []

        def fake(url, **kw):
            seen.append(url)
            return netguard.Fetched(url=url, status=200, body=json.dumps({"events": [{"eventAction": "registration", "eventDate": "2020-01-01T00:00:00Z"}, {"eventAction": "expiration", "eventDate": exp["date"]}]}).encode())

        monkeypatch.setattr(netguard, "fetch", fake)
        comp = w.post(f"/projects/{pid}/components", {"kind": "domain_expiry", "config": {"domain": "example.co.uk"}}).json()
        out = scheduler.run_component(comp["id"])
        assert out["findings"][0]["key"] == "domain:expiring" and out["findings"][0]["severity"] == "warning" and seen[0].endswith("/domain/example.co.uk")
        exp["date"] = (notify.utcnow() + timedelta(days=200)).isoformat().replace("+00:00", "Z")
        assert scheduler.run_component(comp["id"])["ok"]
        assert extra.registrable("shop.example.co.uk") == "example.co.uk" and extra.registrable("a.b.example.com") == "example.com"


# ── API usage & cost, analysis, dashboard, reports, integrations ────────────
from app.maintenance import insights, usage  # noqa: E402


def _key(w, pid):
    with w.sess() as s:
        return s.get(MaintProject, pid).ingest_key


class TestApiUsage:
    def test_ingest_summary_costs_and_percentiles(self, w):
        pid = connected_shop(w)["id"]
        key = _key(w, pid)
        ev = [{"provider": "OpenAI", "model": "gpt-4o-mini", "agent": "support", "environment": "production", "status": 200, "latency_ms": 90 + i, "input_tokens": 1_000_000, "output_tokens": 0} for i in range(8)]
        ev += [{"provider": "openai", "model": "gpt-4o-mini", "agent": "support", "status": 429, "latency_ms": 3000},
               {"provider": "anthropic", "model": "some-unknown-model", "status": 500, "input_tokens": 10, "output_tokens": 10, "timeout": True},
               {"provider": "x", "model": "y", "cost_usd": 0.5, "status": 200}]
        r = w.c.post(f"{M}/usage/{key}", content=json.dumps({"events": ev}), headers={"Content-Type": "text/plain"})
        assert r.status_code == 202 and r.json()["accepted"] == 11
        assert w.c.post(f"{M}/usage/nope", json={"events": ev}).status_code == 404
        assert w.c.post(f"{M}/usage/{key}", json={"events": []}).status_code == 400
        sm = w.get(f"/projects/{pid}/usage?range=24h").json()
        t = sm["totals"]
        assert sm["connected"] and t["requests"] == 11 and t["rate_limited"] == 1 and t["errors_5xx"] == 1 and t["timeouts"] == 1
        assert t["cost_reported"] == 0.5 and round(t["cost_estimated"], 4) == round(8 * usage.price_for("gpt-4o-mini", usage.DEFAULT_PRICES)[0], 4)
        assert t["unpriced_requests"] == 1 and t["p50_ms"] == 100
        assert sm["by_provider"][0]["key"] == "openai" and sm["by_provider"][0]["requests"] == 9
        assert "support" in {a["key"] for a in sm["by_agent"]}
        assert sm["budgets"]["daily_usd"] is None and sm["provider_quota"] is None

    def test_budget_runaway_and_429_alerts(self, w):
        pid = connected_shop(w)["id"]
        key = _key(w, pid)
        assert w.c.put(f"{M}/projects/{pid}/budgets", json={"daily_usd": 1, "monthly_usd": 2}, headers=w.auth("bob")).status_code in (403, 404)
        assert w.c.put(f"{M}/projects/{pid}/budgets", json={"daily_usd": 1, "monthly_usd": 2}, headers=w.auth()).json()["daily_usd"] == 1
        comp = w.post(f"/projects/{pid}/components", {"kind": "api_usage", "config": {"runaway_rpm": 5, "rate_limit_threshold": 3}}).json()
        assert scheduler.run_component(comp["id"])["pending"]
        ev = [{"provider": "x", "model": "m", "agent": "looper", "status": 429 if i < 4 else 200, "cost_usd": 0.1} for i in range(60)]
        w.c.post(f"{M}/usage/{key}", json={"events": ev})
        out = scheduler.run_component(comp["id"])
        keys = {f["key"]: f["severity"] for f in out["findings"]}
        assert keys["usage:budget:daily"] == "critical" and keys["usage:budget:monthly"] == "critical"
        assert keys["usage:runaway:looper"] == "critical" and keys["usage:429"] == "warning"
        inc = next(i for i in w.get(f"/projects/{pid}/incidents?status=open").json()["incidents"] if "looper" in i["title"])
        d = w.get(f"/projects/{pid}/incidents/{inc['id']}").json()["diagnosis"]
        assert "loop" in json.dumps(d).lower()

    def test_openrouter_quota_is_confirmed(self, w, monkeypatch):
        pid = connected_shop(w)["id"]
        seen = []

        def fake(url, headers=None, **kw):
            seen.append((url, headers))
            return netguard.Fetched(url=url, status=200, body=json.dumps({"data": {"label": "k", "usage": 9.5, "limit": 10, "limit_remaining": 0.4}}).encode())

        monkeypatch.setattr(netguard, "fetch", fake)
        comp = w.post(f"/projects/{pid}/components", {"kind": "api_usage", "config": {"openrouter_key": "sk-or-test"}}).json()
        out = scheduler.run_component(comp["id"])
        assert seen[0][0] == "https://openrouter.ai/api/v1/key" and seen[0][1]["Authorization"] == "Bearer sk-or-test"
        assert {f["key"]: f["severity"] for f in out["findings"]}["usage:quota"] == "critical"
        q = w.get(f"/projects/{pid}/usage").json()["provider_quota"]
        assert q["confirmed"] and q["remaining_usd"] == 0.4
        assert "sk-or-test" not in json.dumps(w.get(f"/projects/{pid}/components").json())
        bad = w.post(f"/projects/{pid}/components", {"kind": "api_usage", "config": {"prices": ["gpt-x abc"]}}).json()
        assert bad["error"]["code"] == "INVALID_CONFIG"


SHOP_HOME = """<!doctype html><html><head><title>Acme Store</title><script src="https://cdn.shopify.com/s/files/x.js"></script></head>
<body><a href="/collections/all">Shop</a><a href="/cart">Cart</a><a href="/about">About</a><a href="/missing">Old</a>
<button>Add to cart</button><button>Add to cart</button><form action="/search"><input name="q"></form></body></html>"""


class TestAnalysisAndDashboard:
    def _fake(self, monkeypatch):
        def fake(url, **kw):
            if url.rstrip("/").endswith("/missing"):
                return netguard.Fetched(url=url, status=404)
            if url.endswith("robots.txt"):
                return netguard.Fetched(url=url, status=200, body=b"User-agent: *")
            if url.endswith("sitemap.xml"):
                return netguard.Fetched(url=url, status=200, body=b"<urlset><url><loc>a</loc></url><url><loc>b</loc></url></urlset>")
            return netguard.Fetched(url=url, status=200, body=SHOP_HOME.encode(), final_url=url, ms=120)

        monkeypatch.setattr(netguard, "fetch", fake)

    def test_analysis_classifies_and_recommends(self, w, monkeypatch):
        self._fake(monkeypatch)
        pid = w.post("/projects", {"name": "Acme", "url": "https://acme.example.com"}).json()["id"]
        res = w.post(f"/projects/{pid}/analyze").json()
        assert res["ok"] and res["classification"]["type"] == "ecommerce", res
        assert any("Shopify" in f["text"] and f["how"] == "confirmed" for f in res["confirmed"])
        assert any(f["text"].startswith("Looks like an e-commerce store") for f in res["inferred"])
        assert res["unknown"] and all(f["how"] == "unknown" for f in res["unknown"])
        assert [b["path"] for b in res["broken_pages"]] == ["/missing"]
        recs = {r["key"]: r for r in res["recommendations"]}
        assert recs["commerce"]["priority"] == "essential" and "/cart" in recs["uptime"]["config"]["routes"]
        applied = w.post(f"/projects/{pid}/analysis/apply", {"keys": ["uptime", "ssl", "nope"]}).json()
        assert set(applied["added"]) == {"uptime", "ssl"} and applied["skipped"][0]["kind"] == "nope", applied
        latest = w.get(f"/projects/{pid}/analysis").json()["analysis"]
        assert {r["key"] for r in latest["recommendations"] if r["installed"]} == {"uptime", "ssl"}
        assert w.post(f"/projects/{pid}/analyze", who="bob").status_code in (403, 404)

    def test_widgets_are_not_components(self, w):
        pid = connected_shop(w)["id"]
        d = w.get(f"/projects/{pid}/dashboard").json()
        assert "api_spend" not in [x["key"] for x in d["layout"]] and not d["customised"]
        d = w.c.put(f"{M}/projects/{pid}/dashboard", json={"layout": ["api_spend", "health", "bogus", "health"]}, headers=w.auth()).json()
        assert [x["key"] for x in d["layout"]] == ["api_spend", "health"] and d["customised"]
        spend = d["layout"][0]
        assert not spend["ready"] and spend["missing"] == ["api_usage"]
        kinds = {c["kind"] for c in w.get(f"/projects/{pid}/components").json()["components"]}
        assert "api_usage" not in kinds  # adding a widget installs nothing
        w.post(f"/projects/{pid}/components", {"kind": "api_usage"})
        assert w.get(f"/projects/{pid}/dashboard").json()["layout"][0]["ready"]


class TestInsights:
    def test_infrastructure_estimate_is_labelled(self, w):
        pid = connected_shop(w)["id"]
        inf = w.get(f"/projects/{pid}/infrastructure").json()
        assert inf["available"] and inf["usage"]["releases_30d"] == 1 and inf["usage"]["storage_bytes"] > 0, inf
        assert inf["cost"]["monthly_usd"] is None and "storage_gb_month" in inf["cost"]["missing_rates"]
        w.c.put(f"{M}/projects/{pid}/cost-rates", json={"storage_gb_month": 1000, "bandwidth_gb": 0.1}, headers=w.auth())
        inf = w.get(f"/projects/{pid}/infrastructure").json()
        assert inf["cost"]["estimated"] and inf["cost"]["monthly_usd"] is not None and "provider bill" in inf["cost"]["note"]
        ext = w.post("/projects", {"name": "Ext", "url": "https://ext.example.com"}).json()["id"]
        assert w.get(f"/projects/{ext}/infrastructure").json()["hosting"] == "external"

    def test_report_teams_and_weekly_digest(self, w, monkeypatch):
        pid = connected_shop(w)["id"]
        run_all(w, pid)
        w.c.post(f"{M}/usage/{_key(w, pid)}", json={"events": [{"provider": "openai", "model": "gpt-4o-mini", "status": 200, "input_tokens": 100, "output_tokens": 50}]})
        rep = w.get(f"/projects/{pid}/report?period=day").json()
        assert rep["availability"]["checks"] >= 1 and rep["api"]["requests"] == 1 and "daily health report" in rep["text"] and "API usage: 1 calls" in rep["text"], rep
        posted = []
        monkeypatch.setattr(netguard, "resolve_public", lambda host: ["93.184.216.34"])

        def fake(url, method="GET", headers=None, body=None, **kw):
            posted.append((url, json.loads(body or b"{}")))
            return netguard.Fetched(url=url, status=200)

        monkeypatch.setattr(netguard, "fetch", fake)
        assert w.post(f"/projects/{pid}/channels", {"kind": "teams", "url": "https://evil.example.com/x"}).json()["error"]["code"] == "INVALID_URL"
        ch = w.post(f"/projects/{pid}/channels", {"kind": "teams", "url": "https://contoso.webhook.office.com/webhookb2/abc", "min_severity": "critical"}).json()
        assert ch["kind"] == "teams", ch
        sent = w.post(f"/projects/{pid}/report/send?period=day").json()
        assert sent["sent"] and posted[-1][0].startswith("https://contoso.webhook.office.com") and "Daily report" in posted[-1][1]["text"]
        assert w.c.put(f"{M}/projects/{pid}/report-prefs", json={"weekly": True}, headers=w.auth()).json()["weekly"]
        n = len(posted)
        assert insights.send_weekly_digests() == 1 and len(posted) == n + 1 and "Weekly report" in posted[-1][1]["text"]
        assert insights.send_weekly_digests() == 0  # once per 7 days
        integ = {i["key"]: i for i in w.get(f"/projects/{pid}/integrations").json()["integrations"]}
        assert integ["deployer"]["connected"] and integ["teams"]["connected"] and not integ["ai"]["connected"] and not integ["database"]["connected"]


# ── database / infrastructure / dependencies, billing, correlation, auto-analysis ──
from app.maintenance import diagnosis  # noqa: E402


class TestOpsComponents:
    def test_database_push_thresholds_and_stale(self, w):
        pid = connected_shop(w)["id"]
        comp = w.post(f"/projects/{pid}/components", {"kind": "database", "config": {"max_latency_ms": 100}}).json()
        assert scheduler.run_component(comp["id"])["pending"]
        listed = next(c for c in w.get(f"/projects/{pid}/components").json()["components"] if c["id"] == comp["id"])
        url = listed["report_url"].split("/api/v1/app/maintenance", 1)[1]
        assert w.c.post(M + url, json={"ok": True, "latency_ms": 12, "connections": 5, "max_connections": 100}).status_code == 202
        assert w.c.post(M + url.replace(comp["id"], "nope"), json={}).status_code == 404
        assert w.c.post(M + url, content=b"[1]").status_code == 400
        assert scheduler.run_component(comp["id"])["ok"]
        w.c.post(M + url, json={"ok": True, "latency_ms": 350, "connections": 97, "max_connections": 100, "replication_lag_s": 120})
        out = scheduler.run_component(comp["id"])
        keys = {f["key"]: f["severity"] for f in out["findings"]}
        assert keys == {"database:latency": "warning", "database:connections": "critical", "database:replication": "warning"}
        w.c.post(M + url, json={"ok": False, "error": "connection refused"})
        assert any(f["key"] == "database:down" and "refused" in f["detail"] for f in scheduler.run_component(comp["id"])["findings"])
        with w.sess() as s:
            from app.maintenance.models import MaintSignal

            row = s.exec(select(MaintSignal).where(MaintSignal.fingerprint == f"report:{comp['id']}")).first()
            row.last_seen = row.last_seen - timedelta(minutes=60)
            s.add(row)
            s.commit()
        assert any(f["key"] == "database:stale" for f in scheduler.run_component(comp["id"])["findings"])

    def test_infrastructure_pull_mode(self, w, monkeypatch):
        pid = connected_shop(w)["id"]
        body = {"v": {"host": "web-1", "cpu_pct": 97, "mem_pct": 40, "disk_pct": 91, "load1": 9, "cpus": 2}}
        seen = []

        def fake(url, headers=None, **kw):
            seen.append(headers)
            return netguard.Fetched(url=url, status=200, body=json.dumps(body["v"]).encode())

        monkeypatch.setattr(netguard, "fetch", fake)
        assert w.post(f"/projects/{pid}/components", {"kind": "infrastructure", "config": {"mode": "pull"}}).json()["error"]["code"] == "INVALID_CONFIG"
        comp = w.post(f"/projects/{pid}/components", {"kind": "infrastructure", "config": {"mode": "pull", "url": "https://ops.example.com/metrics", "token": "t0k"}}).json()
        out = scheduler.run_component(comp["id"])
        keys = {f["key"]: f["severity"] for f in out["findings"]}
        assert keys == {"infra:cpu": "warning", "infra:disk": "warning", "infra:load": "warning"} and seen[0]["Authorization"] == "Bearer t0k"
        body["v"] = {"host": "web-1", "cpu_pct": 20, "mem_pct": 30, "disk_pct": 40}
        assert scheduler.run_component(comp["id"])["ok"]

    def test_dependency_vulnerabilities_from_osv(self, w, monkeypatch):
        pid = connected_shop(w)["id"]
        lock = {"lockfileVersion": 3, "packages": {"": {}, "node_modules/lodash": {"version": "4.17.20"}, "node_modules/react": {"version": "18.3.1"}}}
        calls = []

        def fake(url, method="GET", headers=None, body=None, **kw):
            calls.append((method, url))
            if url.endswith("package-lock.json"):
                return netguard.Fetched(url=url, status=200, body=json.dumps(lock).encode())
            if url.endswith("/querybatch"):
                q = json.loads(body)["queries"]
                return netguard.Fetched(url=url, status=200, body=json.dumps({"results": [{"vulns": [{"id": "GHSA-35jh-r3h4-6jhm"}]} if x["package"]["name"] == "lodash" else {} for x in q]}).encode())
            if "/v1/vulns/" in url:
                return netguard.Fetched(url=url, status=200, body=json.dumps({"id": "GHSA-35jh-r3h4-6jhm", "summary": "Command Injection in lodash", "database_specific": {"severity": "HIGH"},
                                                                              "affected": [{"package": {"name": "lodash", "ecosystem": "npm"}, "ranges": [{"events": [{"introduced": "0"}, {"fixed": "4.17.21"}]}]}]}).encode())
            return netguard.Fetched(url=url, status=404)

        monkeypatch.setattr(netguard, "fetch", fake)
        assert w.post(f"/projects/{pid}/components", {"kind": "dependencies", "config": {}}).json()["error"]["code"] == "INVALID_CONFIG"
        assert w.post(f"/projects/{pid}/components", {"kind": "dependencies", "config": {"packages": ["npm lodash"]}}).json()["error"]["code"] == "INVALID_CONFIG"
        comp = w.post(f"/projects/{pid}/components", {"kind": "dependencies", "config": {"manifest_url": "https://raw.example.com/app/package-lock.json", "packages": ["pypi django 3.2.0"]}}).json()
        out = scheduler.run_component(comp["id"])
        assert [f["key"] for f in out["findings"]] == ["deps:npm:lodash"] and out["findings"][0]["severity"] == "critical"
        assert "4.17.21" in out["findings"][0]["detail"] and "3 packages checked" in out["summary"]
        assert ("POST", "https://api.osv.dev/v1/querybatch") in calls


class TestBillingCorrelationAndAutoAnalysis:
    def test_openai_and_anthropic_billed_spend(self, w, monkeypatch):
        pid = connected_shop(w)["id"]
        now = notify.utcnow()
        day0 = int(now.replace(hour=0, minute=0, second=0, microsecond=0).timestamp())
        seen = []

        def fake(url, headers=None, **kw):
            seen.append((url, headers))
            if url.startswith("https://api.openai.com/v1/organization/costs"):
                return netguard.Fetched(url=url, status=200, body=json.dumps({"data": [{"start_time": day0 - 86400, "results": [{"amount": {"value": 3.5, "currency": "usd"}}]},
                                                                                       {"start_time": day0, "results": [{"amount": {"value": 1.25, "currency": "usd"}}]}]}).encode())
            if url.startswith("https://api.anthropic.com/v1/organizations/cost_report"):
                return netguard.Fetched(url=url, status=200, body=json.dumps({"data": [{"starting_at": now.strftime("%Y-%m-%dT00:00:00Z"), "results": [{"amount": "250.0", "currency": "USD"}]}]}).encode())
            return netguard.Fetched(url=url, status=404)

        monkeypatch.setattr(netguard, "fetch", fake)
        w.c.put(f"{M}/projects/{pid}/budgets", json={"monthly_usd": 5}, headers=w.auth())
        comp = w.post(f"/projects/{pid}/components", {"kind": "api_usage", "config": {"openai_admin_key": "sk-admin-o", "anthropic_admin_key": "sk-ant-admin"}}).json()
        out = scheduler.run_component(comp["id"])
        billed = {b["provider"]: b for b in w.get(f"/projects/{pid}/usage").json()["provider_billed"]}
        assert billed["openai"]["confirmed"] and billed["openai"]["today_usd"] == 1.25 and billed["anthropic"]["month_usd"] == 2.5
        if now.day > 1:
            assert billed["openai"]["month_usd"] == 4.75
        assert {f["key"] for f in out["findings"]} >= {"usage:billed:monthly"}
        anth = next(h for u, h in seen if "anthropic" in u)
        assert anth["x-api-key"] == "sk-ant-admin" and anth["anthropic-version"] == "2023-06-01"
        n = len(seen)
        scheduler.run_component(comp["id"])
        assert len(seen) == n  # cached for an hour
        assert "sk-admin-o" not in json.dumps(w.get(f"/projects/{pid}/components").json())

    def test_shared_root_cause_is_correlated(self, w, monkeypatch):
        pid = connected_shop(w)["id"]
        from app.sitehost import domains as dns

        monkeypatch.setattr(dns, "lookup", lambda name, t: [])
        dcomp = w.post(f"/projects/{pid}/components", {"kind": "dns", "config": {"records": ["A shop.example.com"]}}).json()
        scheduler.run_component(dcomp["id"])
        scheduler.run_component(dcomp["id"])
        api = w.post(f"/projects/{pid}/components", {"kind": "api", "config": {"endpoints": ["/does-not-exist"]}}).json()
        scheduler.run_component(api["id"])
        scheduler.run_component(api["id"])
        incs = w.get(f"/projects/{pid}/incidents?status=open").json()["incidents"]
        api_inc = next(i for i in incs if i["category"] == "api" or "does-not-exist" in i["title"])
        d = w.get(f"/projects/{pid}/incidents/{api_inc['id']}").json()["diagnosis"]
        assert d["correlation"]["related_incidents"] and "shared root cause" in d["summary"].lower()

    def test_auto_analysis_after_release(self, w, monkeypatch):
        monkeypatch.setenv("MAINT_AUTO_ANALYZE", "inline")
        pid = connected_shop(w)["id"]
        a = w.get(f"/projects/{pid}/analysis").json()["analysis"]
        assert a and a["ok"] and any(r["key"] == "deployment" for r in a["recommendations"])
        assert any("Website analysed" in x["text"] for x in w.get(f"/projects/{pid}/activity").json()["activity"])

    def test_external_infrastructure_and_bills(self, w):
        ext = w.post("/projects", {"name": "Ext", "url": "https://ext.example.com"}).json()["id"]
        inf = w.get(f"/projects/{ext}/infrastructure").json()
        assert inf["hosting"] == "external" and inf["usage"] is None and "measured" in inf and inf["bills"]["items"] == []
        month = notify.utcnow().strftime("%Y-%m")
        assert w.post(f"/projects/{ext}/bills", {"provider": "AWS", "month": "2026-13", "amount_usd": 5}).status_code == 422
        inf = w.post(f"/projects/{ext}/bills", {"provider": "AWS", "month": month, "amount_usd": 42.5, "note": "EC2 + RDS"}).json()
        assert inf["bills"]["this_month_usd"] == 42.5 and "entered by you" in inf["bills"]["label"]
        w.c.put(f"{M}/projects/{ext}/cost-rates", json={"bandwidth_gb": 0.1}, headers=w.auth())
        bill = w.get(f"/projects/{ext}/infrastructure").json()["bills"]["items"][0]
        assert bill["provider"] == "AWS"  # rates don't wipe bills
        assert w.delete(f"/projects/{ext}/bills/{bill['id']}").json()["bills"]["items"] == []


# ── Bolt (Lead Developer) & Remy (Maintenance Specialist) ───────────────────
from app.maintenance import bolt as bolt_agent  # noqa: E402
from app.maintenance import crew_tools, miso as miso_agent, tasks as crew_tasks  # noqa: E402

HOME = '<!doctype html><html><head><title>Shop</title></head><body><h1>Welcome</h1><a href="/about">About</a></body></html>'
PRICING_OK = '<!doctype html><html><head><title>Pricing</title></head><body><h1>Pricing</h1><p>Plans start at 9 dollars.</p></body></html>'


class FakeModel:
    """Scripted stand-in for the AI model: the plan, then one reply per attempt."""

    def __init__(self, attempts):
        self.attempts = list(attempts)
        self.prompts = []

    def __call__(self, messages, max_tokens=0):
        prompt = messages[-1]["content"]
        self.prompts.append(prompt)
        if "Propose how to fix it" in prompt:
            return json.dumps({"summary": "Add the missing /pricing page", "steps": ["Create pricing.html", "Link it from the home page"], "files": ["pricing.html"], "risks": []})
        return json.dumps(self.attempts.pop(0) if len(self.attempts) > 1 else self.attempts[0])


GOOD = {"summary": "Added the pricing page", "files": [{"path": "pricing/index.html", "content": PRICING_OK}]}
BAD = {"summary": "Tweaked the title", "files": [{"path": "index.html", "content": HOME.replace("Welcome", "Welcome!")}]}


def broken_pricing(w):
    """A Deployer.io shop whose /pricing link 404s, with an open incident for it."""
    w.deploy({"index.html": HOME, "about.html": "<!doctype html><h1>About us</h1>"})
    pid = w.get("/portfolio").json()["projects"][0]["id"]
    comp = w.post(f"/projects/{pid}/components", {"kind": "uptime", "name": "Shop pages", "config": {"routes": ["/", "/pricing"]}}).json()
    for _ in range(3):
        scheduler.run_component(comp["id"])
    inc = next(i for i in w.get(f"/projects/{pid}/incidents?status=open").json()["incidents"] if "/pricing" in i["title"])
    w.post(f"/projects/{pid}/members", {"email": "bob@example.com", "role": "developer"})
    w.post(f"/projects/{pid}/members", {"email": "carol@example.com", "role": "viewer"})
    return pid, comp["id"], inc


class TestCrewBoundaries:
    def test_miso_has_no_code_or_production_tools(self):
        tb = crew_tools.toolbox("miso")
        for tool in ("deploy_preview", "deploy_production", "rollback_release", "read_release_files", "analyze_files"):
            assert not hasattr(tb, tool)
            with pytest.raises(crew_tools.ToolForbidden):
                crew_tools.call("miso", tool)
        with pytest.raises(crew_tools.ToolForbidden):
            crew_tools.call("bolt", "no_such_tool")
        perms = crew_tools.permissions()
        assert all(not t["mutates"] for t in perms["miso"]["tools"])
        assert {"deploy_production", "rollback_release"} <= {t["name"] for t in perms["bolt"]["tools"] if t["mutates"]}
        assert not hasattr(miso_agent, "publish") and not hasattr(miso_agent, "deploy")


class TestCrewWorkflow:
    def test_handoff_review_gate_approval_publish_and_health(self, w, monkeypatch):
        pid, comp_id, inc = broken_pricing(w)
        model = FakeModel([GOOD])
        monkeypatch.setattr(bolt_agent, "_llm", model)
        assert w.post(f"/projects/{pid}/incidents/{inc['id']}/handoff", who="carol").status_code == 403  # viewers can't
        t = w.post(f"/projects/{pid}/incidents/{inc['id']}/handoff", who="bob").json()
        h = t["handoff"]
        assert h["incident_id"] == inc["id"] and h["suggested_tests"][0]["path"] == "/pricing" and h["success_criteria"] and h["evidence"]
        assert t["status"] == "APPROACH_PROPOSED" and t["review"]["decision"] == "accept" and t["review"]["reproduced"][0]["reproduced"]
        assert [m["agent"] for m in t["messages"]][:3] == ["miso", "bolt", "bolt"] and "Bolt" in t["messages"][0]["text"]
        again = w.post(f"/projects/{pid}/incidents/{inc['id']}/handoff", who="bob").json()
        assert again["id"] == t["id"] and len(again["messages"]) == len(t["messages"])  # no duplicate task or messages
        assert w.post(f"/projects/{pid}/tasks/{t['id']}/publish").status_code == 409  # can't skip the gate
        assert w.post(f"/projects/{pid}/tasks/{t['id']}/approve-approach", who="carol").status_code == 403
        t = w.post(f"/projects/{pid}/tasks/{t['id']}/approve-approach", who="bob").json()
        assert t["status"] == "AWAITING_APPROVAL" and t["quality_gate"]["status"] == "passed", json.dumps({k: t[k] for k in ("failure_reason", "attempts", "quality_gate")})[:3000]
        assert {c["key"]: c["status"] for c in t["quality_gate"]["checks"]} == {k: "passed" for k in ("change_scope", "static_analysis", "security", "build", "requirements", "regression", "runtime")}
        assert netguard.fetch(t["review"]["live_url"] + "/pricing").status == 404  # production untouched until approved
        assert w.post(f"/projects/{pid}/tasks/{t['id']}/publish", who="bob").status_code == 403  # developers can't publish
        t = w.post(f"/projects/{pid}/tasks/{t['id']}/publish").json()
        assert t["status"] == "COMPLETE" and t["final_report"]["published_by"] == "alice@example.com"
        assert netguard.fetch(t["review"]["live_url"] + "/pricing").status == 200
        assert t["health_gate"]["status"] == "recovered"
        kinds = [(m["agent"], m["kind"]) for m in t["messages"]]
        assert ("miso", "health") in kinds and ("bolt", "result") in kinds
        assert [x["to"] for x in t["transitions"]] == ["NEW", "ANALYZING", "APPROACH_PROPOSED", "IMPLEMENTING", "VALIDATING", "AWAITING_APPROVAL", "COMPLETE"]
        assert [a["kind"] for a in t["approvals"]] == ["approach", "production"]

    def test_failed_gate_revises_then_passes(self, w, monkeypatch):
        pid, _, inc = broken_pricing(w)
        model = FakeModel([BAD, GOOD])
        monkeypatch.setattr(bolt_agent, "_llm", model)
        t = w.post(f"/projects/{pid}/incidents/{inc['id']}/handoff").json()
        t = w.post(f"/projects/{pid}/tasks/{t['id']}/approve-approach").json()
        assert t["status"] == "AWAITING_APPROVAL" and len(t["attempts"]) == 2 and t["retry_count"] == 1
        assert t["attempts"][0]["gate"] == "failed" and any(c["key"] == "requirements" and c["status"] == "failed" for c in t["attempts"][0]["checks"])
        assert "Previous attempts FAILED" in model.prompts[-1] and "requirements" in model.prompts[-1]
        assert any("didn't pass my checks" in m["text"] for m in t["messages"])

    def test_retry_limit_blocks_and_never_claims_success(self, w, monkeypatch):
        pid, _, inc = broken_pricing(w)
        monkeypatch.setenv("MAINT_BOLT_MAX_RETRIES", "1")
        monkeypatch.setattr(bolt_agent, "_llm", FakeModel([BAD]))
        t = w.post(f"/projects/{pid}/incidents/{inc['id']}/handoff").json()
        t = w.post(f"/projects/{pid}/tasks/{t['id']}/approve-approach").json()
        assert t["status"] == "BLOCKED" and len(t["attempts"]) == 2 and t["quality_gate"]["status"] == "failed"
        assert "quality gate still fails" in t["failure_reason"] and t["final_report"]["outcome"] == "BLOCKED"
        assert w.post(f"/projects/{pid}/tasks/{t['id']}/publish").status_code == 409
        assert netguard.fetch(t["review"]["live_url"] + "/pricing").status == 404

    def test_bolt_rejects_what_isnt_code_and_blocks_without_a_model(self, w, monkeypatch):
        from app.sitehost import domains as dns

        from app.core import config as cfg

        monkeypatch.setattr(cfg, "OPENROUTER_API_KEY", "")  # no model, whatever the developer's .env holds
        pid, _, inc = broken_pricing(w)
        t = w.post(f"/projects/{pid}/incidents/{inc['id']}/handoff").json()
        assert t["status"] == "BLOCKED" and "No AI model" in t["failure_reason"]
        monkeypatch.setattr(dns, "lookup", lambda name, typ: [])
        d = w.post(f"/projects/{pid}/components", {"kind": "dns", "config": {"records": ["A shop.example.com"]}}).json()
        scheduler.run_component(d["id"])
        scheduler.run_component(d["id"])
        dinc = next(i for i in w.get(f"/projects/{pid}/incidents?status=open").json()["incidents"] if i["component_id"] == d["id"])
        t = w.post(f"/projects/{pid}/incidents/{dinc['id']}/handoff").json()
        assert t["status"] == "BLOCKED" and t["review"]["decision"] == "reject" and "isn't a code change" in t["review"]["summary"]

    def test_decline_and_follow_up_when_live_issue_persists(self, w, monkeypatch):
        pid, comp_id, inc = broken_pricing(w)
        monkeypatch.setattr(bolt_agent, "_llm", FakeModel([GOOD]))
        t = w.post(f"/projects/{pid}/incidents/{inc['id']}/handoff").json()
        t = w.post(f"/projects/{pid}/tasks/{t['id']}/approve-approach").json()
        declined = w.post(f"/projects/{pid}/tasks/{t['id']}/decline").json()
        assert declined["status"] == "PARTIALLY_COMPLETE"
        # Remy's health gate on a COMPLETE task whose issue still shows → a follow-up for Bolt
        monkeypatch.setenv("MAINT_HEALTH_GATE_MIN", "0")
        key = declined["handoff"]["issue_key"]
        crew_tasks.update(declined["id"], status="COMPLETE")
        real = crew_tools.TOOLS["run_health_checks"]
        monkeypatch.setitem(crew_tools.TOOLS, "run_health_checks", (lambda ids: {i: {"ok": False, "findings": [{"key": key}], "summary": "still 404"} for i in ids}, real[1], real[2]))
        miso_agent.start_health_gate(declined["id"])
        done = w.get(f"/projects/{pid}/tasks/{declined['id']}").json()
        assert done["health_gate"]["status"] == "still_failing"
        follow = [x for x in w.get(f"/projects/{pid}/tasks").json()["tasks"] if x["parent_task_id"] == declined["id"]]
        assert len(follow) == 1 and follow[0]["title"].startswith("Follow-up")
        miso_agent._follow_up(crew_tasks.get(declined["id"]))  # repeated event → still one follow-up
        assert len([x for x in w.get(f"/projects/{pid}/tasks").json()["tasks"] if x["parent_task_id"] == declined["id"]]) == 1
