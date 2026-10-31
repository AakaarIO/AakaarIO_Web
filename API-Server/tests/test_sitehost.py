# tests/test_deployer.py
#
# Site Host engine: lifecycle, hosting, security boundaries and failure paths.
#
# What runs where:
#   • everything here runs locally with no cloud — the app is exercised
#     in-process (FastAPI TestClient) against a throwaway SQLite database and
#     a temp artifact directory;
#   • builds use a stand-in sandbox, except TestLocalSandbox / TestRealBuild,
#     which run real subprocesses (they need Node.js and are skipped without it);
#   • NOT covered, because it doesn't exist yet: DNS providers, custom
#     domains, ACME/HTTPS, Git webhooks, container runtime. Nothing here needs
#     real cloud infrastructure.

from __future__ import annotations

import dataclasses
import json
import os
import shutil
import threading
import time
from pathlib import Path
from urllib.parse import urlparse
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from slowapi.errors import RateLimitExceeded
from sqlmodel import Session, SQLModel, create_engine, select

import app.sitehost.models  # noqa: F401
import app.models.pipeline  # noqa: F401
from app.core.config import limiter, rate_limit_handler
from app.core.jwt_utilities import generate_token
from app.sitehost import build as build_mod
from app.sitehost import detect as detect_mod
from app.sitehost import engine as eng
from app.sitehost import scan, sourcefs
from app.sitehost.api import install
from app.sitehost.models import (
    VALID_TRANSITIONS, DeployLog, Deployment, DeployStatus, DeployTarget, InvalidTransition, check_transition,
)
from app.sitehost.runtime import ctx
from app.sitehost.sites import site_labels
from app.models.pipeline import AuditEvent

INDEX = '<!doctype html><html><head><link rel="stylesheet" href="/style.css"></head><body><h1>Hello</h1><script src="/app.js"></script></body></html>'
HAS_NODE = shutil.which("node") is not None


def site(index: str = INDEX, **extra) -> dict:
    files = {"index.html": index, "style.css": "body{margin:0}", "app.js": "console.log('hi')"}
    files.update(extra)
    return files


class Harness:
    def __init__(self, tmp: Path):
        self.tmp = tmp
        self.app = FastAPI()
        self.app.state.limiter = limiter
        self.app.add_exception_handler(RateLimitExceeded, rate_limit_handler)
        install(self.app, start_worker=False)
        self.c = TestClient(self.app)
        self.alice = {"uid": str(uuid4())}
        self.bob = {"uid": str(uuid4())}

    def auth(self, who=None) -> dict:
        who = who or self.alice
        return {"Authorization": "Bearer " + generate_token({"uid": who["uid"], "email": "t@example.com"})}

    def deploy(self, files=None, env="production", project="proj-1", who=None, name="Acme Shop", **extra):
        body = {"project_id": project, "project_name": name, "env": env, "files": files if files is not None else site(), **extra}
        return self.c.post("/api/v1/app/sitehost/deployments", json=body, headers=self.auth(who))

    def get(self, dep_id, who=None):
        return self.c.get(f"/api/v1/app/sitehost/deployments/{dep_id}", headers=self.auth(who)).json()

    def logs(self, dep_id, after=0, who=None):
        return self.c.get(f"/api/v1/app/sitehost/deployments/{dep_id}/logs", params={"after": after}, headers=self.auth(who)).json()

    def host_get(self, url_or_host: str, path="/", method="GET", **kw):
        host = urlparse(url_or_host).netloc or url_or_host
        return self.c.request(method, path, headers={"host": host, **kw.pop("headers", {})}, **kw)

    def sess(self) -> Session:
        return Session(ctx.engine)


@pytest.fixture
def d(tmp_path):
    saved = dict(vars(ctx))
    engine = create_engine(f"sqlite:///{tmp_path / 't.db'}", connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine)
    ctx._engine = engine
    ctx.data_dir = tmp_path / "data"
    ctx.sites_domain, ctx.sites_scheme, ctx.sites_port = "localhost", "http", "8000"
    ctx.allow_local_builds = False
    ctx.sandbox = None
    old_worker = eng.worker
    eng.worker = eng.Worker(inline=True)
    eng.resolver.invalidate()
    eng.resolver._manifests.clear()
    limiter.reset()
    h = Harness(tmp_path)
    yield h
    eng.worker.stop()
    eng.worker = old_worker
    vars(ctx).clear()
    vars(ctx).update(saved)
    engine.dispose()


class FakeSandbox:
    """Stands in for an isolated build: prints, and writes the build output."""

    def __init__(self, files=None, fail=False, on_build=None):
        self.files = files or {"dist/index.html": INDEX, "dist/style.css": "x", "dist/app.js": "y"}
        self.fail, self.on_build, self.calls = fail, on_build, []

    def run(self, argv, cwd, env, timeout_s, on_line, should_cancel, log_cap_bytes):
        self.calls.append(argv)
        on_line("fake: " + " ".join(argv))
        if argv[1] in ("install", "ci"):
            return 0
        if self.on_build:
            self.on_build(should_cancel)
        if self.fail:
            on_line("error: build exploded")
            return 1
        for rel, text in self.files.items():
            p = Path(cwd) / rel
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_text(text, "utf-8")
        return 0


VITE = {"package.json": json.dumps({"scripts": {"build": "vite build"}, "devDependencies": {"vite": "^5"}}), "index.html": "<div id=root></div>", "src/main.js": "1"}


# ═══ units ═══════════════════════════════════════════════════════════════════
class TestPaths:
    @pytest.mark.parametrize("bad", ["../x", "/etc/passwd", "C:\\x", "C:x", "a/../../b", "a\\b", "con.txt", "aux", "dir/NUL.html", "..", "a/./b/../../../c", "x\x00y", "trailing.", "sp ace ", "a" * 201, "", "a/" + "b" * 101])
    def test_rejected(self, bad):
        with pytest.raises(sourcefs.SourceError):
            sourcefs.validate_path(bad)

    @pytest.mark.parametrize("good,norm", [("index.html", "index.html"), ("assets/app.js", "assets/app.js"), ("a//b.txt", "a/b.txt"), ("./x.css", "x.css"), ("docs/readme.md", "docs/readme.md")])
    def test_accepted(self, good, norm):
        assert sourcefs.validate_path(good) == norm

    def test_write_tree_never_escapes(self, tmp_path):
        with pytest.raises(sourcefs.SourceError):
            sourcefs.write_tree(tmp_path / "root", {"../evil.txt": b"x"})
        assert not (tmp_path / "evil.txt").exists()


class TestPrepare:
    def test_limits_and_shapes(self, d):
        ctx.max_files, ctx.max_file_bytes, ctx.max_total_bytes = 3, 10, 15
        with pytest.raises(sourcefs.SourceError) as e:
            sourcefs.prepare({f"f{i}": "x" for i in range(4)}, ctx)
        assert e.value.code == "TOO_MANY_FILES"
        with pytest.raises(sourcefs.SourceError) as e:
            sourcefs.prepare({"a": "x" * 11}, ctx)
        assert e.value.code == "FILE_TOO_LARGE"
        with pytest.raises(sourcefs.SourceError) as e:
            sourcefs.prepare({"a": "x" * 9, "b": "x" * 9}, ctx)
        assert e.value.code == "TOO_LARGE"
        assert sourcefs.prepare({"a": "x" * 9}, ctx) == {"a": b"x" * 9}

    def test_duplicates_node_modules_and_base64(self, d):
        with pytest.raises(sourcefs.SourceError) as e:
            sourcefs.prepare({"Index.html": "a", "index.html": "b"}, ctx)
        assert e.value.code == "DUPLICATE_PATH"
        for p in ("node_modules/x/y.js", "app/node_modules/z.js"):
            with pytest.raises(sourcefs.SourceError) as e:
                sourcefs.prepare({p: "x"}, ctx)
            assert e.value.code == "NODE_MODULES"
        with pytest.raises(sourcefs.SourceError):
            sourcefs.prepare({"a.png": {"b64": "not base64!!"}}, ctx)
        assert sourcefs.prepare({"a.png": {"b64": "aGk="}}, ctx)["a.png"] == b"hi"

    def test_digest_is_order_independent_and_content_sensitive(self):
        a = sourcefs.digest({"a": b"1", "b": b"2"})
        assert a == sourcefs.digest({"b": b"2", "a": b"1"})
        assert a != sourcefs.digest({"a": b"1", "b": b"3"})


class TestDetect:
    def test_static(self):
        p = detect_mod.detect({"index.html": b"x"})
        assert (p.framework, p.mode, p.supported, p.spa) == ("static", "static", True, False)

    def test_vite_and_cra_and_next_export(self):
        v = detect_mod.detect({k: v.encode() for k, v in VITE.items()})
        assert (v.framework, v.mode, v.output_dir, v.spa, v.supported) == ("vite", "build", "dist", True, True)
        cra = detect_mod.detect({"package.json": json.dumps({"dependencies": {"react-scripts": "5"}}).encode()})
        assert (cra.framework, cra.output_dir) == ("create-react-app", "build")
        nx = detect_mod.detect({"package.json": json.dumps({"dependencies": {"next": "15"}}).encode(), "next.config.mjs": b"export default { output: 'export' }"})
        assert (nx.framework, nx.mode, nx.output_dir, nx.supported) == ("nextjs-static", "build", "out", True)

    def test_package_manager_from_lockfile(self):
        files = {k: v.encode() for k, v in VITE.items()} | {"pnpm-lock.yaml": b""}
        assert detect_mod.detect(files).package_manager == "pnpm"

    def test_ssr_next_is_never_treated_as_static(self):
        p = detect_mod.detect({"package.json": json.dumps({"dependencies": {"next": "15", "react": "19"}}).encode(), "app/page.tsx": b"x"})
        assert (p.framework, p.mode, p.supported) == ("nextjs", "runtime", False)
        assert "runtime" in p.reason and "output: 'export'" in p.reason

    def test_generated_fullstack_workspace_is_called_out(self):
        files = {k: b"x" for k in ("server/index.ts", "prisma/schema.prisma", "app/page.tsx")} | {"package.json": json.dumps({"dependencies": {"next": "15", "@prisma/client": "6"}}).encode()}
        p = detect_mod.detect(files)
        assert not p.supported and "backend and database" in p.reason

    @pytest.mark.parametrize("files,framework", [
        ({"package.json": json.dumps({"dependencies": {"express": "4"}}).encode(), "server.js": b"x"}, "node-server"),
        ({"requirements.txt": b"fastapi"}, "python"),
        ({"Dockerfile": b"FROM x"}, "container"),
    ])
    def test_runtime_projects_are_reported_not_faked(self, files, framework):
        p = detect_mod.detect(files)
        assert p.framework == framework and p.mode == "runtime" and not p.supported and p.reason

    def test_unknown_and_subfolder_and_package_beside_index(self):
        u = detect_mod.detect({"notes.txt": b"x", "docs/page.html": b"x"})
        assert not u.supported and "index.html" in u.reason
        sub = detect_mod.detect({"my-site/index.html": b"x", "my-site/a.css": b"y"})
        assert sub.supported and sub.root == "my-site/"
        both = detect_mod.detect({"package.json": b'{"name":"x"}', "index.html": b"x"})
        assert both.framework == "static" and both.supported


