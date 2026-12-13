"""Storage & Optimize, Semantic Layer, APIs & Integrations, Monitoring and
Settings — through the real API, Postgres, Delta and DuckDB. External
services (HubSpot, webhook receivers) are the only fakes."""

from __future__ import annotations

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from shared.auth_rbac.permissions import sync_catalog
from shared.auth_rbac.repository import PermissionRepository, RoleRepository
from shared.auth_rbac.service import AuthService
from shared.auth_rbac.tokens import create_access_token
from shared.config.settings import get_settings
from shared.db.models.user import User
from shared.db.models.workspace import Workspace

pytestmark = pytest.mark.integration


@pytest.fixture(autouse=True)
def _roots(tmp_path, monkeypatch):
    monkeypatch.setenv("ORION_LAKEHOUSE_BASE_URI", (tmp_path / "lake").as_posix())
    monkeypatch.setenv("ORION_STREAMING_BASE_URI", (tmp_path / "streams").as_posix())
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


async def _role(session: AsyncSession, ws: Workspace, user: User, name: str, only: set[str] | None = None) -> str:
    codes = await sync_catalog(session)
    perms, roles = PermissionRepository(session), RoleRepository(session, ws.id)
    role = await roles.create(name=name, description="")
    for code in codes:
        if only is None or code in only:
            resource, _, action = code.partition(":")
            p = await perms.get_by_code(resource=resource, action=action)
            await roles.grant_permission(role_id=role.id, permission_id=p.id)
    await roles.assign_to_user(user_id=user.id, role_id=role.id)
    return create_access_token(user_id=user.id, workspace_id=ws.id)


@pytest.fixture
async def admin(session, workspace, user) -> str:
    user.level = 5  # Owner
    return await _role(session, workspace, user, "admin")


@pytest.fixture
async def viewer(session, workspace, user_password) -> str:
    u = await AuthService(session, workspace.id).register_user(email="vic@acme.example.com", full_name="Vic", password=user_password)
    return await _role(session, workspace, u, "viewer", {"pipelines:read", "semantic:read", "integrations:read", "workspace:read", "runs:read", "warehouse:read"})


@pytest.fixture
async def outsider(session, other_workspace, user_password) -> str:
    u = await AuthService(session, other_workspace.id).register_user(email="eve@globex.example.com", full_name="Eve", password=user_password)
    u.level = 5
    return await _role(session, other_workspace, u, "admin")


