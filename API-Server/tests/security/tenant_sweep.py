"""Cross-tenant (IDOR) sweep of the whole AakaarIO API — QA phase 3.

User A creates real resources; user B then calls EVERY operation that takes an ID
in its path with A's IDs. A 2xx for B is a potential leak and is listed for
manual review. Runs the real app on an isolated temp database."""
import json
import os
import re
import sys
import tempfile
from pathlib import Path

os.environ["DATABASE_URI"] = f"sqlite:///{Path(tempfile.mkdtemp()) / 'idor.db'}"
os.environ.setdefault("PYTHONIOENCODING", "utf-8")
sys.path.insert(0, os.getcwd())

from fastapi.testclient import TestClient  # noqa: E402

import app.cai as cai  # noqa: E402
from app.core.config import limiter  # noqa: E402

limiter.enabled = False  # the sweep makes many calls; rate limits are tested elsewhere
api = TestClient(cai.app, base_url="http://localhost:8000")
P = "/api/v1/app"


def signup(name, email):
    r = api.post(f"{P}/user/auth/signup", data={"fullname": name, "email": email, "password": "Sweep1!pass"})
    assert r.status_code in (200, 201), r.text
    tok = r.json().get("token") or api.post(f"{P}/user/auth/login", data={"email": email, "password": "Sweep1!pass"}).json()["token"]
    return {"Authorization": f"Bearer {tok}"}


A = signup("Alice Owner", "alice.sweep@example.com")
B = signup("Bob Intruder", "bob.sweep@example.com")
ids: dict[str, set] = {}


def keep(name, value):
    if value not in (None, ""):
        ids.setdefault(name, set()).add(str(value))


def grab(obj, prefix=""):
    """Collect every id-looking value from A's responses."""
    if isinstance(obj, dict):
        for k, v in obj.items():
            if isinstance(v, (str, int)) and (k == "id" or k.endswith("_id") or k in ("key", "slug", "uid")):
                keep(k if k != "id" else prefix or "id", v)
            grab(v, k[:-1] if k.endswith("s") else k)
    elif isinstance(obj, list):
        for x in obj:
            grab(x, prefix)


# ── A creates resources across modules
created = {}
r = api.post(f"{P}/maintenance/projects", headers=A, json={"name": "Alice Shop", "url": "https://example.com", "components": ["website"]})
created["maintenance project"] = r.status_code
if r.is_success:
    grab(r.json(), "project")
    pj = r.json().get("project", r.json())
    keep("project_id", pj.get("id"))
r = api.post(f"{P}/deployer/applications", headers=A, json={"name": "Alice App"})
created["deployer application"] = r.status_code
if r.is_success:
    grab(r.json(), "app")
    keep("app_id", (r.json().get("application") or r.json()).get("id"))
r = api.post(f"{P}/sitehost/deployments", headers=A, json={"project_id": "alice-site", "env": "production", "files": {"index.html": "<h1>Alice</h1>"}})
created["sitehost deployment"] = r.status_code
if r.is_success:
    grab(r.json(), "deployment")
keep("project_id", "alice-site")
r = api.post(f"{P}/catalog/favorites", headers=A, json={"kind": "template", "id": "saas-landing"})
created["catalog favorite"] = r.status_code
r = api.post(f"{P}/boss/runs", headers=A, json={"requirement": "A simple landing page for Alice's bakery", "project_name": "Alice Bakery"})
created["bolt run"] = r.status_code
if r.is_success:
    grab(r.json(), "run")
    keep("run_id", r.json().get("id") or r.json().get("run_id"))
# list endpoints give more of A's ids (components, incidents …)
for pid in list(ids.get("project_id", [])):
    for sub in ("", "/components", "/incidents", "/checks", "/events", "/repairs"):
        rr = api.get(f"{P}/maintenance/projects/{pid}{sub}", headers=A)
        if rr.is_success:
            grab(rr.json(), {"": "project", "/components": "component", "/incidents": "incident", "/repairs": "repair"}.get(sub, ""))
for path in [f"{P}/maintenance/projects", f"{P}/deployer/applications", f"{P}/sitehost/projects", f"{P}/boss/runs"]:
    rr = api.get(path, headers=A)
    if rr.is_success:
        grab(rr.json())
user_a = api.get(f"{P}/user/me", headers=A)
if user_a.is_success:
    keep("uid", user_a.json().get("uid"))

print("A created:", created)
print("A's ids:", {k: sorted(v)[:3] for k, v in ids.items()})

# ── B calls every id-bearing operation with A's ids
spec = cai.app.openapi()
public_ok = re.compile(r"/(catalog/(templates|gallery|items)|pricing/(book|quote)|status|heartbeat|ingest|webhooks|sites/)")
findings, tested = [], 0
for path, ops in spec["paths"].items():
    params = re.findall(r"{(\w+)}", path)
    if not params:
        continue
    pools = []
    for name in params:
        pool = ids.get(name) or ids.get(name.replace("_id", ""))
        pools.append(sorted(pool)[:4] if pool else None)
    if any(p is None for p in pools):
        continue
    import itertools
    urls = []
    for combo in itertools.product(*pools):
        url = path
        for name, val in zip(params, combo):
            url = url.replace("{" + name + "}", val, 1)
        urls.append(url)
    for method in ops:
        if method not in ("get", "post", "put", "patch", "delete"):
            continue
        for url in urls:
            tested += 1
            r = api.request(method.upper(), url, headers=B, json={})
            if 200 <= r.status_code < 300 and not public_ok.search(path):
                body = r.text[:160].replace("\n", " ")
                findings.append((method.upper(), url.replace(P, ""), r.status_code, body))
print(f"\nB tried {tested} operations on A's resources")
for f in findings:
    print("2xx FOR B:", *f)
print(f"{len(findings)} potential cross-tenant responses")

# ── no sign-in at all: every operation (with A's ids where needed)
anon, n_anon = [], 0
for path, ops in spec["paths"].items():
    params = re.findall(r"{(\w+)}", path)
    url = path
    ok = True
    for name in params:
        pool = ids.get(name) or ids.get(name.replace("_id", ""))
        if not pool:
            ok = False
            break
        url = url.replace("{" + name + "}", sorted(pool)[0], 1)
    if not ok:
        continue
    for method in ops:
        if method not in ("get", "post", "put", "patch", "delete"):
            continue
        n_anon += 1
        r = api.request(method.upper(), url, json={})
        if 200 <= r.status_code < 300:
            anon.append((method.upper(), path))
print(f"\nanonymous: tried {n_anon} operations; {len(anon)} answered 2xx without sign-in")
for a in anon:
    print("ANON 2xx:", *a)