class TestScan:
    def test_finds_keys_without_returning_them(self):
        key = "AKIA" + "ABCDEFGHIJKLMNOP"
        f = scan.scan({"app.js": f"const k = '{key}';\n".encode(), "k.pem": b"-----BEGIN RSA PRIVATE KEY-----\nabc"})
        kinds = {x.kind for x in f}
        assert {"AWS access key", "private key"} <= kinds
        assert all(key not in str(x) for x in f)

    def test_env_files_flagged_templates_allowed(self):
        assert [x.path for x in scan.scan({".env": b"A=1", ".env.local": b"A=1", "web/.env.production": b"A=1", ".env.example": b"A=", "src/env.js": b"x"})] == [".env", ".env.local", "web/.env.production"]

    def test_binary_and_clean_files_pass(self):
        assert scan.scan({"a.png": b"\x89PNG\0\0AKIAABCDEFGHIJKLMNOP", "a.txt": b"hello world"}) == []

    def test_redact_masks_in_logs(self):
        out = scan.redact("token ghp_" + "a" * 36 + " and sk-or-v1-" + "b" * 30)
        assert "ghp_" not in out and "sk-or-v1" not in out and out.count("[redacted") == 2


class TestStateMachine:
    def test_terminal_states_cannot_move(self):
        for st in (DeployStatus.FAILED, DeployStatus.CANCELLED):
            for target in DeployStatus:
                if target is not st:
                    with pytest.raises(InvalidTransition):
                        check_transition(st.value, target)

    @pytest.mark.parametrize("a,b", [("LIVE", "QUEUED"), ("LIVE", "BUILDING"), ("QUEUED", "LIVE"), ("BUILDING", "LIVE"), ("SUPERSEDED", "LIVE"), ("SUPERSEDED", "VERIFYING"), ("VERIFYING", "SUPERSEDED")])
    def test_illegal_jumps(self, a, b):
        with pytest.raises(InvalidTransition):
            check_transition(a, DeployStatus(b))

    def test_happy_path_and_rollback_path_are_legal(self):
        for a, b in [("QUEUED", "BUILDING"), ("BUILDING", "VERIFYING"), ("VERIFYING", "LIVE"), ("LIVE", "SUPERSEDED"), ("SUPERSEDED", "ROLLING_BACK"), ("ROLLING_BACK", "LIVE"), ("ROLLING_BACK", "SUPERSEDED")]:
            check_transition(a, DeployStatus(b))
        assert set(VALID_TRANSITIONS) == set(DeployStatus)


class TestHostParsing:
    @pytest.mark.parametrize("host,labels", [("a.localhost:8000", ("a",)), ("ab12cd34.a-b.localhost", ("ab12cd34", "a-b")), ("A.LocalHost.", ("a",))])
    def test_site_hosts(self, host, labels):
        assert site_labels(host, "localhost") == labels

    @pytest.mark.parametrize("host", ["localhost", "localhost:8000", "example.com", "a.b.c.localhost", "-a.localhost", "a_b.localhost", "evil.com.localhost.attacker.io", ""])
    def test_not_site_hosts(self, host):
        assert site_labels(host, "localhost") is None


# ═══ end to end: static deploys ═══════════════════════════════════════════════
class TestStaticDeploy:
    def test_deploy_goes_live_and_is_served(self, d):
        r = d.deploy()
        assert r.status_code == 202, r.text
        dep = d.get(r.json()["id"])
        assert dep["status"] == "LIVE" and dep["is_active"] and dep["framework"] == "static" and dep["stage"] == "release"
        assert dep["url"].startswith("http://acme-shop-") and dep["url"].endswith(".localhost:8000")
        home = d.host_get(dep["url"])
        assert home.status_code == 200 and "<h1>Hello</h1>" in home.text and home.headers["content-type"].startswith("text/html")
        css = d.host_get(dep["url"], "/style.css")
        assert css.headers["content-type"].startswith("text/css") and css.text == "body{margin:0}"
        assert d.host_get(dep["url"], "/app.js").headers["content-type"].split(";")[0] in ("text/javascript", "application/javascript")
        assert home.headers["x-content-type-options"] == "nosniff"
        assert "x-robots-tag" not in home.headers  # production is indexable

    def test_every_release_has_an_immutable_url(self, d):
        dep = d.get(d.deploy().json()["id"])
        pinned = d.host_get(dep["deployment_url"])
        assert pinned.status_code == 200 and pinned.headers["x-robots-tag"].startswith("noindex")
        assert urlparse(dep["deployment_url"]).hostname.split(".")[0] == dep["id"][:8]

    def test_non_production_environments_get_their_own_address_and_noindex(self, d):
        prod = d.get(d.deploy(env="production").json()["id"])
        stg = d.get(d.deploy(env="staging").json()["id"])
        assert prod["url"] != stg["url"] and stg["url"].split(".")[0].endswith("-staging")
        assert d.host_get(stg["url"]).headers["x-robots-tag"].startswith("noindex")
        targets = d.c.get("/api/v1/app/sitehost/projects/proj-1/targets", headers=d.auth()).json()["targets"]
        assert [t["env"] for t in targets] == ["staging", "production"] or [t["env"] for t in targets] == ["production", "staging"]

    def test_logs_tell_the_story_in_order(self, d):
        dep = d.get(d.deploy().json()["id"])
        out = d.logs(dep["id"])
        lines = [l["line"] for l in out["logs"]]
        seqs = [l["seq"] for l in out["logs"]]
        assert seqs == sorted(set(seqs)) and seqs[0] == 1
        text = "\n".join(lines)
        for fragment in ("Queued 3 files", "Detected: static", "No secrets found", "Static site", "Packaged 3 files", "Checking http://", "✓ Live at"):
            assert fragment in text
        assert d.logs(dep["id"], after=seqs[-1])["logs"] == []  # cursor

    def test_log_pagination_has_no_gaps_or_duplicates(self, d):
        dep = d.get(d.deploy().json()["id"])
        got, after = [], 0
        while True:
            page = d.c.get(f"/api/v1/app/sitehost/deployments/{dep['id']}/logs", params={"after": after, "limit": 3}, headers=d.auth()).json()
            if not page["logs"]:
                break
            got += [l["seq"] for l in page["logs"]]
            after = page["next"]
        assert got == list(range(1, len(got) + 1))

    def test_artifact_has_checksummed_manifest(self, d):
        dep = d.get(d.deploy().json()["id"])
        m = json.loads((ctx.data_dir / dep["id"] / "manifest.json").read_text("utf-8"))
        assert {f["path"] for f in m["files"]} == {"index.html", "style.css", "app.js"}
        assert m["artifact_sha256"] and m["spa"] is False
        with d.sess() as s:
            assert s.get(Deployment, dep["id"]).artifact_sha256 == m["artifact_sha256"]
        assert not (ctx.data_dir / dep["id"] / "source").exists()  # source is cleaned up after packaging

    def test_binary_files_are_served_intact(self, d):
        dep = d.get(d.deploy(site(**{"logo.png": {"b64": "iVBORw0KGgo="}})).json()["id"])
        r = d.host_get(dep["url"], "/logo.png")
        assert r.status_code == 200 and r.content == b"\x89PNG\r\n\x1a\n" and r.headers["content-type"] == "image/png"

    def test_project_in_a_subfolder_is_found(self, d):
        dep = d.get(d.deploy({"my-site/index.html": "<h1>sub</h1>", "my-site/a.css": "x"}).json()["id"])
        assert dep["status"] == "LIVE" and "<h1>sub</h1>" in d.host_get(dep["url"]).text

    def test_audit_trail_records_the_release(self, d):
        dep = d.get(d.deploy().json()["id"])
        with d.sess() as s:
            events = [e.event_type for e in s.exec(select(AuditEvent).where(AuditEvent.task_id == dep["id"])).all()]
        assert {"SITEHOST_CREATED", "SITEHOST_STATE", "SITEHOST_ACTIVATED"} <= set(events)

    def test_responses_never_leak_server_paths_or_owner_ids(self, d):
        r = d.deploy()
        dep = d.get(r.json()["id"])
        blob = json.dumps([r.json(), dep, d.logs(dep["id"])])
        assert str(d.tmp) not in blob and d.alice["uid"] not in blob


# ═══ hosting ══════════════════════════════════════════════════════════════════
class TestHosting:
    def _live(self, d, **files):
        return d.get(d.deploy(site(**files)).json()["id"])

    def test_traversal_cannot_leave_the_artifact(self, d):
        dep = self._live(d)
        (ctx.data_dir / "secret.txt").write_text("TOP SECRET", "utf-8")
        (ctx.data_dir / dep["id"] / "other.txt").write_text("SIBLING", "utf-8")
        for path in ["/../secret.txt", "/%2e%2e/secret.txt", "/%2e%2e/%2e%2e/secret.txt", "/..%2fsecret.txt", "/..\\secret.txt", "/a/../../secret.txt", "/../manifest.json", "/%00", "/..%5csecret.txt"]:
            r = d.host_get(dep["url"], path)
            assert r.status_code == 404 and "SECRET" not in r.text and "SIBLING" not in r.text and "built_at" not in r.text, path

    def test_site_hosts_never_reach_the_api(self, d):
        dep = self._live(d)
        r = d.host_get(dep["url"], "/api/v1/app/sitehost/capabilities", headers={"Authorization": d.auth()["Authorization"]})
        assert r.status_code == 404 and "environments" not in r.text  # the site's 404, not the API

    def test_only_get_and_head(self, d):
        dep = self._live(d)
        for m in ("POST", "PUT", "DELETE", "PATCH"):
            assert d.host_get(dep["url"], method=m).status_code == 405
        h = d.host_get(dep["url"], method="HEAD")
        assert h.status_code == 200 and h.content == b"" and int(h.headers["content-length"]) > 0

    def test_unknown_hosts_and_slugs(self, d):
        dep = self._live(d)
        assert d.host_get("nobody-here.localhost:8000").status_code == 404
        assert d.host_get("00000000." + urlparse(dep["url"]).netloc).status_code == 404
        assert d.host_get("a.b.c.localhost").status_code in (404, 200)  # not a site host → falls through to the API app
        assert d.host_get(dep["url"], "/nope.js").status_code == 404

    def test_etag_and_304(self, d):
        dep = self._live(d)
        first = d.host_get(dep["url"], "/style.css")
        again = d.host_get(dep["url"], "/style.css", headers={"if-none-match": first.headers["etag"]})
        assert again.status_code == 304 and again.content == b""

    def test_cache_policy(self, d):
        dep = self._live(d, **{"assets/app-1a2b3c4d.js": "x", "plain.txt": "x"})
        assert d.host_get(dep["url"]).headers["cache-control"] == "no-cache"
        assert "immutable" in d.host_get(dep["url"], "/assets/app-1a2b3c4d.js").headers["cache-control"]
        assert d.host_get(dep["url"], "/plain.txt").headers["cache-control"] == "public, max-age=300"

    def test_custom_404_page_and_directory_index(self, d):
        dep = self._live(d, **{"404.html": "<h1>lost</h1>", "docs/index.html": "<h1>docs</h1>"})
        miss = d.host_get(dep["url"], "/missing")
        assert miss.status_code == 404 and "lost" in miss.text
        assert "docs" in d.host_get(dep["url"], "/docs/").text and "docs" in d.host_get(dep["url"], "/docs").text

    def test_spa_fallback_only_for_spa_frameworks(self, d, monkeypatch):
        plain = self._live(d)
        assert d.host_get(plain["url"], "/dashboard/settings").status_code == 404
        ctx.sandbox = FakeSandbox()
        spa = d.get(d.deploy(VITE, project="spa").json()["id"])
        assert spa["status"] == "LIVE" and spa["framework"] == "vite"
        r = d.host_get(spa["url"], "/dashboard/settings")
        assert r.status_code == 200 and "<h1>Hello</h1>" in r.text
        assert d.host_get(spa["url"], "/missing.js").status_code == 404  # real assets still 404

    def test_hosting_reads_only_the_active_release(self, d):
        v1 = d.get(d.deploy(site("<h1>v1</h1>")).json()["id"])
        d.host_get(v1["url"])  # warm the cache
        d.deploy(site("<h1>v2</h1>"))
        assert "v2" in d.host_get(v1["url"]).text  # no stale cache after activation