def H(t: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {t}"}


COLS = [{"name": "order_id", "data_type": "integer", "nullable": False}, {"name": "country", "data_type": "string"},
        {"name": "amount", "data_type": "float"}, {"name": "at", "data_type": "datetime"}]
ROWS = [{"order_id": i, "country": "IN" if i % 2 else "US", "amount": float(i), "at": f"2026-0{1 + i % 6}-10T00:00:00Z"} for i in range(1, 13)]


async def _gold(c: AsyncClient, tok: str) -> dict:
    """schema → bronze (3 batches) → gold → published: a real table to manage."""
    s = (await c.post("/api/v1/schemas", headers=H(tok), json={"dataset_key": "shop.orders", "columns": COLS})).json()
    b = (await c.post("/api/v1/lakehouse/tables", headers=H(tok), json={"namespace": "shop", "name": "orders", "schema_id": s["id"]})).json()
    for i in range(3):
        r = await c.post(f"/api/v1/lakehouse/tables/{b['id']}/ingest", headers=H(tok), json={"idempotency_key": f"batch-000{i}", "records": ROWS[i * 4:(i + 1) * 4]})
        assert r.status_code == 200, r.text
    sv = (await c.post(f"/api/v1/lakehouse/tables/{b['id']}/promote", headers=H(tok), json={"idempotency_key": "silver-0001"})).json()["table"]
    g = (await c.post(f"/api/v1/lakehouse/tables/{sv['id']}/promote", headers=H(tok), json={"idempotency_key": "gold-00001", "target_name": "orders_gold"})).json()["table"]
    assert (await c.post(f"/api/v1/lakehouse/tables/{g['id']}/publish", headers=H(tok))).status_code == 200
    return {"bronze": b, "silver": sv, "gold": g}


# ── Storage & Optimize ────────────────────────────────────────────────────
async def test_storage_overview_inventory_and_guarded_maintenance(belt_client: AsyncClient, admin: str, viewer: str, outsider: str) -> None:
    t = await _gold(belt_client, admin)
    ov = (await belt_client.get("/api/v1/storage/overview", headers=H(admin))).json()
    assert ov["lakehouse"]["tables"] == 3 and ov["lakehouse"]["bytes"] > 0 and ov["lakehouse"]["rows"] == 36
    assert ov["layers"]["bronze"]["rows"] == 12 and ov["warehouse"]["bytes"] > 0 and ov["quota"] is None
    assert ov["growth"] and sum(g["rows_written"] for g in ov["growth"]) > 0

    inv = (await belt_client.get("/api/v1/storage/tables?sort=files", headers=H(admin))).json()
    bronze = next(i for i in inv["items"] if i["id"] == t["bronze"]["id"])
    assert inv["items"][0]["id"] == t["bronze"]["id"] and bronze["files"] == 3 and bronze["needs_compaction"]

    assert (await belt_client.post(f"/api/v1/storage/tables/{t['bronze']['id']}/compact", headers=H(viewer))).status_code == 403
    assert (await belt_client.get(f"/api/v1/storage/tables/{t['bronze']['id']}", headers=H(outsider))).status_code == 404
    r = await belt_client.post(f"/api/v1/storage/tables/{t['bronze']['id']}/compact", headers=H(admin))
    assert r.status_code == 200 and r.json()["files_before"] == 3 and r.json()["files_after"] == 1 and r.json()["rows"] == 12, r.text

    detail = (await belt_client.get(f"/api/v1/storage/tables/{t['bronze']['id']}", headers=H(admin))).json()
    assert detail["jobs"][0]["type"] == "storage.compact" and detail["jobs"][0]["state"] == "SUCCESS"
    assert any(n["id"].startswith("lakehouse_table:") for n in detail["lineage"]["nodes"])

    # vacuum: dry run first; a real run needs the table name typed back
    vac = await belt_client.post(f"/api/v1/storage/tables/{t['bronze']['id']}/vacuum", headers=H(admin), json={"dry_run": True})
    assert vac.status_code == 200 and vac.json()["dry_run"] is True
    assert (await belt_client.post(f"/api/v1/storage/tables/{t['bronze']['id']}/vacuum", headers=H(admin), json={"dry_run": True, "retention_hours": 1})).status_code == 422
    assert (await belt_client.post(f"/api/v1/storage/tables/{t['bronze']['id']}/vacuum", headers=H(admin), json={"dry_run": False})).status_code == 409

    # retention: estimate, then delete with confirmation; the measured result matches the estimate
    est = (await belt_client.post(f"/api/v1/storage/tables/{t['bronze']['id']}/retention", headers=H(admin),
                                  json={"dry_run": True, "column": "at", "cutoff": "2026-04-01"})).json()
    assert est["rows_total"] == 12 and est["rows_matching"] > 0
    done = (await belt_client.post(f"/api/v1/storage/tables/{t['bronze']['id']}/retention", headers=H(admin),
                                   json={"dry_run": False, "column": "at", "cutoff": "2026-04-01", "confirm": "shop.orders"})).json()
    assert done["rows_deleted"] == est["rows_matching"] and done["rows_remaining"] == 12 - est["rows_matching"]
    bad = await belt_client.post(f"/api/v1/storage/tables/{t['bronze']['id']}/retention", headers=H(admin),
                                 json={"dry_run": True, "column": "amount", "cutoff": "2026-04-01"})
    assert bad.status_code == 422  # not a date column
    jobs = (await belt_client.get("/api/v1/storage/jobs", headers=H(admin))).json()
    assert {j["type"] for j in jobs["items"]} >= {"storage.compact", "storage.retention"}


# ── Semantic Layer ────────────────────────────────────────────────────────
METRIC = {"name": "Revenue", "description": "Sum of order amounts", "owner": "finance", "database": "lakehouse", "schema": "shop",
          "table": "orders_gold", "measure_column": "amount", "aggregation": "SUM", "dimensions": ["country"], "filters": []}


async def test_semantic_definitions_are_validated_versioned_and_shared(belt_client: AsyncClient, crm_client: AsyncClient, admin: str, viewer: str) -> None:
    await _gold(belt_client, admin)
    bad = (await belt_client.post("/api/v1/semantic/validate", headers=H(admin), json={**METRIC, "table": "nope", "measure_column": "x"})).json()
    assert bad["valid"] is False and any("doesn't exist" in e for e in bad["errors"])
    wrong_type = (await belt_client.post("/api/v1/semantic/validate", headers=H(admin), json={**METRIC, "measure_column": "country"})).json()
    assert wrong_type["valid"] is False and any("numeric" in e for e in wrong_type["errors"])
    good = (await belt_client.post("/api/v1/semantic/validate", headers=H(admin), json=METRIC)).json()
    assert good["valid"] and good["preview"]["rows"] == [[78.0]], good  # 1+…+12

    assert (await belt_client.post("/api/v1/semantic/metrics", headers=H(viewer), json=METRIC)).status_code == 403
    assert (await belt_client.post("/api/v1/semantic/metrics", headers=H(admin), json={**METRIC, "table": "nope"})).status_code == 422
    v1 = await belt_client.post("/api/v1/semantic/metrics", headers=H(admin), json=METRIC)
    assert v1.status_code == 201 and v1.json()["metric"]["version"] == 1

    in_only = {**METRIC, "filters": [{"column": "country", "op": "=", "value": "IN"}], "change_note": "India only"}
    v2 = (await belt_client.put("/api/v1/semantic/metrics/Revenue", headers=H(admin), json=in_only)).json()
    assert v2["result"] == "published" and v2["metric"]["version"] == 2 and v2["metric"]["filters"] == ["country = 'IN'"]
    same = (await belt_client.put("/api/v1/semantic/metrics/Revenue", headers=H(admin), json=in_only)).json()
    assert same["result"] == "unchanged"

    # CRM Analytics reads the same definition
    crm = await crm_client.post("/api/v1/analytics/metrics/Revenue/query", headers=H(admin), json={})
    assert crm.status_code == 200 and crm.json()["rows"] == [[36.0]], crm.text  # odd ids: 1+3+…+11

    restored = (await belt_client.post("/api/v1/semantic/metrics/Revenue/versions/1/restore", headers=H(admin))).json()
    assert restored["metric"]["version"] == 3 and restored["metric"]["filters"] == []
    detail = (await belt_client.get("/api/v1/semantic/metrics/Revenue", headers=H(viewer))).json()
    assert [v["version"] for v in detail["versions"]] == [3, 2, 1] and detail["versions"][0]["change_note"] == "Restored version 1"

    q = (await belt_client.post("/api/v1/semantic/metrics/Revenue/query", headers=H(viewer),
                                json={"dimensions": ["country"], "filters": [{"column": "country", "op": "in", "value": ["US"]}]})).json()
    assert q["rows"] == [["US", 42.0]]
    assert (await belt_client.delete("/api/v1/semantic/metrics/Revenue", headers=H(admin))).status_code == 409
    assert (await belt_client.delete("/api/v1/semantic/metrics/Revenue?confirm=Revenue", headers=H(admin))).status_code == 200
    assert (await belt_client.get("/api/v1/semantic/metrics/Revenue", headers=H(admin))).status_code == 404


# ── APIs & Integrations ───────────────────────────────────────────────────
async def test_catalogue_is_real_state(belt_client: AsyncClient, admin: str) -> None:
    cat = (await belt_client.get("/api/v1/integrations", headers=H(admin))).json()
    hub = cat["providers"][0]
    assert hub["id"] == "hubspot" and hub["configured"] is False and hub["connection"] is None
    assert {c["type"] for c in cat["connectors"]} >= {"CSV", "POSTGRES", "HTTP"} and all(c["sources"] == 0 for c in cat["connectors"])
    assert (await belt_client.get("/api/v1/integrations/hubspot/authorize?redirect_uri=https://app/cb", headers=H(admin))).status_code == 503


async def test_hubspot_oauth_state_is_signed_bound_and_single_use_and_tokens_never_leave_the_server(
    belt_client: AsyncClient, admin: str, outsider: str, monkeypatch
) -> None:
    from apps.databelt_api.routers import integrations as integ
    from shared.integrations.oauth import OAuthError, OAuthToken

    monkeypatch.setenv("ORION_HUBSPOT_CLIENT_ID", "client-123")
    monkeypatch.setenv("ORION_HUBSPOT_CLIENT_SECRET", "secret-xyz")
    get_settings.cache_clear()
    monkeypatch.setattr(integ.HubSpotOAuthClient, "exchange_code", lambda self, **k: OAuthToken("AT-secret", "RT-secret", 1800, "bearer"))
    monkeypatch.setattr(integ, "_account_info", lambda token: {"portalId": 4242})
    cb = "https://app.example.com/oauth/cb"
    url = (await belt_client.get(f"/api/v1/integrations/hubspot/authorize?redirect_uri={cb}", headers=H(admin))).json()["authorization_url"]
    from urllib.parse import parse_qs, urlsplit

    state = parse_qs(urlsplit(url).query)["state"][0]
    assert state.count(".") == 1 and len(state) > 60  # signed, not a bare workspace id

    tampered = state[:-2] + ("00" if not state.endswith("00") else "11")
    assert (await belt_client.post("/api/v1/integrations/hubspot/callback", headers=H(admin), json={"code": "c", "redirect_uri": cb, "state": tampered})).status_code == 400
    assert (await belt_client.post("/api/v1/integrations/hubspot/callback", headers=H(outsider), json={"code": "c", "redirect_uri": cb, "state": state})).status_code == 400
    assert (await belt_client.post("/api/v1/integrations/hubspot/callback", headers=H(admin), json={"code": "c", "redirect_uri": cb})).status_code == 400

    ok = await belt_client.post("/api/v1/integrations/hubspot/callback", headers=H(admin), json={"code": "c", "redirect_uri": cb, "state": state})
    assert ok.status_code == 200 and ok.json()["connection"]["status"] == "connected" and ok.json()["connection"]["external_account"] == "4242"
    assert "secret" not in ok.text and "AT-" not in ok.text
    again = await belt_client.post("/api/v1/integrations/hubspot/callback", headers=H(admin), json={"code": "c", "redirect_uri": cb, "state": state})
    assert again.status_code == 400  # single use

    def refuse(token: str) -> dict:
        raise OAuthError("HubSpot answered 401")

    monkeypatch.setattr(integ, "_account_info", refuse)
    chk = (await belt_client.post("/api/v1/integrations/hubspot/check", headers=H(admin))).json()["connection"]
    assert chk["status"] == "error" and chk["last_check_ok"] is False and "401" in chk["last_error"]
    issues = (await belt_client.get("/api/v1/monitoring/issues", headers=H(admin))).json()["issues"]
    assert any(i["source"] == "integrations" for i in issues)
    assert (await belt_client.delete("/api/v1/integrations/hubspot", headers=H(admin))).json()["result"] == "disconnected"


async def test_webhook_test_delivery_is_verified_and_scoped(belt_client: AsyncClient, admin: str, outsider: str, monkeypatch) -> None:
    from shared.webhooks import sender

    sent = []
    monkeypatch.setattr(sender.HttpSender, "post", lambda self, url, content, headers: sent.append(headers) or 500)
    monkeypatch.setattr("shared.webhooks.url_guard.check_url", lambda url, resolve=True: url)
    w = (await belt_client.post("/api/v1/webhooks", headers=H(admin), json={"url": "https://hooks.example.com/x"})).json()
    r = (await belt_client.post(f"/api/v1/webhooks/{w['id']}/test", headers=H(admin))).json()
    assert r["ok"] is False and "500" in r["error"] and sent[0]["X-Orion-Signature"]
    monkeypatch.setattr(sender.HttpSender, "post", lambda self, url, content, headers: 204)
    assert (await belt_client.post(f"/api/v1/webhooks/{w['id']}/test", headers=H(admin))).json()["ok"] is True
    listed = (await belt_client.get("/api/v1/webhooks", headers=H(admin))).json()
    assert listed[0]["last_test"]["ok"] is True and "secret" not in str(listed)
    assert (await belt_client.post(f"/api/v1/webhooks/{w['id']}/test", headers=H(outsider))).status_code == 404
    assert (await belt_client.patch(f"/api/v1/webhooks/{w['id']}", headers=H(outsider), json={"is_active": False})).status_code == 404
    assert (await belt_client.patch(f"/api/v1/webhooks/{w['id']}", headers=H(admin), json={"is_active": False})).json()["is_active"] is False
    assert (await belt_client.delete(f"/api/v1/webhooks/{w['id']}", headers=H(admin))).status_code == 204


# ── Monitoring ────────────────────────────────────────────────────────────
async def test_monitoring_reports_measured_state(belt_client: AsyncClient, admin: str) -> None:
    await _gold(belt_client, admin)
    h = (await belt_client.get("/api/v1/monitoring/health", headers=H(admin))).json()
    names = {c["name"]: c for c in h["checks"]}
    assert names["PostgreSQL"]["status"] == "ok" and names["Lakehouse storage"]["status"] == "ok"
    assert names["Warehouse (DuckDB)"]["status"] == "ok" and all(c["checked_at"] and c["latency_ms"] is not None for c in h["checks"])
    assert names["Job queue"]["status"] in ("ok", "down", "unconfigured")
    assert h["overall"] == ("ok" if all(c["status"] == "ok" for c in h["checks"]) else h["overall"])
    m = (await belt_client.get("/api/v1/monitoring/metrics?hours=24", headers=H(admin))).json()
    ingest = next(r for r in m["runs"]["by_type"] if r["type"] == "lakehouse.ingest")
    assert ingest["success"] == 3 and ingest["failed"] == 0 and m["lakehouse"]["rows_written"] >= 12
    assert m["api_requests"]["routes"] and m["api_requests"]["scope"]


# ── Settings ──────────────────────────────────────────────────────────────
async def test_settings_rename_roles_audit_and_sign_out(belt_client: AsyncClient, session: AsyncSession, workspace: Workspace, admin: str, viewer: str, outsider: str) -> None:
    ws = (await belt_client.get("/api/v1/workspace", headers=H(viewer))).json()
    assert ws["id"] == str(workspace.id) and ws["members"] == 2
    assert (await belt_client.patch("/api/v1/workspace", headers=H(viewer), json={"name": "Hacked"})).status_code == 403
    assert (await belt_client.patch("/api/v1/workspace", headers=H(admin), json={"name": "Acme Data"})).json()["name"] == "Acme Data"

    assert (await belt_client.get("/api/v1/workspace/audit?limit=10", headers=H(viewer))).status_code == 403
    roles = (await belt_client.get("/api/v1/workspace/roles", headers=H(admin))).json()
    admin_role = next(r for r in roles if r["name"] == "admin")
    viewer_role = next(r for r in roles if r["name"] == "viewer")
    members = (await belt_client.get("/api/v1/workspace/members", headers=H(admin))).json()
    me = next(m for m in members if m["is_you"])
    vic = next(m for m in members if m["email"] == "vic@acme.example.com")
    # an administrator can't drop their own admin role here
    r = await belt_client.put(f"/api/v1/workspace/members/{me['id']}/roles", headers=H(admin), json={"role_ids": [viewer_role["id"]]})
    assert r.status_code == 409
    # another workspace's role id is not usable here
    other_roles = (await belt_client.get("/api/v1/workspace/roles", headers=H(outsider))).json()
    r = await belt_client.put(f"/api/v1/workspace/members/{vic['id']}/roles", headers=H(admin), json={"role_ids": [other_roles[0]["id"]]})
    assert r.status_code == 404
    assert (await belt_client.put(f"/api/v1/workspace/members/{vic['id']}/roles", headers=H(outsider), json={"role_ids": []})).status_code == 404
    # admin access follows the person's level (test_access_levels.py), so it can't be handed out here
    r = await belt_client.put(f"/api/v1/workspace/members/{vic['id']}/roles", headers=H(admin), json={"role_ids": [admin_role["id"], viewer_role["id"]]})
    assert r.status_code == 409
    assert (await belt_client.put(f"/api/v1/workspace/members/{vic['id']}/roles", headers=H(admin), json={"role_ids": []})).json()["roles"] == []
    r = await belt_client.put(f"/api/v1/workspace/members/{vic['id']}/roles", headers=H(admin), json={"role_ids": [viewer_role["id"]]})
    assert r.status_code == 200 and {x["name"] for x in r.json()["roles"]} == {"viewer"}

    audit = (await belt_client.get("/api/v1/workspace/audit?limit=20&action=member", headers=H(admin))).json()
    assert audit["total"] >= 2 and all(i["action"].startswith("member") for i in audit["items"])

    out = await belt_client.post("/api/v1/workspace/me/sign-out-everywhere", headers=H(viewer))
    assert out.status_code == 200
    assert (await belt_client.get("/api/v1/workspace", headers=H(viewer))).status_code == 401  # the old token is dead
