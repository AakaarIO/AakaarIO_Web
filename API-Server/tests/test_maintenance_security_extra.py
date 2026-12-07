# tests/test_maintenance_security_extra.py
#
# Extra Maintenance IO security checks (offline). They reuse the `w` test world
# from tests/test_maintenance.py and add cases the first file doesn't cover:
#   1. a non-member can't touch ANY project route of someone else's project
#   2. a signed-out caller is refused on the signed-in routes
#   3. a viewer can't change anything
#   4. public key-based endpoints: wrong key, bad/huge body
#   5. tricky private-address spellings are blocked by netguard
#
# Run:  python -m pytest tests/test_maintenance_security_extra.py -q

from __future__ import annotations

import pytest

from app.maintenance import netguard
from tests.test_maintenance import M, w  # noqa: F401  (w is the shared fixture)


def _project(w, who="alice"):
    r = w.post("/projects", {"name": "Store", "url": "https://store.example.com", "project_type": "ecommerce", "components": ["uptime"]}, who=who)
    assert r.status_code == 201, r.text
    return r.json()["id"]


# 1. Another user's project: always "not found", never data ---------------------
PROJECT_GETS = ["", "/overview", "/components", "/incidents", "/repairs", "/channels", "/deliveries",
                "/activity", "/members", "/usage", "/analysis", "/dashboard", "/infrastructure", "/report", "/integrations", "/snippet"]


@pytest.mark.parametrize("suffix", PROJECT_GETS)
def test_non_member_gets_404_on_every_project_read(w, suffix):
    pid = _project(w)
    r = w.get(f"/projects/{pid}{suffix}", who="bob")
    assert r.status_code == 404, (suffix, r.status_code, r.text[:200])


def test_non_member_cannot_change_anything(w):
    pid = _project(w)
    comp = w.get(f"/projects/{pid}/components").json()["components"][0]["id"]
    attempts = [
        ("patch", f"/projects/{pid}", {"name": "hacked"}),
        ("delete", f"/projects/{pid}", None),
        ("post", f"/projects/{pid}/monitoring", {"active": False}),
        ("post", f"/projects/{pid}/members", {"email": "bob@example.com", "role": "admin"}),
        ("post", f"/projects/{pid}/components", {"kind": "security"}),
        ("post", f"/projects/{pid}/components/{comp}/run", {}),
        ("delete", f"/projects/{pid}/components/{comp}", None),
        ("post", f"/projects/{pid}/channels", {"kind": "webhook", "target": "https://example.com/h"}),
        ("put", f"/projects/{pid}/budgets", {"monthly_usd": 1}),
    ]
    for method, path, body in attempts:
        if method == "post":
            r = w.post(path, body, who="bob")
        elif method == "patch":
            r = w.patch(path, body, who="bob")
        elif method == "delete":
            r = w.delete(path, who="bob")
        else:
            r = w.c.put(M + path, json=body, headers=w.auth("bob"))
        assert r.status_code == 404, (method, path, r.status_code, r.text[:200])
    # and the project is untouched
    assert w.get(f"/projects/{pid}").json()["name"] == "Store"
    assert len(w.get(f"/projects/{pid}/components").json()["components"]) == 1


def test_portfolio_only_lists_my_projects(w):
    mine = _project(w, "alice")
    theirs = _project(w, "bob")
    a = {p["id"] for p in w.get("/portfolio", who="alice").json()["projects"]}
    b = {p["id"] for p in w.get("/portfolio", who="bob").json()["projects"]}
    assert mine in a and theirs not in a
    assert theirs in b and mine not in b


# 2. Signed out -------------------------------------------------------------------
@pytest.mark.parametrize("method,path", [("get", "/portfolio"), ("get", "/projects/x"), ("post", "/projects"), ("get", "/notifications"), ("delete", "/projects/x")])
def test_signed_out_is_refused(w, method, path):
    r = getattr(w.c, method)(M + path)
    assert r.status_code in (401, 403), (method, path, r.status_code)


def test_garbage_token_is_refused(w):
    r = w.c.get(M + "/portfolio", headers={"Authorization": "Bearer not-a-real-token"})
    assert r.status_code in (401, 403)


# 3. Viewer = read only -----------------------------------------------------------
def test_viewer_cannot_change_things(w):
    pid = _project(w)
    w.post(f"/projects/{pid}/members", {"email": "bob@example.com", "role": "viewer"})
    comp = w.get(f"/projects/{pid}/components").json()["components"][0]["id"]
    assert w.get(f"/projects/{pid}", who="bob").status_code == 200  # can read
    blocked = [
        w.patch(f"/projects/{pid}", {"name": "x"}, who="bob"),
        w.delete(f"/projects/{pid}", who="bob"),
        w.post(f"/projects/{pid}/components", {"kind": "security"}, who="bob"),
        w.delete(f"/projects/{pid}/components/{comp}", who="bob"),
        w.post(f"/projects/{pid}/monitoring", {"active": False}, who="bob"),
        w.post(f"/projects/{pid}/channels", {"kind": "webhook", "target": "https://example.com/h"}, who="bob"),
        w.post(f"/projects/{pid}/repairs/nope/approve", who="bob"),
        w.post(f"/projects/{pid}/repairs/nope/execute", who="bob"),
    ]
    for r in blocked:
        assert r.status_code in (403, 404), (r.request.method, r.request.url.path, r.status_code, r.text[:150])
        assert r.status_code != 200
    assert w.get(f"/projects/{pid}").json()["name"] == "Store"