# ═══ failure paths: nothing broken ever goes live ═════════════════════════════
class TestFailures:
    def test_server_side_app_is_refused_with_an_actionable_reason(self, d):
        files = {"package.json": json.dumps({"dependencies": {"next": "15", "react": "19"}}), "app/page.tsx": "x"}
        dep = d.get(d.deploy(files).json()["id"])
        assert dep["status"] == "FAILED" and dep["error"]["code"] == "UNSUPPORTED_RUNTIME"
        assert "runtime" in dep["error"]["message"] and dep["url"] is None and dep["framework"] == "nextjs"
        assert d.c.get("/api/v1/app/sitehost/projects/proj-1/targets", headers=d.auth()).json()["targets"][0]["url"] is None

    def test_generated_crm_workspace_is_not_misreported_as_deployable(self, d):
        files = {"package.json": json.dumps({"dependencies": {"next": "15", "@prisma/client": "6", "express": "4"}}), "server/index.ts": "x", "prisma/schema.prisma": "model A {}", "app/page.tsx": "x"}
        dep = d.get(d.deploy(files).json()["id"])
        assert dep["status"] == "FAILED" and dep["error"]["code"] == "UNSUPPORTED_RUNTIME" and "backend and database" in dep["error"]["message"]

    def test_nothing_to_publish(self, d):
        dep = d.get(d.deploy({"notes.txt": "hi"}).json()["id"])
        assert dep["status"] == "FAILED" and dep["error"]["code"] == "UNRECOGNISED_PROJECT"

    def test_builds_are_refused_without_a_sandbox(self, d):
        dep = d.get(d.deploy(VITE).json()["id"])
        assert dep["status"] == "FAILED" and dep["error"]["code"] == "BUILD_SANDBOX_UNAVAILABLE"
        assert "SITEHOST_ALLOW_LOCAL_BUILDS" in dep["error"]["message"] and dep["url"] is None

    @pytest.mark.parametrize("name,content", [("app.js", "const k='" + "AKIA" + "ABCDEFGHIJKLMNOP" + "';"), (".env", "SECRET=1"), ("key.pem", "-----BEGIN PRIVATE KEY-----\nabc")])
    def test_secrets_block_the_release_and_are_never_echoed(self, d, name, content):
        dep = d.get(d.deploy(site(**{name: content})).json()["id"])
        assert dep["status"] == "FAILED" and dep["error"]["code"] == "SECRETS_DETECTED" and dep["url"] is None
        blob = json.dumps([dep, d.logs(dep["id"])])
        assert "ABCDEFGHIJKLMNOP" not in blob and "SECRET=1" not in blob
        assert not (ctx.data_dir / dep["id"]).exists()  # no artifact kept

    def test_secret_in_build_output_is_secret_scanned_after_build(self, d):
        ctx.sandbox = FakeSandbox(files={"dist/index.html": INDEX, "dist/app.js": "k='AKIA" + "ABCDEFGHIJKLMNOP'", "dist/style.css": "x"})
        dep = d.get(d.deploy(VITE).json()["id"])
        assert dep["status"] == "FAILED" and dep["error"]["code"] == "SECRETS_DETECTED"

    def test_missing_asset_fails_verification_and_live_site_is_untouched(self, d):
        v1 = d.get(d.deploy(site("<h1>v1</h1>")).json()["id"])
        bad = d.get(d.deploy({"index.html": '<h1>v2</h1><script src="/missing.js"></script>'}).json()["id"])
        assert bad["status"] == "FAILED" and bad["error"]["code"] == "VERIFY_FAILED" and "/missing.js" in json.dumps(d.logs(bad["id"]))
        assert "unchanged" in bad["error"]["message"]
        assert d.get(v1["id"])["status"] == "LIVE" and "v1" in d.host_get(v1["url"]).text
        with d.sess() as s:
            assert s.exec(select(DeployTarget)).first().active_deployment_id == v1["id"]

    def test_build_failure_shows_the_output_and_publishes_nothing(self, d):
        ctx.sandbox = FakeSandbox(fail=True)
        dep = d.get(d.deploy(VITE).json()["id"])
        assert dep["status"] == "FAILED" and dep["error"]["code"] == "BUILD_FAILED"
        assert "error: build exploded" in json.dumps(d.logs(dep["id"])) and dep["url"] is None

    def test_missing_build_output_directory(self, d):
        ctx.sandbox = FakeSandbox(files={"nothing.txt": "x"})
        dep = d.get(d.deploy(VITE).json()["id"])
        assert dep["status"] == "FAILED" and dep["error"]["code"] == "BUILD_OUTPUT_MISSING"

    def test_no_index_html_in_build_output(self, d):
        ctx.sandbox = FakeSandbox(files={"dist/app.js": "x"})
        dep = d.get(d.deploy(VITE).json()["id"])
        assert dep["status"] == "FAILED" and dep["error"]["code"] == "NO_INDEX"

    def test_unexpected_crash_is_generic_to_the_user_and_detailed_in_the_server_log(self, d, monkeypatch, caplog):
        def boom(*a, **k):
            raise RuntimeError("secret internal detail: /srv/private/path")
        monkeypatch.setattr(eng.projectcfg, "plan_for", boom)
        with caplog.at_level("ERROR", logger="aakaario.sitehost"):
            dep = d.get(d.deploy().json()["id"])
        assert dep["status"] == "FAILED" and dep["error"]["code"] == "INTERNAL_ERROR"
        assert "/srv/private" not in json.dumps([dep, d.logs(dep["id"])]) and "/srv/private" in caplog.text

    def test_failed_deployments_leave_no_files_behind(self, d):
        dep = d.get(d.deploy({"notes.txt": "x"}).json()["id"])
        assert dep["status"] == "FAILED" and not (ctx.data_dir / dep["id"]).exists()

    def test_verification_unavailable_means_nothing_is_published(self, d):
        ctx.asgi_app = None
        dep = d.get(d.deploy().json()["id"])
        assert dep["status"] == "FAILED" and dep["error"]["code"] == "VERIFY_UNAVAILABLE" and dep["url"] is None


# ═══ releases, rollback, retention ════════════════════════════════════════════
class TestReleases:
    def _two(self, d):
        v1 = d.get(d.deploy(site("<h1>v1</h1>")).json()["id"])
        v2 = d.get(d.deploy(site("<h1>v2</h1>")).json()["id"])
        return v1, v2

    def test_new_release_replaces_and_supersedes(self, d):
        v1, v2 = self._two(d)
        assert d.get(v1["id"])["status"] == "SUPERSEDED" and d.get(v2["id"])["status"] == "LIVE"
        assert v1["url"] == v2["url"] and "v2" in d.host_get(v2["url"]).text
        assert d.get(v1["id"])["rollback_available"] and not d.get(v1["id"])["is_active"]

    def test_rollback_restores_the_previous_release(self, d):
        v1, v2 = self._two(d)
        r = d.c.post(f"/api/v1/app/sitehost/deployments/{v1['id']}/rollback", headers=d.auth())
        assert r.status_code == 202
        assert d.get(v1["id"])["status"] == "LIVE" and d.get(v2["id"])["status"] == "SUPERSEDED"
        assert "v1" in d.host_get(v1["url"]).text and "v2" not in d.host_get(v1["url"]).text
        again = d.c.post(f"/api/v1/app/sitehost/deployments/{v2['id']}/rollback", headers=d.auth())  # and forward again
        assert again.status_code == 202 and "v2" in d.host_get(v1["url"]).text
        with d.sess() as s:
            events = [e.payload for e in s.exec(select(AuditEvent).where(AuditEvent.event_type == "SITEHOST_ACTIVATED")).all()]
        assert [e["rollback"] for e in events] == [False, False, True, True]

    def test_rollback_rules(self, d):
        v1, v2 = self._two(d)
        assert d.c.post(f"/api/v1/app/sitehost/deployments/{v2['id']}/rollback", headers=d.auth()).json()["error"]["code"] == "ALREADY_LIVE"
        failed = d.get(d.deploy({"x.txt": "y"}).json()["id"])
        r = d.c.post(f"/api/v1/app/sitehost/deployments/{failed['id']}/rollback", headers=d.auth())
        assert r.status_code == 409 and r.json()["error"]["code"] == "NOT_ROLLBACK_TARGET"

    def test_failed_rollback_leaves_the_live_site_alone(self, d):
        v1 = d.get(d.deploy(site('<h1>v1</h1><script src="/app.js"></script>')).json()["id"])
        v2 = d.get(d.deploy(site("<h1>v2</h1>")).json()["id"])
        (ctx.data_dir / v1["id"] / "site" / "app.js").unlink()  # damage the old artifact
        r = d.c.post(f"/api/v1/app/sitehost/deployments/{v1['id']}/rollback", headers=d.auth())
        assert r.status_code == 202
        old = d.get(v1["id"])
        assert old["status"] == "SUPERSEDED" and old["error"]["code"] == "VERIFY_FAILED"
        assert d.get(v2["id"])["status"] == "LIVE" and "v2" in d.host_get(v2["url"]).text

    def test_old_artifacts_are_pruned_but_live_and_previous_are_kept(self, d):
        ctx.keep_releases = 2
        ids = [d.get(d.deploy(site(f"<h1>v{i}</h1>")).json()["id"]) for i in range(4)]
        status = [d.get(x["id"]) for x in ids]
        assert [s["status"] for s in status] == ["SUPERSEDED", "SUPERSEDED", "SUPERSEDED", "LIVE"]
        assert [(ctx.data_dir / x["id"]).exists() for x in ids] == [False, False, True, True]
        r = d.c.post(f"/api/v1/app/sitehost/deployments/{ids[0]['id']}/rollback", headers=d.auth())
        assert r.status_code == 409 or r.json().get("error", {}).get("code") == "ARTIFACT_MISSING"
        assert not status[0]["rollback_available"]

    def test_history_is_listed_newest_first(self, d):
        v1, v2 = self._two(d)
        listed = d.c.get("/api/v1/app/sitehost/projects/proj-1/deployments", headers=d.auth()).json()["deployments"]
        assert [x["id"] for x in listed] == [v2["id"], v1["id"]]
        assert d.c.get("/api/v1/app/sitehost/projects/proj-1/deployments", params={"env": "staging"}, headers=d.auth()).json()["deployments"] == []


# ═══ cancellation, idempotency, queueing, recovery ════════════════════════════
class TestJobs:
    def _queued(self, d, **kw):
        eng.worker.inline = False  # nothing runs: jobs wait in the queue
        r = d.deploy(**kw)
        assert r.status_code == 202, r.text
        return r.json()

    def test_cancel_while_queued(self, d):
        q = self._queued(d)
        assert q["status"] == "QUEUED"
        r = d.c.post(f"/api/v1/app/sitehost/deployments/{q['id']}/cancel", headers=d.auth())
        assert r.json()["status"] == "CANCELLED"
        eng.run_deploy(q["id"])  # a worker picking it up later does nothing
        assert d.get(q["id"])["status"] == "CANCELLED" and not (ctx.data_dir / q["id"]).exists()

    def test_cancel_during_build(self, d):
        holder = {}

        def during_build(should_cancel):
            r = d.c.post(f"/api/v1/app/sitehost/deployments/{holder['id']}/cancel", headers=d.auth())
            assert r.status_code == 200
            deadline = time.time() + 10
            while not should_cancel():
                assert time.time() < deadline, "cancel never observed"
                time.sleep(0.05)
            raise build_mod.BuildError("CANCELLED", "The build was cancelled.")

        ctx.sandbox = FakeSandbox(on_build=during_build)
        eng.worker.inline = False
        q = d.deploy(VITE).json()
        holder["id"] = q["id"]
        eng.run_deploy(q["id"])
        dep = d.get(q["id"])
        assert dep["status"] == "CANCELLED" and dep["url"] is None and not (ctx.data_dir / q["id"]).exists()

    def test_live_and_finished_deployments_cannot_be_cancelled(self, d):
        live = d.get(d.deploy().json()["id"])
        r = d.c.post(f"/api/v1/app/sitehost/deployments/{live['id']}/cancel", headers=d.auth())
        assert r.status_code == 409 and r.json()["error"]["code"] == "NOT_CANCELLABLE"

    def test_stale_cancel_flag_does_not_cancel_a_later_rollback(self, d):
        v1 = d.get(d.deploy(site("<h1>v1</h1>")).json()["id"])
        with d.sess() as s:
            row = s.get(Deployment, v1["id"])
            row.cancel_requested = True
            s.add(row)
            s.commit()
        d.deploy(site("<h1>v2</h1>"))
        d.c.post(f"/api/v1/app/sitehost/deployments/{v1['id']}/rollback", headers=d.auth())
        assert d.get(v1["id"])["status"] == "LIVE"

    def test_idempotency_key(self, d):
        a = d.deploy(idempotency_key="k-1")
        b = d.deploy(idempotency_key="k-1")
        assert a.status_code == 202 and a.json()["created"] is True
        assert b.status_code == 200 and b.json()["created"] is False and b.json()["id"] == a.json()["id"]
        clash = d.deploy(site("<h1>other</h1>"), idempotency_key="k-1")
        assert clash.status_code == 409 and clash.json()["error"]["code"] == "IDEMPOTENCY_CONFLICT"
        with d.sess() as s:
            assert len(s.exec(select(Deployment)).all()) == 1

    def test_identical_upload_already_in_progress_is_not_duplicated(self, d):
        a = self._queued(d)
        b = d.deploy()
        assert b.status_code == 200 and b.json()["id"] == a["id"] and b.json()["created"] is False

    def test_per_account_concurrency_cap(self, d, monkeypatch):
        monkeypatch.setattr(eng, "MAX_ACTIVE_PER_OWNER", 2)
        eng.worker.inline = False
        assert d.deploy(site("<h1>1</h1>"), project="p1").status_code == 202
        assert d.deploy(site("<h1>2</h1>"), project="p2").status_code == 202
        r = d.deploy(site("<h1>3</h1>"), project="p3")
        assert r.status_code == 429 and r.json()["error"]["code"] == "TOO_MANY_DEPLOYMENTS"
        assert d.deploy(site("<h1>b</h1>"), project="pb", who=d.bob).status_code == 202  # others are unaffected

    def test_restart_recovery(self, d):
        queued = self._queued(d)
        with d.sess() as s:
            stuck = Deployment(target_id="t", owner_uid=d.alice["uid"], project_id="proj-1", env="production", status="BUILDING")
            s.add(stuck)
            s.commit()
            stuck_id = stuck.id
        eng.worker.inline = True
        counts = eng.recover()
        assert counts["failed"] == 1 and counts["requeued"] == 1
        dead = d.get(stuck_id)
        assert dead["status"] == "FAILED" and dead["error"]["code"] == "SERVER_RESTARTED"
        assert d.get(queued["id"])["status"] == "LIVE"  # the queued one resumed and finished

    def test_real_background_worker(self, d):
        eng.worker = eng.Worker(threads=2, inline=False)
        eng.worker.start()
        r = d.deploy()
        assert r.status_code == 202
        deadline = time.time() + 15
        status = None
        while time.time() < deadline:
            status = d.get(r.json()["id"])["status"]
            if status in ("LIVE", "FAILED"):
                break
            time.sleep(0.1)
        assert status == "LIVE"

    def test_one_release_at_a_time_per_environment(self, d):
        eng.worker = eng.Worker(threads=3, inline=False)
        order, lock = [], threading.Lock()
        real = eng.run_deploy

        def tracked(dep_id):
            with lock:
                order.append(("start", dep_id))
            time.sleep(0.15)
            real(dep_id)
            with lock:
                order.append(("end", dep_id))

        eng.run_deploy = tracked
        try:
            eng.worker.start()
            ids = [d.deploy(site(f"<h1>{i}</h1>")).json()["id"] for i in range(3)]
            deadline = time.time() + 20
            while time.time() < deadline and len(order) < 6:
                time.sleep(0.1)
        finally:
            eng.run_deploy = real
        kinds = [k for k, _ in order]
        assert kinds == ["start", "end"] * 3  # never two in flight for one target
        live = [d.get(i) for i in ids if d.get(i)["status"] == "LIVE"]
        assert len(live) == 1


# ═══ authorization & validation ═══════════════════════════════════════════════
class TestSecurity:
    ROUTES = [
        ("post", "/api/v1/app/sitehost/deployments"), ("get", "/api/v1/app/sitehost/deployments/x"), ("get", "/api/v1/app/sitehost/deployments/x/logs"),
        ("post", "/api/v1/app/sitehost/deployments/x/cancel"), ("post", "/api/v1/app/sitehost/deployments/x/rollback"),
        ("get", "/api/v1/app/sitehost/projects/p/deployments"), ("get", "/api/v1/app/sitehost/projects/p/targets"), ("get", "/api/v1/app/sitehost/capabilities"),
    ]

    @pytest.mark.parametrize("method,path", ROUTES)
    def test_every_route_needs_a_valid_token(self, d, method, path):
        kw = {"json": {}} if method == "post" else {}
        assert getattr(d.c, method)(path, **kw).status_code == 401
        assert getattr(d.c, method)(path, headers={"Authorization": "Bearer not.a.token"}, **kw).status_code == 401

    def test_other_accounts_cannot_see_or_touch_a_deployment(self, d):
        dep = d.get(d.deploy().json()["id"])
        v2 = d.get(d.deploy(site("<h1>v2</h1>")).json()["id"])
        for method, path in [("get", f"/deployments/{dep['id']}"), ("get", f"/deployments/{dep['id']}/logs"), ("post", f"/deployments/{dep['id']}/cancel"), ("post", f"/deployments/{dep['id']}/rollback")]:
            r = getattr(d.c, method)("/api/v1/app/sitehost" + path, headers=d.auth(d.bob))
            assert r.status_code == 404 and r.json()["error"]["code"] == "NOT_FOUND", path
        assert d.get(dep["id"])["status"] == "SUPERSEDED" and d.get(v2["id"])["status"] == "LIVE"  # untouched
        assert d.c.get("/api/v1/app/sitehost/projects/proj-1/deployments", headers=d.auth(d.bob)).json()["deployments"] == []
        assert d.c.get("/api/v1/app/sitehost/projects/proj-1/targets", headers=d.auth(d.bob)).json()["targets"] == []

    def test_a_project_id_already_claimed_cannot_be_used_by_someone_else(self, d):
        d.deploy()
        r = d.deploy(site("<h1>hijack</h1>"), who=d.bob)
        assert r.status_code == 409 and r.json()["error"]["code"] == "PROJECT_UNAVAILABLE"
        owner = d.get(d.c.get("/api/v1/app/sitehost/projects/proj-1/deployments", headers=d.auth()).json()["deployments"][0]["id"])
        assert "hijack" not in d.host_get(owner["url"]).text

    def test_addresses_are_unique_per_account(self, d):
        a = d.get(d.deploy(project="same", name="My App").json()["id"])
        b = d.get(d.deploy(project="other-id", name="My App", who=d.bob).json()["id"], who=d.bob)
        assert a["url"] != b["url"]
        assert "my-app-" in a["url"] and "my-app-" in b["url"]

    @pytest.mark.parametrize("body,code", [
        ({"project_id": "p", "env": "qa", "files": {"index.html": "x"}}, 422),
        ({"project_id": "../x", "env": "production", "files": {"index.html": "x"}}, 422),
        ({"project_id": "a b", "env": "production", "files": {"index.html": "x"}}, 422),
        ({"project_id": "p", "env": "production", "files": {"index.html": "x"}, "idempotency_key": "bad key!"}, 422),
        ({"project_id": "p", "env": "production"}, 422),
    ])
    def test_request_validation(self, d, body, code):
        assert d.c.post("/api/v1/app/sitehost/deployments", json=body, headers=d.auth()).status_code == code

    @pytest.mark.parametrize("name", ["../evil.html", "/abs.html", "..\\evil.html", "C:\\evil.html", "a/../../evil.html", "con.html"])
    def test_hostile_file_names_are_rejected_before_anything_is_stored(self, d, name):
        r = d.deploy({"index.html": "x", name: "y"})
        assert r.status_code == 422 and r.json()["error"]["code"] == "INVALID_PATH"
        assert not list(ctx.data_dir.glob("*")) if ctx.data_dir.exists() else True
        with d.sess() as s:
            assert s.exec(select(Deployment)).all() == [] and s.exec(select(DeployTarget)).all() == []

    def test_oversize_uploads_are_refused_early(self, d):
        ctx.max_total_bytes = 1000
        r = d.c.post("/api/v1/app/sitehost/deployments", content=b"{}", headers={**d.auth(), "content-type": "application/json", "content-length": "99999999"})
        assert r.status_code == 413 and r.json()["error"]["code"] == "TOO_LARGE"
        too_many = d.deploy({f"f{i}.txt": "x" for i in range(ctx.max_files + 1)})
        assert too_many.status_code == 413 and too_many.json()["error"]["code"] == "TOO_MANY_FILES"

    def test_streamed_oversize_uploads_are_cut_off_too(self, d):
        ctx.max_total_bytes = 1000  # body limit ≈ 1 MB

        def chunks():  # no Content-Length: a chunked upload
            for _ in range(40):
                yield b"x" * 50_000

        r = d.c.post("/api/v1/app/sitehost/deployments", content=chunks(), headers={**d.auth(), "content-type": "application/json"})
        assert r.status_code == 413 and r.json()["error"]["code"] == "TOO_LARGE"
        with d.sess() as s:
            assert s.exec(select(Deployment)).all() == []

    def test_rate_limit(self, d):
        codes = [d.deploy(site(f"<h1>{i}</h1>"), project=f"rl-{i}").status_code for i in range(22)]
        assert codes.count(429) >= 1 and 202 in codes

    def test_capabilities_are_honest(self, d):
        c = d.c.get("/api/v1/app/sitehost/capabilities", headers=d.auth()).json()
        assert c["builds_enabled"] is False
        assert "Custom domains" not in c["not_yet"] and "Backend / full-stack runtime" in c["not_yet"]
        assert c["domains"]["enabled"] is True and c["domains"]["internet_reachable"] is False
        assert c["environments"] == ["preview", "staging", "production"]

    def test_deploy_secrets_are_masked_in_logs_from_build_output(self, d):
        ctx.sandbox = FakeSandbox(files={"dist/index.html": INDEX, "dist/style.css": "x", "dist/app.js": "y"}, on_build=lambda c: None)
        orig = FakeSandbox.run

        def noisy(self, argv, cwd, env, timeout_s, on_line, *a):
            on_line("token is ghp_" + "z" * 36)
            return orig(self, argv, cwd, env, timeout_s, on_line, *a)

        FakeSandbox.run = noisy
        try:
            dep = d.get(d.deploy(VITE).json()["id"])
        finally:
            FakeSandbox.run = orig
        text = json.dumps(d.logs(dep["id"]))
        assert "ghp_zzzz" not in text and "[redacted GitHub token]" in text