# 4. Public key-based endpoints ---------------------------------------------------
def _key(w, pid):
    return w.get(f"/projects/{pid}/snippet").json()["ingest_url"].rsplit("/", 1)[1]


def test_ingest_wrong_key_and_bad_body(w):
    pid = _project(w)
    key = _key(w, pid)
    ok = w.c.post(f"{M}/ingest/{key}", json={"events": [{"type": "error", "message": "boom"}]})
    assert ok.status_code in (200, 202), ok.text
    assert w.c.post(f"{M}/ingest/mio_0000000000000000", json={"events": [{"type": "error"}]}).status_code == 404
    assert w.c.post(f"{M}/ingest/{key}", content=b"not json", headers={"Content-Type": "application/json"}).status_code in (400, 422)
    assert w.c.post(f"{M}/ingest/{key}", json={"events": "nope"}).status_code in (400, 422)
    assert w.c.post(f"{M}/ingest/{key}", json=[1, 2, 3]).status_code in (400, 422)


def test_usage_ingest_wrong_key_and_huge_body(w):
    pid = _project(w)
    key = _key(w, pid)
    assert w.c.post(f"{M}/usage/mio_0000000000000000", json={"events": []}).status_code in (404, 400)
    big = b'{"events": [' + b'{"provider":"x"},' * 30000 + b'{"provider":"x"}]}'
    assert len(big) > 256 * 1024
    assert w.c.post(f"{M}/usage/{key}", content=big, headers={"Content-Type": "application/json"}).status_code == 413
    assert w.c.post(f"{M}/usage/{key}", content=b"{{{", headers={"Content-Type": "application/json"}).status_code == 400


def test_report_endpoint_rejects_wrong_key_huge_and_bad_json(w):
    pid = _project(w)
    key = _key(w, pid)
    comp = w.get(f"/projects/{pid}/components").json()["components"][0]["id"]
    # wrong key
    assert w.c.post(f"{M}/report/mio_0000000000000000/{comp}", json={"a": 1}).status_code == 404
    # right key but the component is not a report type (it is uptime)
    assert w.c.post(f"{M}/report/{key}/{comp}", json={"a": 1}).status_code == 404
    # too large and not JSON
    assert w.c.post(f"{M}/report/{key}/{comp}", content=b"x" * (17 * 1024)).status_code == 413
    assert w.c.post(f"{M}/report/{key}/{comp}", content=b"nope").status_code == 400


def test_one_projects_key_cannot_write_to_another_projects_component(w):
    a = _project(w, "alice")
    b = _project(w, "bob")
    comp_b = w.get(f"/projects/{b}/components", who="bob").json()["components"][0]["id"]
    key_a = _key(w, a)
    r = w.c.post(f"{M}/report/{key_a}/{comp_b}", json={"a": 1})
    assert r.status_code == 404
    hb = w.c.get(f"{M}/heartbeat/{key_a}/{comp_b}")
    assert hb.status_code == 404


def test_sdk_rejects_malformed_key(w):
    assert w.c.get(f"{M}/sdk.js", params={"key": "short"}).status_code == 422
    assert w.c.get(f"{M}/sdk.js", params={"key": "mio_zz<script>alert(1)</script>"}).status_code == 422


# 5. Tricky private-address spellings -------------------------------------------
@pytest.mark.parametrize("url", [
    "http://2130706433/",            # 127.0.0.1 as one number
    "http://0x7f000001/",            # 127.0.0.1 in hex
    "http://0177.0.0.1/",            # 127.0.0.1 in octal
    "http://127.1/",                 # short form
    "http://[::ffff:127.0.0.1]/",    # IPv4 inside IPv6
    "http://0.0.0.0/",
    "http://100.64.0.1/",            # carrier-grade NAT range
    "http://172.16.0.1/",
    "http://metadata.google.internal/",
    "file:///etc/passwd",
    "gopher://127.0.0.1/",
    "http://user:pass@127.0.0.1/",
])
def test_netguard_blocks_tricky_private_spellings(monkeypatch, url):
    monkeypatch.delenv("MAINT_ALLOW_PRIVATE_TARGETS", raising=False)
    f = netguard.fetch(url)
    assert f.error_kind in ("blocked", "invalid", "dns", "scheme", "error", "connect") and f.status in (None, 0), (url, f.error_kind, f.status, f.error)
    assert f.error_kind != "", url
    assert not f.body, url