# ═══ the real build sandbox (needs Node.js) ═══════════════════════════════════
@pytest.mark.skipif(not HAS_NODE, reason="Node.js not installed")
class TestLocalSandbox:
    def _env(self, tmp_path):
        return build_mod._scrubbed_env(tmp_path / "home", tmp_path / "cache")

    def _run(self, tmp_path, js, timeout=30, cancel=lambda: False, cap=1_000_000):
        lines = []
        code = build_mod.LocalProcessSandbox().run(["node", "-e", js], tmp_path, self._env(tmp_path), timeout, lines.append, cancel, cap)
        return code, lines

    def test_streams_output_and_exit_code(self, tmp_path):
        assert self._run(tmp_path, "console.log('a');console.error('b');process.exit(3)") == (3, ["a", "b"])

    def test_build_does_not_see_the_servers_secrets_or_home(self, tmp_path, monkeypatch):
        monkeypatch.setenv("SECRET_KEY", "shh-server-secret")
        monkeypatch.setenv("OPENROUTER_API_KEY", "shh-api-key")
        _, lines = self._run(tmp_path, "console.log(JSON.stringify(process.env))")
        env = json.loads(lines[0])
        assert "SECRET_KEY" not in env and "OPENROUTER_API_KEY" not in env and "shh-" not in lines[0]
        assert Path(env.get("HOME", env.get("USERPROFILE"))).resolve() == (tmp_path / "home").resolve()
        assert env["CI"] == "1"

    def test_timeout_kills_the_process_tree(self, tmp_path):
        started = time.time()
        with pytest.raises(build_mod.BuildError) as e:
            self._run(tmp_path, "setInterval(()=>{},1000)", timeout=1)
        assert e.value.code == "BUILD_TIMEOUT" and time.time() - started < 15

    def test_cancel_stops_it(self, tmp_path):
        t0 = time.time()
        with pytest.raises(build_mod.BuildError) as e:
            self._run(tmp_path, "setInterval(()=>{},1000)", cancel=lambda: time.time() - t0 > 0.6)
        assert e.value.code == "CANCELLED" and time.time() - t0 < 15

    def test_runaway_output_is_capped(self, tmp_path):
        with pytest.raises(build_mod.BuildError) as e:
            self._run(tmp_path, "for(;;)console.log('x'.repeat(200))", cap=20_000)
        assert e.value.code == "BUILD_OUTPUT_TOO_LARGE"

    def test_missing_binary_is_a_clear_error(self, tmp_path):
        with pytest.raises(build_mod.BuildError) as e:
            build_mod.LocalProcessSandbox().run(["definitely-not-a-real-binary"], tmp_path, self._env(tmp_path), 5, lambda l: None, lambda: False, 1000)
        assert e.value.code == "PACKAGE_MANAGER_MISSING"


@pytest.mark.skipif(not (HAS_NODE and shutil.which("npm")), reason="Node.js/npm not installed")
class TestRealBuild:
    """A full deployment that really runs `npm install` and `npm run build` — offline,
    using a local `file:` dependency so it needs no network."""

    PROJECT = {
        "package.json": json.dumps({"name": "demo", "private": True, "scripts": {"build": "node build.js"}, "devDependencies": {"vite": "file:./fake-vite"}}),
        "fake-vite/package.json": json.dumps({"name": "vite", "version": "0.0.0"}),
        "build.js": (
            "const fs=require('fs');fs.mkdirSync('dist/assets',{recursive:true});"
            "fs.writeFileSync('dist/index.html','<!doctype html><title>built</title><h1>built for real</h1><script type=\"module\" src=\"/assets/app-1a2b3c4d.js\"></script>');"
            "fs.writeFileSync('dist/assets/app-1a2b3c4d.js','console.log(1)');console.log('build script ran in', process.cwd().split(/[\\\\/]/).pop());"
        ),
    }

    def test_real_install_build_package_verify_and_serve(self, d):
        ctx.allow_local_builds = True
        ctx.build_timeout_s = 240
        dep = d.get(d.deploy(self.PROJECT).json()["id"])
        logs = "\n".join(l["line"] for l in d.logs(dep["id"])["logs"])
        assert dep["status"] == "LIVE", (dep["error"], logs)
        assert dep["framework"] == "vite" and dep["mode"] == "build"
        assert "build script ran" in logs and "$ npm" in logs
        home = d.host_get(dep["url"])
        assert "built for real" in home.text
        assert d.host_get(dep["url"], "/assets/app-1a2b3c4d.js").status_code == 200
        assert d.host_get(dep["url"], "/some/client/route").status_code == 200  # SPA fallback
        files = {p.relative_to(ctx.data_dir / dep["id"] / "site").as_posix() for p in (ctx.data_dir / dep["id"] / "site").rglob("*") if p.is_file()}
        assert files == {"index.html", "assets/app-1a2b3c4d.js"}  # node_modules / sources are not published


# ═══ projects & analysis ══════════════════════════════════════════════════════
class TestProjectsAndAnalyze:
    def test_projects_list_is_per_account_with_live_urls_and_names(self, d):
        d.deploy(project="shop", name="Acme Shop")
        d.deploy(project="shop", env="staging", name="Acme Shop v2")
        d.deploy(project="blog", name="My Blog")
        d.deploy(project="bobs", name="Bob", who=d.bob)
        mine = d.c.get("/api/v1/app/sitehost/projects", headers=d.auth()).json()["projects"]
        assert {p["project_id"] for p in mine} == {"shop", "blog"}
        shop = next(p for p in mine if p["project_id"] == "shop")
        assert set(shop["live"]) == {"production", "staging"} and shop["name"] == "Acme Shop v2"
        assert shop["latest"]["status"] == "LIVE"
        assert [p["project_id"] for p in d.c.get("/api/v1/app/sitehost/projects", headers=d.auth(d.bob)).json()["projects"]] == ["bobs"]

    def test_analyze_previews_without_storing_anything(self, d):
        r = d.c.post("/api/v1/app/sitehost/analyze", json={"files": site()}, headers=d.auth()).json()
        assert r["ok"] and r["plan"]["framework"] == "static" and r["files"] == 3 and r["has_index"] and r["blockers"] == []
        with d.sess() as s:
            assert s.exec(select(Deployment)).all() == [] and s.exec(select(DeployTarget)).all() == []
        assert not ctx.data_dir.exists() or not list(ctx.data_dir.iterdir())

    def test_analyze_reports_blockers(self, d):
        ssr = d.c.post("/api/v1/app/sitehost/analyze", json={"files": {"package.json": json.dumps({"dependencies": {"next": "15"}}), "app/page.tsx": "x"}}, headers=d.auth()).json()
        assert not ssr["ok"] and ssr["blockers"][0]["code"] == "UNSUPPORTED_RUNTIME"
        vite = d.c.post("/api/v1/app/sitehost/analyze", json={"files": VITE}, headers=d.auth()).json()
        assert not vite["ok"] and vite["blockers"][0]["code"] == "BUILD_SANDBOX_UNAVAILABLE"
        leak = d.c.post("/api/v1/app/sitehost/analyze", json={"files": site(**{"k.js": "x='AKIA" + "ABCDEFGHIJKLMNOP'"})}, headers=d.auth()).json()
        assert not leak["ok"] and leak["blockers"][0]["code"] == "SECRETS_DETECTED" and "ABCDEFGHIJKLMNOP" not in json.dumps(leak)
        bad = d.c.post("/api/v1/app/sitehost/analyze", json={"files": {"../x": "y"}}, headers=d.auth()).json()
        assert not bad["ok"] and bad["error"]["code"] == "INVALID_PATH"

    def test_new_routes_need_auth(self, d):
        assert d.c.get("/api/v1/app/sitehost/projects").status_code == 401
        assert d.c.post("/api/v1/app/sitehost/analyze", json={"files": {}}).status_code == 401

# ── custom domains ───────────────────────────────────────────────────────────
from app.sitehost import domains as dom_mod  # noqa: E402

DOM = "/api/v1/app/sitehost"


class FakeDns:
    def __init__(self):
        self.records: dict[tuple[str, str], list[str]] = {}
        self.timeout = False

    def set(self, name, rtype, *values):
        self.records[(name, rtype)] = list(values)

    def __call__(self, name, rtype):
        if self.timeout:
            raise dom_mod.DnsUnavailable("timeout")
        return list(self.records.get((name, rtype), []))


@pytest.fixture
def dns(d, monkeypatch):
    fake = FakeDns()
    monkeypatch.setattr(dom_mod, "lookup", fake)
    dom_mod.invalidate()
    saved = (ctx.public_ip, ctx.cname_target, ctx.tls_mode)
    ctx.public_ip, ctx.cname_target, ctx.tls_mode = "", "", "none"
    yield fake
    ctx.public_ip, ctx.cname_target, ctx.tls_mode = saved
    dom_mod.invalidate()


def add(d, host, project="proj-1", who=None, env="production"):
    return d.c.post(f"{DOM}/projects/{project}/domains", json={"hostname": host, "env": env}, headers=d.auth(who))


def rec(body, rtype):
    return next(x for x in body["records"] if x["type"] == rtype)


def check(d, body, who=None):
    return d.c.post(f"{DOM}/domains/{body['id']}/check", headers=d.auth(who)).json()


class TestDomains:
    def test_needs_a_deployed_target_first(self, d, dns):
        r = add(d, "www.example.com")
        assert r.status_code == 409 and r.json()["error"]["code"] == "DEPLOY_FIRST"

    @pytest.mark.parametrize("bad", ["localhost", "example", "1.2.3.4", "-bad-.com", "acme.localhost", "a..b.com", "x" * 64 + ".com"])
    def test_rejects_invalid_and_reserved(self, d, dns, bad):
        d.deploy()
        r = add(d, bad)
        assert r.status_code == 400 and r.json()["error"]["code"] in ("INVALID_DOMAIN", "RESERVED_DOMAIN")

    def test_normalises_and_lists_records(self, d, dns):
        d.deploy()
        r = add(d, "HTTPS://WWW.Example.com/some/path")
        assert r.status_code == 201
        body = r.json()
        assert body["hostname"] == "www.example.com" and body["status"] == "PENDING" and body["url"] is None
        assert rec(body, "TXT")["name"] == "_aakaar-verify.www.example.com"
        assert rec(body, "TXT")["value"].startswith("aakaar-verify=")
        assert rec(body, "CNAME")["value"].endswith(".localhost")
        assert add(d, "www.example.com").status_code == 200  # same project again: idempotent
        assert len(d.c.get(f"{DOM}/projects/proj-1/domains", headers=d.auth()).json()["domains"]) == 1

    def test_apex_gets_a_record_when_public_ip_is_set(self, d, dns):
        ctx.public_ip = "203.0.113.7"
        d.deploy()
        body = add(d, "example.co.uk").json()
        assert body["apex"] is True
        assert rec(body, "A")["value"] == "203.0.113.7" and rec(body, "ALIAS")["optional"] is True
        assert not any(x["type"] == "CNAME" for x in body["records"])

    def test_verify_then_serve_production_release(self, d, dns):
        d.deploy(files=site(index="<!doctype html><title>prod</title><h1>Production</h1>"))
        body = add(d, "www.example.com").json()
        assert "Production" not in d.host_get("www.example.com:8000").text  # not verified: not served

        r = check(d, body)
        assert r["status"] == "PENDING" and "TXT" in r["last_error"]

        dns.set(rec(body, "TXT")["name"], "TXT", rec(body, "TXT")["value"])
        dns.set("www.example.com", "CNAME", rec(body, "CNAME")["value"])
        r = check(d, body)
        assert r["status"] == "ACTIVE" and r["ownership_ok"] and r["routing_ok"] and r["last_error"] is None
        assert r["url"] == "http://www.example.com:8000"

        page = d.host_get("www.example.com:8000")
        assert page.status_code == 200 and "Production" in page.text
        assert "X-Robots-Tag" not in page.headers  # production on its own domain is indexable
        assert d.c.get(f"{DOM}/domains/tls-ask", params={"domain": "www.example.com"}).status_code == 200

    def test_new_release_shows_on_the_domain(self, d, dns):
        d.deploy(files=site(index="<!doctype html><h1>v1</h1>"))
        body = add(d, "www.example.com").json()
        dns.set(rec(body, "TXT")["name"], "TXT", rec(body, "TXT")["value"])
        check(d, body)
        assert "v1" in d.host_get("www.example.com:8000").text
        d.deploy(files=site(index="<!doctype html><h1>v2</h1>"))
        assert "v2" in d.host_get("www.example.com:8000").text

    def test_ownership_without_routing_is_active_but_flagged(self, d, dns):
        d.deploy()
        body = add(d, "shop.example.com").json()
        dns.set(rec(body, "TXT")["name"], "TXT", rec(body, "TXT")["value"])
        r = check(d, body)
        assert r["status"] == "ACTIVE" and not r["routing_ok"] and "point" in r["last_error"]

    def test_flattened_apex_counts_as_routed(self, d, dns):
        d.deploy()
        body = add(d, "example.com").json()
        dns.set(rec(body, "TXT")["name"], "TXT", rec(body, "TXT")["value"])
        dns.set(rec(body, "ALIAS")["value"], "A", "198.51.100.4")
        dns.set("example.com", "A", "198.51.100.4")
        assert check(d, body)["routing_ok"] is True

    def test_wrong_txt_value_does_not_verify(self, d, dns):
        d.deploy()
        body = add(d, "www.example.com").json()
        dns.set("_aakaar-verify.www.example.com", "TXT", "aakaar-verify=someone-elses-token")
        r = check(d, body)
        assert r["status"] == "PENDING" and "different value" in r["last_error"]
        assert d.c.get(f"{DOM}/domains/tls-ask", params={"domain": "www.example.com"}).status_code == 404

    def test_dns_timeout_is_reported(self, d, dns):
        d.deploy()
        body = add(d, "www.example.com").json()
        dns.timeout = True
        r = check(d, body)
        assert r["status"] == "PENDING" and "timed out" in r["last_error"]

    def test_domain_belongs_to_one_project_and_owner(self, d, dns):
        d.deploy()
        d.deploy(project="proj-2")
        d.deploy(project="bob-proj", who=d.bob)
        assert add(d, "www.example.com").status_code == 201
        assert add(d, "www.example.com", project="proj-2").json()["error"]["code"] == "DOMAIN_TAKEN"
        assert add(d, "www.example.com", project="bob-proj", who=d.bob).status_code == 409
        body = d.c.get(f"{DOM}/projects/proj-1/domains", headers=d.auth()).json()["domains"][0]
        # bob can't see, check or delete alice's domain
        assert d.c.post(f"{DOM}/domains/{body['id']}/check", headers=d.auth(d.bob)).status_code == 404
        assert d.c.delete(f"{DOM}/domains/{body['id']}", headers=d.auth(d.bob)).status_code == 404
        assert d.c.get(f"{DOM}/projects/proj-1/domains", headers=d.auth(d.bob)).json()["domains"] == []

    def test_remove_stops_serving(self, d, dns):
        d.deploy(files=site(index="<!doctype html><h1>Served</h1>"))
        body = add(d, "www.example.com").json()
        dns.set(rec(body, "TXT")["name"], "TXT", rec(body, "TXT")["value"])
        check(d, body)
        assert "Served" in d.host_get("www.example.com:8000").text
        assert d.c.delete(f"{DOM}/domains/{body['id']}", headers=d.auth()).status_code == 204
        assert "Served" not in d.host_get("www.example.com:8000").text
        assert d.c.get(f"{DOM}/domains/tls-ask", params={"domain": "www.example.com"}).status_code == 404

    def test_https_mode_urls(self, d, dns):
        ctx.tls_mode = "on-demand"
        d.deploy()
        body = add(d, "www.example.com").json()
        dns.set(rec(body, "TXT")["name"], "TXT", rec(body, "TXT")["value"])
        r = check(d, body)
        assert r["https"] is True and r["url"] == "https://www.example.com"

    def test_requires_sign_in(self, d, dns):
        assert d.c.get(f"{DOM}/projects/proj-1/domains").status_code == 401
        assert d.c.get(f"{DOM}/domains/search", params={"q": "acme"}).status_code == 401


class TestDomainSearch:
    def test_names(self):
        base, names = dom_mod.search_names("My Shop")
        assert base == "myshop" and names[0] == "myshop.com" and "myshop.io" in names
        base, names = dom_mod.search_names("cool-site.dev")
        assert names[0] == "cool-site.dev" and names.count("cool-site.dev") == 1
        with pytest.raises(dom_mod.DomainError):
            dom_mod.search_names("!!!")

    def test_search_endpoint_uses_rdap_and_prices(self, d, monkeypatch):
        import httpx

        def handler(request: httpx.Request):
            if request.url.host == "rdap.org":
                return httpx.Response(404 if request.url.path.endswith("acme.io") else 200, json={})
            if request.url.host == "api.porkbun.com":
                return httpx.Response(200, json={"status": "SUCCESS", "pricing": {"io": {"registration": "28.12", "renewal": "45.00"}, "com": {"registration": "11.08", "renewal": "11.08"}}})
            return httpx.Response(500)

        real = httpx.AsyncClient
        monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(handler), **kw))
        dom_mod._search_cache.clear()
        dom_mod._price_cache.update(at=0.0, data=None, fetched_at=None)
        body = d.c.get(f"{DOM}/domains/search", params={"q": "acme"}, headers=d.auth()).json()
        by = {r["domain"]: r for r in body["results"]}
        assert by["acme.io"]["available"] is True and by["acme.com"]["available"] is False
        assert by["acme.io"]["prices"]["porkbun"]["registration"] == "28.12"
        assert {r["id"] for r in body["registrars"]} >= {"cloudflare", "porkbun", "namecheap", "godaddy"}
        assert all("{domain}" in r["search_url"] and r["search_url"].startswith("https://") for r in body["registrars"])
        dom_mod._price_cache.update(at=0.0, data=None, fetched_at=None)
        dom_mod._search_cache.clear()

    def test_search_survives_lookup_failures(self, d, monkeypatch):
        import httpx

        real = httpx.AsyncClient
        monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(lambda r: httpx.Response(503)), **kw))
        dom_mod._search_cache.clear()
        dom_mod._price_cache.update(at=0.0, data=None, fetched_at=None)
        body = d.c.get(f"{DOM}/domains/search", params={"q": "zzz"}, headers=d.auth()).json()
        assert all(r["available"] is None for r in body["results"]) and body["live_prices"] == {}


# ══ platform: settings, env & secrets, lease worker, monitoring, providers, git ══
import hashlib as _hashlib  # noqa: E402
import hmac as _hmac  # noqa: E402
import io as _io  # noqa: E402
import tarfile as _tarfile  # noqa: E402
from datetime import timedelta as _td  # noqa: E402

import httpx as _httpx  # noqa: E402

from app.sitehost import gitdeploy, monitor, projectcfg, providers, vault  # noqa: E402
from app.sitehost import worker as wk  # noqa: E402
from app.sitehost.models import utcnow as _utcnow  # noqa: E402

API = "/api/v1/app/sitehost"


@pytest.fixture
def keyed(monkeypatch):
    monkeypatch.setenv("SITEHOST_SECRETS_KEY", "test-vault-key-0123456789")
    return True


class EnvSandbox(FakeSandbox):
    """FakeSandbox that also records the environment and can print / emit given text."""

    def __init__(self, files=None, say=None, **kw):
        super().__init__(files=files, **kw)
        self.envs, self.say = [], say

    def run(self, argv, cwd, env, timeout_s, on_line, should_cancel, log_cap_bytes):
        self.envs.append(dict(env))
        if self.say and argv[1] not in ("install", "ci"):
            on_line(self.say)
        return super().run(argv, cwd, env, timeout_s, on_line, should_cancel, log_cap_bytes)


def logs_text(d, dep_id):
    return "\n".join(l["line"] for l in d.logs(dep_id)["lines"]) if "lines" in d.logs(dep_id) else json.dumps(d.logs(dep_id))


class TestVault:
    def test_roundtrip_tamper_and_mask(self, keyed):
        token = vault.seal("hunter2-very-secret")
        assert "hunter2" not in token and vault.open_(token) == "hunter2-very-secret"
        with pytest.raises(vault.VaultError):
            vault.open_(token[:-4] + "AAAA")
        assert vault.mask("short") == "••••••••" and vault.mask("abcdefghijklmnop").endswith("mnop")

    def test_no_key_is_reported(self, monkeypatch):
        monkeypatch.setenv("SITEHOST_SECRETS_KEY", "")
        monkeypatch.setenv("SECRET_KEY", "")
        with pytest.raises(vault.VaultError):
            vault.seal("x")


class TestBuildSettings:
    def test_save_validate_and_read(self, d):
        r = d.c.put(f"{API}/projects/proj-1/settings", json={"root_dir": "/apps/web/", "build_command": "npm run build:prod", "output_dir": "dist"}, headers=d.auth())
        assert r.status_code == 200 and r.json()["root_dir"] == "apps/web" and r.json()["build_command"] == "npm run build:prod"
        for bad in ({"build_command": "npm run build; rm -rf /"}, {"build_command": "bash build.sh"}, {"install_command": "npm i `whoami`"}, {"output_dir": "../etc"}, {"root_dir": "C:/x"}):
            r = d.c.put(f"{API}/projects/proj-1/settings", json=bad, headers=d.auth())
            assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_SETTING", bad
        assert d.c.get(f"{API}/projects/proj-1/settings", headers=d.auth(d.bob)).json()["build_command"] == ""  # per owner

    def test_root_dir_selects_the_app(self, d):
        d.c.put(f"{API}/projects/proj-1/settings", json={"root_dir": "site"}, headers=d.auth())
        dep = d.get(d.deploy({"site/index.html": "<!doctype html><h1>From site/</h1>", "README.md": "x", "other/index.html": "<h1>nope</h1>"}).json()["id"])
        assert dep["status"] == "LIVE", dep
        assert "From site/" in d.host_get(dep["url"]).text

    def test_missing_root_dir_fails_clearly(self, d):
        d.c.put(f"{API}/projects/proj-1/settings", json={"root_dir": "apps/web"}, headers=d.auth())
        dep = d.get(d.deploy().json()["id"])
        assert dep["status"] == "FAILED" and dep["error"]["code"] == "ROOT_NOT_FOUND"

    def test_commands_and_output_dir_override_detection(self, d):
        sb = EnvSandbox(files={"build/index.html": INDEX, "build/style.css": "x", "build/app.js": "y"})
        ctx.sandbox = sb
        d.c.put(f"{API}/projects/proj-1/settings", json={"install_command": "npm ci", "build_command": "npm run build:prod", "output_dir": "build"}, headers=d.auth())
        dep = d.get(d.deploy(VITE).json()["id"])
        assert dep["status"] == "LIVE", dep
        assert ["npm", "ci"] in sb.calls and ["npm", "run", "build:prod"] in sb.calls


class TestEnvVars:
    def test_set_list_mask_and_validate(self, d, keyed):
        put = lambda body, who=None: d.c.put(f"{API}/projects/proj-1/env", json=body, headers=d.auth(who))
        assert put({"key": "API_TOKEN", "value": "sk_live_abcdefghijklmnop"}).json()["secret"] is True
        assert put({"key": "VITE_API_URL", "value": "https://api.example.com"}).json()["secret"] is False
        rows = {v["key"]: v for v in d.c.get(f"{API}/projects/proj-1/env", headers=d.auth()).json()["variables"]}
        assert rows["API_TOKEN"]["value"] is None and rows["API_TOKEN"]["preview"].endswith("mnop")
        assert "sk_live_abcdefghijklmnop" not in json.dumps(rows)
        assert rows["VITE_API_URL"]["value"] == "https://api.example.com"
        assert put({"key": "PATH", "value": "x"}).json()["error"]["code"] == "RESERVED_KEY"
        assert put({"key": "1BAD", "value": "x"}).json()["error"]["code"] == "INVALID_KEY"
        assert d.c.get(f"{API}/projects/proj-1/env", headers=d.auth(d.bob)).json()["variables"] == []
        var_id = rows["API_TOKEN"]["id"]
        assert d.c.delete(f"{API}/projects/proj-1/env/{var_id}", headers=d.auth(d.bob)).status_code == 404
        assert d.c.delete(f"{API}/projects/proj-1/env/{var_id}", headers=d.auth()).status_code == 204

    def test_stored_encrypted(self, d, keyed):
        d.c.put(f"{API}/projects/proj-1/env", json={"key": "DB_PASSWORD", "value": "correct-horse-battery"}, headers=d.auth())
        with d.sess() as s:
            row = s.exec(select(app.sitehost.models.EnvVar)).first()
        assert "correct-horse" not in row.value_enc and vault.open_(row.value_enc) == "correct-horse-battery"

    def test_build_gets_env_specific_values_and_logs_are_redacted(self, d, keyed):
        sb = EnvSandbox(say="token is sk_live_abcdefghijklmnop ok")
        ctx.sandbox = sb
        put = lambda body: d.c.put(f"{API}/projects/proj-1/env", json=body, headers=d.auth())
        put({"key": "API_TOKEN", "value": "sk_live_abcdefghijklmnop"})
        put({"key": "VITE_MODE", "value": "everywhere", "env": "all"})
        put({"key": "VITE_MODE", "value": "prod-only", "env": "production"})
        dep = d.get(d.deploy(VITE).json()["id"])
        assert dep["status"] == "LIVE", dep
        env = sb.envs[-1]
        assert env["API_TOKEN"] == "sk_live_abcdefghijklmnop" and env["VITE_MODE"] == "prod-only"
        text = json.dumps(d.logs(dep["id"]))
        assert "sk_live_abcdefghijklmnop" not in text and "[secret]" in text and "API_TOKEN" in text

    def test_secret_in_published_files_blocks_the_release(self, d, keyed):
        ctx.sandbox = EnvSandbox(files={"dist/index.html": INDEX, "dist/style.css": "x", "dist/app.js": "const k='super-secret-value-123'"})
        d.c.put(f"{API}/projects/proj-1/env", json={"key": "PRIVATE_KEY", "value": "super-secret-value-123"}, headers=d.auth())
        dep = d.get(d.deploy(VITE).json()["id"])
        assert dep["status"] == "FAILED" and dep["error"]["code"] == "SECRET_IN_OUTPUT"
        assert "super-secret-value-123" not in json.dumps([dep, d.logs(dep["id"])])

    def test_public_variable_may_be_inlined(self, d, keyed):
        ctx.sandbox = EnvSandbox(files={"dist/index.html": INDEX, "dist/style.css": "x", "dist/app.js": "fetch('https://api.example.com')"})
        d.c.put(f"{API}/projects/proj-1/env", json={"key": "VITE_API_URL", "value": "https://api.example.com"}, headers=d.auth())
        assert d.get(d.deploy(VITE).json()["id"])["status"] == "LIVE"

    def test_vault_unavailable(self, d, monkeypatch):
        monkeypatch.setenv("SITEHOST_SECRETS_KEY", "")
        monkeypatch.setenv("SECRET_KEY", "")
        r = d.c.put(f"{API}/projects/proj-1/env", json={"key": "A_KEY", "value": "x"}, headers=d.auth())
        assert r.status_code == 503 and r.json()["error"]["code"] == "VAULT_UNAVAILABLE"


@pytest.fixture
def external(d, monkeypatch):
    monkeypatch.setenv("SITEHOST_WORKER", "external")
    eng.worker = eng.Worker(inline=False)  # never started: submit() is a no-op in external mode
    return d


class TestLeaseWorker:
    def test_api_only_queues_and_a_worker_runs_it(self, external):
        d = external
        dep = d.deploy().json()
        assert d.get(dep["id"])["status"] == "QUEUED"
        w = wk.LeaseWorker(concurrency=1, worker_id="w1")
        assert w.tick() == 1
        w.wait_idle()
        done = d.get(dep["id"])
        assert done["status"] == "LIVE" and "Hello" in d.host_get(done["url"]).text
        with d.sess() as s:
            row = s.get(Deployment, dep["id"])
        assert row.lease_owner is None and row.attempts == 1

    def test_no_double_claim_and_one_release_per_environment(self, external):
        d = external
        a = d.deploy(files=site(index="<!doctype html><h1>a</h1>")).json()
        b = d.deploy(files=site(index="<!doctype html><h1>b</h1>")).json()
        first = wk.claim("w1")
        assert first == ("deploy", a["id"])
        assert wk.claim("w2") is None  # b is the same environment → waits
        c = d.deploy(files=site(), project="proj-2").json()
        assert wk.claim("w2") == ("deploy", c["id"])  # another environment can run meanwhile
        assert b["id"] != c["id"]

    def test_reaper_handles_dead_workers(self, external):
        d = external
        queued = d.deploy().json()["id"]
        building = d.deploy(project="proj-2").json()["id"]
        past = _utcnow() - _td(minutes=5)
        with d.sess() as s:
            q = s.get(Deployment, queued)
            q.lease_owner, q.lease_until, q.attempts = "dead", past, 1
            b = s.get(Deployment, building)
            b.status, b.stage, b.lease_owner, b.lease_until, b.attempts = "BUILDING", "build", "dead", past, 1
            s.add(q)
            s.add(b)
            s.commit()
        counts = wk.reap()
        assert counts["retry"] == 1 and counts["failed"] == 1
        assert d.get(building)["error"]["code"] == "WORKER_LOST"
        assert wk.claim("w9") == ("deploy", queued)  # claimable again

    def test_gives_up_after_max_attempts(self, external):
        d = external
        dep = d.deploy().json()["id"]
        with d.sess() as s:
            r = s.get(Deployment, dep)
            r.lease_owner, r.lease_until, r.attempts = "dead", _utcnow() - _td(minutes=1), wk.MAX_ATTEMPTS
            s.add(r)
            s.commit()
        wk.reap()
        assert d.get(dep)["status"] == "FAILED" and d.get(dep)["error"]["code"] == "WORKER_LOST"

    def test_rollback_runs_through_the_queue(self, external):
        d = external
        w = wk.LeaseWorker(concurrency=1, worker_id="w1")
        v1 = d.deploy(files=site(index="<!doctype html><h1>v1</h1>")).json()["id"]
        w.tick()
        w.wait_idle()
        v2 = d.deploy(files=site(index="<!doctype html><h1>v2</h1>")).json()["id"]
        w.tick()
        w.wait_idle()
        assert d.get(v2)["status"] == "LIVE"
        assert d.c.post(f"{API}/deployments/{v1}/rollback", headers=d.auth()).status_code == 202
        w.tick()
        w.wait_idle()
        assert d.get(v1)["status"] == "LIVE" and "v1" in d.host_get(d.get(v1)["url"]).text

    def test_migrate_adds_lease_columns_to_old_tables(self, tmp_path):
        from sqlalchemy import inspect, text
        from app.sitehost.models import migrate

        old = create_engine(f"sqlite:///{tmp_path / 'old.db'}")
        with old.begin() as c:
            c.execute(text("CREATE TABLE sitehost_deployments (id VARCHAR PRIMARY KEY, status VARCHAR)"))
        assert set(migrate(old)) == {"sitehost_deployments.lease_owner", "sitehost_deployments.lease_until", "sitehost_deployments.attempts"}
        assert {"lease_owner", "lease_until", "attempts"} <= {c["name"] for c in inspect(old).get_columns("sitehost_deployments")}
        assert migrate(old) == []  # idempotent
        old.dispose()


class TestMonitoring:
    def test_health_checks_uptime_and_alerts(self, d):
        dep = d.get(d.deploy().json()["id"])
        r = d.c.post(f"{API}/projects/proj-1/health/check", headers=d.auth()).json()
        prod = r["environments"]["production"]
        assert prod["status"] == "up" and prod["uptime_24h"] == 100.0 and prod["last"]["status_code"] == 200
        shutil.rmtree(ctx.data_dir / dep["id"] / "site")  # the live release breaks
        eng.resolver.invalidate()
        eng.resolver._manifests.clear()
        r = d.c.post(f"{API}/projects/proj-1/health/check", headers=d.auth()).json()
        prod = r["environments"]["production"]
        assert prod["status"] == "down" and prod["uptime_24h"] == 50.0
        labels = [e["label"] for e in d.c.get(f"{API}/projects/proj-1/activity", headers=d.auth()).json()["events"]]
        assert "Site down" in labels and "Went live" in labels and "Deployment queued" in labels
        assert d.c.get(f"{API}/projects/proj-1/health", headers=d.auth(d.bob)).json()["environments"] == {}
        assert d.c.get(f"{API}/projects/proj-1/activity", headers=d.auth(d.bob)).json()["events"] == []

    def test_usage_metering(self, d):
        dep = d.get(d.deploy().json()["id"])
        for _ in range(3):
            assert d.host_get(dep["url"]).status_code == 200
        u = d.c.get(f"{API}/usage", headers=d.auth()).json()
        assert u["requests_30d"] >= 3 and u["bytes_30d"] > 0 and u["storage_bytes"] > 0 and u["deployments_24h"] == 1
        assert u["projects"][0]["project_id"] == "proj-1"
        assert d.c.get(f"{API}/usage", headers=d.auth(d.bob)).json()["requests_30d"] == 0

    def test_quotas(self, d, monkeypatch):
        monkeypatch.setenv("SITEHOST_MAX_DEPLOYS_PER_DAY", "1")
        assert d.deploy().status_code == 202
        r = d.deploy(files=site(index="<!doctype html><h1>2</h1>"))
        assert r.status_code == 429 and r.json()["error"]["code"] == "QUOTA_DEPLOYMENTS"
        monkeypatch.setenv("SITEHOST_MAX_DEPLOYS_PER_DAY", "100")
        monkeypatch.setenv("SITEHOST_MAX_STORAGE_MB", "0")
        assert d.deploy(files=site(index="<!doctype html><h1>3</h1>")).json()["error"]["code"] == "QUOTA_STORAGE"


class FakeCloudflare:
    def __init__(self, zones=("example.com",), records=()):
        self.zones = [{"id": f"z-{z}", "name": z} for z in zones]
        self.records = [dict(r, id=r.get("id") or f"r{i}") for i, r in enumerate(records)]
        self.writes = []

    def __call__(self, req: _httpx.Request):
        path, q = req.url.path, req.url.params
        ok = lambda result: _httpx.Response(200, json={"success": True, "result": result})
        if req.headers.get("authorization") != "Bearer cf-token-123456":
            return _httpx.Response(403, json={"success": False, "errors": [{"message": "auth"}]})
        if path.endswith("/user/tokens/verify"):
            return ok({"status": "active"})
        if path.endswith("/zones"):
            return ok([z for z in self.zones if z["name"] == q.get("name")])
        if path.endswith("/dns_records") and req.method == "GET":
            return ok([r for r in self.records if r["name"] == q.get("name")])
        body = json.loads(req.content or b"{}")
        if req.method == "POST":
            rec = dict(body, id=f"new{len(self.records)}")
            self.records.append(rec)
            self.writes.append(("POST", rec["name"], rec["type"]))
            return ok(rec)
        rid = path.rsplit("/", 1)[-1]
        self.writes.append((req.method, rid))
        if req.method == "PUT":
            for r in self.records:
                if r["id"] == rid:
                    r.update(body)
            return ok({"id": rid})
        if req.method == "DELETE":
            self.records = [r for r in self.records if r["id"] != rid]
            return ok({"id": rid})
        return _httpx.Response(404)


@pytest.fixture
def cf(d, keyed, monkeypatch, dns):
    fake = FakeCloudflare(records=[
        {"id": "mx1", "type": "MX", "name": "example.com", "content": "mail.example.com"},
        {"id": "other", "type": "A", "name": "blog.example.com", "content": "198.51.100.9"},
        {"id": "theirs", "type": "TXT", "name": "_aakaar-verify.www.example.com", "content": '"google-site-verification=x"'},
    ])
    real = _httpx.Client
    monkeypatch.setattr(providers, "client", lambda **kw: real(transport=_httpx.MockTransport(fake), **kw))
    return fake


class TestCloudflareDns:
    def test_account_is_verified_and_token_never_returned(self, d, cf):
        r = d.c.post(f"{API}/providers", json={"provider": "cloudflare", "token": "cf-token-123456"}, headers=d.auth())
        assert r.status_code == 201 and "cf-token-123456" not in r.text and r.json()["label"] == "Cloudflare"
        assert "cf-token-123456" not in d.c.get(f"{API}/providers", headers=d.auth()).text
        bad = d.c.post(f"{API}/providers", json={"provider": "cloudflare", "token": "wrong-token-000"}, headers=d.auth())
        assert bad.status_code in (400, 403)
        assert d.c.get(f"{API}/providers", headers=d.auth(d.bob)).json()["accounts"] == []

    def _setup(self, d, host="www.example.com"):
        d.deploy()
        acc = d.c.post(f"{API}/providers", json={"provider": "cloudflare", "token": "cf-token-123456"}, headers=d.auth()).json()
        dom = d.c.post(f"{API}/projects/proj-1/domains", json={"hostname": host}, headers=d.auth()).json()
        return acc, dom

    def test_creates_only_the_needed_records(self, d, cf):
        acc, dom = self._setup(d)
        r = d.c.post(f"{API}/domains/{dom['id']}/auto-dns", json={"account_id": acc["id"]}, headers=d.auth()).json()
        assert r["zone"] == "example.com" and r["conflicts"] == 0
        assert {(a["type"], a["action"]) for a in r["actions"]} == {("TXT", "created"), ("CNAME", "created")}
        assert all(w[0] == "POST" for w in cf.writes)  # nothing updated or deleted
        names = {x["id"] for x in cf.records}
        assert {"mx1", "other", "theirs"} <= names  # unrelated + someone else's TXT untouched
        again = d.c.post(f"{API}/domains/{dom['id']}/auto-dns", json={"account_id": acc["id"]}, headers=d.auth()).json()
        assert {a["action"] for a in again["actions"]} == {"exists"}

    def test_conflict_is_reported_not_overwritten(self, d, cf):
        cf.records.append({"id": "old", "type": "A", "name": "www.example.com", "content": "203.0.113.50"})
        acc, dom = self._setup(d)
        r = d.c.post(f"{API}/domains/{dom['id']}/auto-dns", json={"account_id": acc["id"]}, headers=d.auth()).json()
        routing = next(a for a in r["actions"] if a["type"] == "CNAME")
        assert routing["action"] == "conflict" and "203.0.113.50" in routing["existing"]
        assert ("PUT", "old") not in cf.writes and ("DELETE", "old") not in cf.writes
        r = d.c.post(f"{API}/domains/{dom['id']}/auto-dns", json={"account_id": acc["id"], "replace": True}, headers=d.auth()).json()
        assert next(a for a in r["actions"] if a["type"] == "CNAME")["action"] == "replaced"
        assert ("PUT", "old") in cf.writes and not any(w[1] in ("mx1", "other") for w in cf.writes)

    def test_zone_missing_and_foreign_domain(self, d, cf):
        acc, dom = self._setup(d, host="www.notmine.org")
        r = d.c.post(f"{API}/domains/{dom['id']}/auto-dns", json={"account_id": acc["id"]}, headers=d.auth())
        assert r.status_code == 404 and r.json()["error"]["code"] == "ZONE_NOT_FOUND"
        assert d.c.post(f"{API}/domains/{dom['id']}/auto-dns", json={"account_id": acc["id"]}, headers=d.auth(d.bob)).status_code == 404


def _tarball(files: dict, top="octo-site-abc123"):
    buf = _io.BytesIO()
    with _tarfile.open(fileobj=buf, mode="w:gz") as tar:
        for name, data in files.items():
            raw = data.encode() if isinstance(data, str) else data
            info = _tarfile.TarInfo(f"{top}/{name}" if not name.startswith("/") and not name.startswith("..") else name)
            info.size = len(raw)
            tar.addfile(info, _io.BytesIO(raw))
        link = _tarfile.TarInfo(f"{top}/link.html")
        link.type, link.linkname = _tarfile.SYMTYPE, "/etc/passwd"
        tar.addfile(link)
    return buf.getvalue()


class FakeGitHub:
    SHA = "a" * 40
    SHA2 = "b" * 40

    def __init__(self, files=None):
        self.files = files or {"index.html": INDEX, "style.css": "body{}", "app.js": "1", "node_modules/x/i.js": "x", ".env": "SECRET=1", "../evil.txt": "x"}

    def __call__(self, req: _httpx.Request):
        p = req.url.path
        if p == "/repos/octo/site":
            return _httpx.Response(200, json={"default_branch": "main"})
        if p == "/repos/octo/site/branches":
            return _httpx.Response(200, json=[{"name": "main", "commit": {"sha": self.SHA}}, {"name": "feature", "commit": {"sha": self.SHA2}}])
        if p.startswith("/repos/octo/site/commits/"):
            ref = p.rsplit("/", 1)[-1]
            sha = {"main": self.SHA, "feature": self.SHA2}.get(ref, ref if len(ref) == 40 else None)
            return _httpx.Response(200, json={"sha": sha}) if sha else _httpx.Response(404, json={})
        if p.startswith("/repos/octo/site/tarball/"):
            return _httpx.Response(200, content=_tarball(self.files))
        return _httpx.Response(404, json={})


@pytest.fixture
def gh(d, keyed, monkeypatch):
    fake = FakeGitHub()
    real = _httpx.Client
    monkeypatch.setattr(gitdeploy, "client", lambda **kw: real(transport=_httpx.MockTransport(fake), **{k: v for k, v in kw.items() if k != "follow_redirects"}))
    return fake


def _sign(secret, body):
    return "sha256=" + _hmac.new(secret.encode(), body, _hashlib.sha256).hexdigest()


class TestGit:
    def test_fetch_is_safe(self, d, gh):
        files, sha = gitdeploy.fetch("https://github.com/octo/site", "main")
        assert sha == FakeGitHub.SHA and set(files) == {"index.html", "style.css", "app.js"}

    def test_repo_and_ref_validation(self):
        assert gitdeploy.parse_repo("https://github.com/octo/site.git") == "octo/site"
        for bad in ("", "octo", "https://evil.com/a/b/c", "octo/.."):
            with pytest.raises(gitdeploy.GitError):
                gitdeploy.parse_repo(bad)
        with pytest.raises(gitdeploy.GitError):
            gitdeploy.fetch("octo/site", "main..x")

    def test_link_deploy_and_branches(self, d, gh):
        r = d.c.put(f"{API}/projects/proj-1/git", json={"repo": "octo/site", "production_branch": "main"}, headers=d.auth())
        assert r.status_code == 200 and len(r.json()["webhook_secret"]) > 20
        assert "webhook_secret" not in d.c.get(f"{API}/projects/proj-1/git", headers=d.auth()).json()["link"]
        assert [b["name"] for b in d.c.get(f"{API}/git/branches", params={"repo": "octo/site"}, headers=d.auth()).json()["branches"]] == ["main", "feature"]
        dep = d.c.post(f"{API}/projects/proj-1/git/deploy", json={}, headers=d.auth()).json()
        assert dep["git"]["env"] == "production" and dep["commit"] == FakeGitHub.SHA
        assert d.get(dep["id"])["status"] == "LIVE"
        feat = d.c.post(f"{API}/projects/proj-1/git/deploy", json={"ref": "feature"}, headers=d.auth()).json()
        assert feat["git"]["env"] == "preview" and feat["commit"] == FakeGitHub.SHA2

    def test_webhook_push_deploys_once_and_checks_signature(self, d, gh):
        link = d.c.put(f"{API}/projects/proj-1/git", json={"repo": "octo/site"}, headers=d.auth()).json()
        url = f"{API}/hooks/github/{link['id']}"
        body = json.dumps({"ref": "refs/heads/main", "after": FakeGitHub.SHA}).encode()
        hdr = lambda sig, ev="push": {"x-hub-signature-256": sig, "x-github-event": ev, "content-type": "application/json"}
        assert d.c.post(url, content=body, headers=hdr("sha256=" + "0" * 64)).status_code == 401
        r = d.c.post(url, content=body, headers=hdr(_sign(link["webhook_secret"], body)))
        assert r.status_code == 202 and r.json()["env"] == "production" and r.json()["created"] is True
        again = d.c.post(url, content=body, headers=hdr(_sign(link["webhook_secret"], body)))
        assert again.json()["created"] is False  # redelivery doesn't deploy twice
        ping = b"{}"
        assert d.c.post(url, content=ping, headers=hdr(_sign(link["webhook_secret"], ping), "ping")).json()["event"] == "ping"
        fb = json.dumps({"ref": "refs/heads/feature", "after": FakeGitHub.SHA2}).encode()
        assert d.c.post(url, content=fb, headers=hdr(_sign(link["webhook_secret"], fb))).json()["env"] == "preview"
        d.c.put(f"{API}/projects/proj-1/git", json={"repo": "octo/site", "preview_branches": False}, headers=d.auth())
        assert "ignored" in d.c.post(url, content=fb, headers=hdr(_sign(link["webhook_secret"], fb))).json()
        assert d.c.post(f"{API}/hooks/github/nope", content=body, headers=hdr("x")).status_code == 404


class TestDomainClaims:
    """QA round 2: claiming a hostname — races and squatting (BUG-024, BUG-025)."""

    def test_two_accounts_claiming_at_once_get_one_owner_and_no_500(self, d, dns):
        from concurrent.futures import ThreadPoolExecutor

        d.deploy()
        d.deploy(project="bob-proj", who=d.bob)
        with ThreadPoolExecutor(2) as pool:
            codes = list(pool.map(lambda a: add(d, "race.example.com", **a).status_code, [{}, {"project": "bob-proj", "who": d.bob}]))
        assert sorted(codes) == [201, 409], codes

    def test_a_squatter_cannot_keep_the_real_owner_out(self, d, dns):
        d.deploy()
        d.deploy(project="bob-proj", who=d.bob)
        # bob (who doesn't own shop.example.com) claims it first and never verifies
        assert add(d, "shop.example.com", project="bob-proj", who=d.bob).status_code == 201
        # alice is told how to prove it's hers…
        r = add(d, "shop.example.com")
        assert r.status_code == 409 and r.json()["error"]["code"] == "DOMAIN_TAKEN"
        proof = r.json()["error"]["takeover"]
        assert proof["type"] == "TXT" and proof["name"] == "_aakaar-verify.shop.example.com" and proof["value"].startswith("aakaar-verify=")
        # …and once her record is in DNS, the claim is hers (bob's is gone)
        dns.set("_aakaar-verify.shop.example.com", "TXT", proof["value"])
        r = add(d, "shop.example.com")
        assert r.status_code == 201 and r.json()["status"] == "ACTIVE", r.text
        assert d.c.get(f"{DOM}/projects/bob-proj/domains", headers=d.auth(d.bob)).json()["domains"] == []

    def test_the_takeover_value_is_per_account_and_bobs_record_proves_nothing_for_alice(self, d, dns):
        d.deploy()
        d.deploy(project="proj-2")
        d.deploy(project="bob-proj", who=d.bob)
        add(d, "shop.example.com")  # alice holds it
        bob_proof = add(d, "shop.example.com", project="bob-proj", who=d.bob).json()["error"]["takeover"]
        alice_view = add(d, "shop.example.com", project="proj-2").json()  # alice, other project: her own value
        assert alice_view["error"]["code"] == "DOMAIN_TAKEN"
        dns.set("_aakaar-verify.shop.example.com", "TXT", "aakaar-verify=something-else")
        assert add(d, "shop.example.com", project="bob-proj", who=d.bob).status_code == 409  # no record, no takeover
        assert bob_proof["value"] != alice_view["error"].get("takeover", {}).get("value")
