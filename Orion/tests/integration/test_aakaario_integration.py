"""AakaarIO <-> Orion integration and the auth hardening that came with it:
SSO hand-off (premium only), refresh rotation, registration gating, the
ingest edge (dedupe, rejects), CRM mapping (lifecycle, health, erasure) and
the automation store's optimistic concurrency.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import jwt
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.deal import Deal
from apps.crm_api.models.lead import Lead, LeadStatus
from apps.crm_api.models.pipeline_stage import PipelineStage
from apps.crm_api.models.task import Task, TaskStatus
from apps.crm_api.services.aakaario_mapping import AakaarioMapper, MappingOutcome
from shared.auth_rbac.api_key_service import ApiKeyService
from shared.auth_rbac.permissions import sync_catalog
from shared.auth_rbac.repository import PermissionRepository, RoleRepository
from shared.auth_rbac.tokens import create_access_token
from shared.config.settings import get_settings
from shared.db.models.api_key import ApiKeyScope
from shared.db.models.ingested_event import IngestedEvent
from shared.db.models.user import User
from shared.db.models.workspace import Workspace

pytestmark = pytest.mark.integration


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


# ── SSO ─────────────────────────────────────────────────────────────────────
@pytest.fixture
def sso_keys(monkeypatch: pytest.MonkeyPatch) -> Ed25519PrivateKey:
    key = Ed25519PrivateKey.generate()
    public = (
        key.public_key()
        .public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo)
        .decode()
    )
    monkeypatch.setattr(get_settings(), "aakaario_sso_public_key", public)
    return key


def _handoff(
    key: Ed25519PrivateKey, *, uid: str, email: str, plan: str = "premium", **over: object
) -> str:
    now = datetime.now(UTC)
    claims = {
        "iss": "aakaario",
        "aud": "orion",
        "sub": uid,
        "email": email,
        "name": "Ada Builder",
        "plan": plan,
        "iat": now,
        "exp": now + timedelta(seconds=60),
        "jti": uuid.uuid4().hex,
    }
    claims.update(over)
    pem = key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    )
    return jwt.encode(claims, pem, algorithm="EdDSA")


async def test_sso_provisions_one_workspace_per_customer(crm_client: AsyncClient, sso_keys) -> None:
    uid = str(uuid.uuid4())
    first = await crm_client.post(
        "/api/v1/auth/sso/aakaario",
        json={"token": _handoff(sso_keys, uid=uid, email="ada@example.com")},
    )
    assert first.status_code == 200, first.text
    body = first.json()
    assert body["provisioned"] is True

    me = await crm_client.get("/api/v1/auth/me", headers=_auth(body["access_token"]))
    assert me.status_code == 200
    assert me.json()["email"] == "ada@example.com"
    assert "leads:write" in me.json()["permissions"]

    again = await crm_client.post(
        "/api/v1/auth/sso/aakaario",
        json={"token": _handoff(sso_keys, uid=uid, email="ada@example.com")},
    )
    assert again.json()["provisioned"] is False
    assert again.json()["workspace_id"] == body["workspace_id"]


async def test_sso_refuses_non_premium_replay_forgery(crm_client: AsyncClient, sso_keys) -> None:
    uid = str(uuid.uuid4())
    trial = await crm_client.post(
        "/api/v1/auth/sso/aakaario",
        json={"token": _handoff(sso_keys, uid=uid, email="t@example.com", plan="trial")},
    )
    assert trial.status_code == 402

    token = _handoff(sso_keys, uid=uid, email="t@example.com")
    assert (
        await crm_client.post("/api/v1/auth/sso/aakaario", json={"token": token})
    ).status_code == 200
    assert (
        await crm_client.post("/api/v1/auth/sso/aakaario", json={"token": token})
    ).status_code == 401

    forged = _handoff(Ed25519PrivateKey.generate(), uid=uid, email="t@example.com")
    assert (
        await crm_client.post("/api/v1/auth/sso/aakaario", json={"token": forged})
    ).status_code == 401

    wrong_aud = _handoff(sso_keys, uid=uid, email="t@example.com", aud="someone-else")
    assert (
        await crm_client.post("/api/v1/auth/sso/aakaario", json={"token": wrong_aud})
    ).status_code == 401


async def test_sso_account_has_no_usable_password(crm_client: AsyncClient, sso_keys) -> None:
    uid = str(uuid.uuid4())
    body = (
        await crm_client.post(
            "/api/v1/auth/sso/aakaario",
            json={"token": _handoff(sso_keys, uid=uid, email="np@example.com")},
        )
    ).json()
    r = await crm_client.post(
        "/api/v1/auth/login",
        json={"email": "np@example.com", "password": "!sso-only"},
        headers={"X-Workspace-Id": body["workspace_id"]},
    )
    assert r.status_code == 401


# ── auth hardening ──────────────────────────────────────────────────────────
async def test_registration_closed_outside_local(
    crm_client: AsyncClient, workspace: Workspace, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "allow_open_registration", False)
    r = await crm_client.post(
        "/api/v1/auth/register",
        json={"email": "x@example.com", "full_name": "X", "password": "longenough1"},
        headers={"X-Workspace-Id": str(workspace.id)},
    )
    assert r.status_code == 403


async def test_refresh_tokens_rotate_and_reuse_revokes_everything(
    crm_client: AsyncClient, workspace: Workspace, user: User, user_password: str
) -> None:
    login = await crm_client.post(
        "/api/v1/auth/login",
        json={"email": user.email, "password": user_password},
        headers={"X-Workspace-Id": str(workspace.id)},
    )
    assert login.status_code == 200
    first = login.json()
    rotated = await crm_client.post(
        "/api/v1/auth/refresh", json={"refresh_token": first["refresh_token"]}
    )
    assert rotated.status_code == 200
    assert rotated.json()["refresh_token"] != first["refresh_token"]

    # The old refresh token comes back: someone copied it. Revoke the account's tokens.
    reuse = await crm_client.post(
        "/api/v1/auth/refresh", json={"refresh_token": first["refresh_token"]}
    )
    assert reuse.status_code == 401
    me = await crm_client.get("/api/v1/auth/me", headers=_auth(rotated.json()["access_token"]))
    assert me.status_code == 401


async def test_logout_all_revokes_access_tokens(
    crm_client: AsyncClient, workspace: Workspace, user: User, user_password: str
) -> None:
    tokens = (
        await crm_client.post(
            "/api/v1/auth/login",
            json={"email": user.email, "password": user_password},
            headers={"X-Workspace-Id": str(workspace.id)},
        )
    ).json()
    assert (
        await crm_client.post("/api/v1/auth/logout-all", headers=_auth(tokens["access_token"]))
    ).status_code == 204
    assert (
        await crm_client.get("/api/v1/auth/me", headers=_auth(tokens["access_token"]))
    ).status_code == 401


async def test_metrics_labels_use_route_templates(crm_client: AsyncClient, crm_token: str) -> None:
    await crm_client.get(f"/api/v1/leads/{uuid.uuid4()}", headers=_auth(crm_token))
    text = (await crm_client.get("/metrics")).text
    assert 'path="/api/v1/leads/{lead_id}"' in text


# ── ingest edge ─────────────────────────────────────────────────────────────
def _envelope(event_type: str, uid: str, payload: dict | None = None, **over: object) -> dict:
    env = {
        "event_id": str(uuid.uuid4()),
        "event_type": event_type,
        "schema_version": 1,
        "occurred_at": datetime.now(UTC).isoformat(),
        "source": {"service": "aakaario-api"},
        "tenant_key": uid,
        "subject": {"kind": "user", "id": uid},
        "payload": payload or {},
    }
    env.update(over)
    return env


@pytest.fixture
async def ingest_key(session: AsyncSession, workspace: Workspace) -> str:
    created = await ApiKeyService(session, workspace.id).create(
        name="aakaario-relay", scope=ApiKeyScope.WRITE, rate_limit_per_minute=1000, actor_id=None
    )
    return created.plaintext_key


async def test_ingest_dedupes_and_rejects_individually(
    belt_client: AsyncClient, ingest_key: str, session: AsyncSession, workspace: Workspace
) -> None:
    uid = str(uuid.uuid4())
    good = _envelope("user.registered", uid, {"email": "lead@example.com", "fullname": "Lea Lead"})
    batch = {
        "events": [
            good,
            _envelope("user.registered", uid, {"password": "hunter2"}),
            _envelope("nonsense.event", uid),
            {"event_id": "not-a-uuid"},
        ]
    }
    headers = {"X-API-Key": ingest_key, "Idempotency-Key": "batch-1"}
    r = await belt_client.post("/api/v1/ingest/events", json=batch, headers=headers)
    assert r.status_code == 202, r.text
    body = r.json()
    assert body["accepted"] == 1 and body["duplicates"] == 0
    reasons = " ".join(x["reason"] for x in body["rejected"])
    assert (
        "denied field password" in reasons
        and "unknown event_type" in reasons
        and "invalid envelope" in reasons
    )

    replay = await belt_client.post(
        "/api/v1/ingest/events", json={"events": [good]}, headers=headers
    )
    assert replay.json() == {"accepted": 0, "duplicates": 1, "rejected": []}

    rows = await session.execute(
        select(IngestedEvent).where(IngestedEvent.workspace_id == workspace.id)
    )
    assert len(rows.scalars().all()) == 1


async def test_ingest_requires_write_key(belt_client: AsyncClient) -> None:
    r = await belt_client.post("/api/v1/ingest/events", json={"events": [{}]})
    assert r.status_code == 401
    r = await belt_client.post(
        "/api/v1/ingest/events", json={"events": [{}]}, headers={"X-API-Key": "orion_nope"}
    )
    assert r.status_code == 401


async def test_ingest_bounds_batch_size(belt_client: AsyncClient, ingest_key: str) -> None:
    uid = str(uuid.uuid4())
    events = [_envelope("user.active", uid) for _ in range(get_settings().ingest_max_events + 1)]
    r = await belt_client.post(
        "/api/v1/ingest/events", json={"events": events}, headers={"X-API-Key": ingest_key}
    )
    assert r.status_code == 413


# ── CRM mapping ─────────────────────────────────────────────────────────────
async def _map(session: AsyncSession, workspace: Workspace, *envelopes: dict) -> MappingOutcome:
    outcome = MappingOutcome()
    mapper = AakaarioMapper(session, workspace.id)
    for env in envelopes:
        row = IngestedEvent(
            workspace_id=workspace.id,
            event_id=uuid.UUID(env["event_id"]),
            event_type=env["event_type"],
            tenant_key=env["tenant_key"],
            occurred_at=datetime.fromisoformat(env["occurred_at"]),
            envelope=env,
        )
        session.add(row)
        await session.flush()
        await mapper.apply(row, outcome)
    await session.flush()
    return outcome


async def _deal_stage(session: AsyncSession, workspace: Workspace, uid: str) -> str:
    deal = (
        (
            await session.execute(
                select(Deal).where(
                    Deal.workspace_id == workspace.id, Deal.external_id == f"user:{uid}"
                )
            )
        )
        .scalars()
        .one()
    )
    return (await session.get(PipelineStage, deal.stage_id)).name  # type: ignore[union-attr]


async def test_customer_lifecycle_moves_through_the_agents(
    session: AsyncSession, workspace: Workspace
) -> None:
    uid = str(uuid.uuid4())
    await _map(
        session,
        workspace,
        _envelope("user.registered", uid, {"email": "c@example.com", "fullname": "Cy Cust"}),
    )
    assert await _deal_stage(session, workspace, uid) == "Signed up"

    await _map(
        session,
        workspace,
        _envelope("user.email_verified", uid),
        _envelope("discovery.brief_completed", uid),
        _envelope("project.generation_started", uid),
        _envelope("generation.completed", uid, {"ok": True, "kind": "full"}),
    )
    assert await _deal_stage(session, workspace, uid) == "Generated"
    lead = (
        (await session.execute(select(Lead).where(Lead.external_id == f"user:{uid}")))
        .scalars()
        .one()
    )
    assert lead.status == LeadStatus.CONVERTED and lead.converted_contact_id is not None

    await _map(
        session,
        workspace,
        _envelope("deploy.succeeded", uid, {"app": "shop-1", "url": "https://x"}),
    )
    assert await _deal_stage(session, workspace, uid) == "Live"
    # Stages only move forward: a late brief event cannot pull the deal back.
    await _map(session, workspace, _envelope("discovery.brief_completed", uid))
    assert await _deal_stage(session, workspace, uid) == "Live"


async def test_replaying_events_is_idempotent(session: AsyncSession, workspace: Workspace) -> None:
    uid = str(uuid.uuid4())
    reg = _envelope("user.registered", uid, {"email": "r@example.com", "fullname": "Re Play"})
    await _map(session, workspace, reg)
    await _map(session, workspace, {**reg, "event_id": str(uuid.uuid4())})
    leads = (
        (await session.execute(select(Lead).where(Lead.external_id == f"user:{uid}")))
        .scalars()
        .all()
    )
    deals = (
        (await session.execute(select(Deal).where(Deal.external_id == f"user:{uid}")))
        .scalars()
        .all()
    )
    assert len(leads) == 1 and len(deals) == 1


async def test_app_down_opens_task_and_recovery_closes_it(
    session: AsyncSession, workspace: Workspace
) -> None:
    uid = str(uuid.uuid4())
    await _map(
        session,
        workspace,
        _envelope("user.registered", uid, {"email": "d@example.com"}),
        _envelope("deploy.succeeded", uid, {"app": "shop-2"}),
    )
    await _map(
        session, workspace, _envelope("app.health_changed", uid, {"app": "shop-2", "to": "down"})
    )
    task = (
        (
            await session.execute(
                select(Task).where(
                    Task.external_id == "app-down:shop-2", Task.workspace_id == workspace.id
                )
            )
        )
        .scalars()
        .one()
    )
    assert task.status == TaskStatus.OPEN
    await _map(
        session, workspace, _envelope("app.health_changed", uid, {"app": "shop-2", "to": "up"})
    )
    await session.refresh(task)
    assert task.status == TaskStatus.COMPLETED
    assert await _deal_stage(session, workspace, uid) == "Maintained"


async def test_health_drop_signals_maintenance_agent(
    session: AsyncSession, workspace: Workspace
) -> None:
    uid = str(uuid.uuid4())
    await _map(session, workspace, _envelope("user.registered", uid, {"email": "h@example.com"}))
    outcome = await _map(
        session,
        workspace,
        _envelope("task.escalated", uid, {"reason": "x"}, subject={"kind": "ticket", "id": "1"}),
        _envelope("app.health_changed", uid, {"app": "a", "to": "down"}),
    )
    kinds = [kind for kind, _ in outcome.webhooks]
    assert "customer.health_dropped" in kinds
    assert (
        dict(outcome.webhooks)["customer.health_dropped"]["external_ref"] == f"aakaario:user:{uid}"
    )
    assert await _deal_stage(session, workspace, uid) == "At risk"


async def test_user_deleted_erases_crm_records(session: AsyncSession, workspace: Workspace) -> None:
    uid = str(uuid.uuid4())
    await _map(
        session,
        workspace,
        _envelope("user.registered", uid, {"email": "e@example.com"}),
        _envelope("deploy.failed", uid, {"app": "z", "error": "boom"}),
    )
    await _map(session, workspace, _envelope("user.deleted", uid))
    for model in (Lead, Deal):
        assert (
            not (await session.execute(select(model).where(model.external_id == f"user:{uid}")))
            .scalars()
            .all()
        )
    assert (
        not (
            await session.execute(
                select(Task).where(
                    Task.external_id == "deploy-failed:z", Task.workspace_id == workspace.id
                )
            )
        )
        .scalars()
        .all()
    )


# ── automation store ────────────────────────────────────────────────────────
@pytest.fixture
async def automations_token(session: AsyncSession, workspace: Workspace, user: User) -> str:
    codes = await sync_catalog(session)
    perms = PermissionRepository(session)
    roles = RoleRepository(session, workspace.id)
    role = await roles.create(name="automations", description="automations")
    for code in ("automations:read", "automations:write"):
        resource, _, action = code.partition(":")
        assert code in codes
        p = await perms.get_by_code(resource=resource, action=action)
        await roles.grant_permission(role_id=role.id, permission_id=p.id)  # type: ignore[union-attr]
    await roles.assign_to_user(user_id=user.id, role_id=role.id)
    return create_access_token(user_id=user.id, workspace_id=workspace.id)


async def test_automation_store_is_versioned_and_scoped(
    crm_client: AsyncClient, automations_token: str, unprivileged_token: str
) -> None:
    assert (
        await crm_client.get("/api/v1/automation-store", headers=_auth(unprivileged_token))
    ).status_code == 403
    empty = (
        await crm_client.get("/api/v1/automation-store", headers=_auth(automations_token))
    ).json()
    assert empty["document"] == {} and empty["version"] == 0
    v1 = await crm_client.put(
        "/api/v1/automation-store",
        headers=_auth(automations_token),
        json={"document": {"automations": [1]}, "version": 0},
    )
    assert v1.status_code == 200 and v1.json()["version"] == 1
    stale = await crm_client.put(
        "/api/v1/automation-store",
        headers=_auth(automations_token),
        json={"document": {"automations": [2]}, "version": 0},
    )
    assert stale.status_code == 409
    v2 = await crm_client.put(
        "/api/v1/automation-store",
        headers=_auth(automations_token),
        json={"document": {"automations": [3]}, "version": 1},
    )
    assert v2.json()["version"] == 2


async def test_automation_store_accepts_scoped_api_keys(
    crm_client: AsyncClient, session: AsyncSession, workspace: Workspace
) -> None:
    service = ApiKeyService(session, workspace.id)
    reader = (
        await service.create(name="mcp-read", scope=ApiKeyScope.READ, actor_id=None)
    ).plaintext_key
    writer = (
        await service.create(name="mcp-write", scope=ApiKeyScope.WRITE, actor_id=None)
    ).plaintext_key
    assert (
        await crm_client.get("/api/v1/automation-store", headers={"X-API-Key": reader})
    ).status_code == 200
    denied = await crm_client.put(
        "/api/v1/automation-store",
        headers={"X-API-Key": reader},
        json={"document": {}, "version": 0},
    )
    assert denied.status_code == 403
    ok = await crm_client.put(
        "/api/v1/automation-store",
        headers={"X-API-Key": writer},
        json={"document": {"automations": []}, "version": 0},
    )
    assert ok.status_code == 200
    assert (
        await crm_client.get("/api/v1/automation-store", headers={"X-API-Key": "orion_bad"})
    ).status_code == 401


# ── ORION plans ─────────────────────────────────────────────────────────────
BASIC_ENT = {
    "plan": "orion_basic",
    "crm": True,
    "automation": False,
    "max_users": 1,
    "nova_queries": 500,
}
PRO_ENT = {
    "plan": "orion_pro",
    "crm": True,
    "automation": True,
    "max_users": 60,
    "nova_queries": 2000,
}


async def _sso(crm_client: AsyncClient, key, **claims) -> dict:
    uid = claims.pop("uid", str(uuid.uuid4()))
    r = await crm_client.post(
        "/api/v1/auth/sso/aakaario",
        json={
            "token": _handoff(
                key, uid=uid, email=claims.pop("email", f"{uid[:8]}@example.com"), **claims
            )
        },
    )
    return {"status": r.status_code, **(r.json() if r.status_code == 200 else {}), "uid": uid}


async def test_plan_and_entitlements_come_from_sso(crm_client: AsyncClient, sso_keys) -> None:
    s = await _sso(crm_client, sso_keys, plan="orion_basic", ent=BASIC_ENT)
    assert s["status"] == 200
    me = (await crm_client.get("/api/v1/auth/me", headers=_auth(s["access_token"]))).json()
    assert me["plan"] == "orion_basic" and me["entitlements"]["nova_queries"] == 500


async def test_expired_plan_is_blocked(crm_client: AsyncClient, sso_keys) -> None:
    past = int((datetime.now(UTC) - timedelta(days=1)).timestamp())
    s = await _sso(
        crm_client,
        sso_keys,
        plan="orion_trial",
        ent={**BASIC_ENT, "plan": "orion_trial"},
        plan_exp=past,
    )
    assert s["status"] == 402


async def test_basic_cannot_run_workflows_but_pro_can(crm_client: AsyncClient, sso_keys) -> None:
    # One that can really run: an unfinished one is refused on any plan.
    flow = {
        "nodes": [
            {"id": "t", "type": "Lead Created", "category": "trigger"},
            {"id": "k", "type": "Create Task", "category": "action", "config": {"taskTitle": "Call"}},
        ],
        "edges": [{"id": "e", "source": "t", "target": "k"}],
    }
    doc = {"automations": [{"id": "a1", "status": "Active", **flow}], "runs": [], "audit": []}
    basic = await _sso(crm_client, sso_keys, plan="orion_basic", ent=BASIC_ENT)
    r = await crm_client.put(
        "/api/v1/automation-store",
        headers=_auth(basic["access_token"]),
        json={"document": doc, "version": 0},
    )
    assert r.status_code == 402
    draft = {"automations": [{"id": "a1", "status": "Draft"}], "runs": [], "audit": []}
    r = await crm_client.put(
        "/api/v1/automation-store",
        headers=_auth(basic["access_token"]),
        json={"document": draft, "version": 0},
    )
    assert r.status_code == 200
    pro = await _sso(crm_client, sso_keys, plan="orion_pro", ent=PRO_ENT)
    r = await crm_client.put(
        "/api/v1/automation-store",
        headers=_auth(pro["access_token"]),
        json={"document": doc, "version": 0},
    )
    assert r.status_code == 200


async def test_seat_limit_is_enforced(
    crm_client: AsyncClient, sso_keys, session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    owner = await _sso(crm_client, sso_keys, plan="orion_basic", ent=BASIC_ENT)  # max_users = 1
    monkeypatch.setattr(get_settings(), "allow_open_registration", True)
    r = await crm_client.post(
        "/api/v1/auth/register",
        headers={"X-Workspace-Id": owner["workspace_id"]},
        json={"email": "second@example.com", "full_name": "Second", "password": "longenough1"},
    )
    assert r.status_code == 402


async def test_customers_own_crm_gets_their_app_alerts(
    crm_client: AsyncClient, sso_keys, session: AsyncSession, workspace: Workspace
) -> None:
    uid = str(uuid.uuid4())
    own = await _sso(crm_client, sso_keys, uid=uid, plan="orion_pro", ent=PRO_ENT)
    own_ws = uuid.UUID(own["workspace_id"])
    await _map(
        session,
        workspace,
        _envelope("user.registered", uid, {"email": "own@example.com"}),
        _envelope("deploy.succeeded", uid, {"app": "shop-9", "url": "https://shop-9.apps.test"}),
        _envelope("app.health_changed", uid, {"app": "shop-9", "to": "down"}),
    )
    tasks = (await session.execute(select(Task).where(Task.workspace_id == own_ws))).scalars().all()
    titles = {t.title: t.status for t in tasks}
    assert titles["App down: shop-9"] == TaskStatus.OPEN
    assert titles["App is live: shop-9"] == TaskStatus.COMPLETED
    await _map(
        session, workspace, _envelope("app.health_changed", uid, {"app": "shop-9", "to": "up"})
    )
    down = (
        (
            await session.execute(
                select(Task).where(
                    Task.workspace_id == own_ws, Task.external_id == "app-down:shop-9"
                )
            )
        )
        .scalars()
        .one()
    )
    await session.refresh(down)
    assert down.status == TaskStatus.COMPLETED


async def test_subscription_sets_customer_revenue(
    session: AsyncSession, workspace: Workspace
) -> None:
    uid = str(uuid.uuid4())
    await _map(
        session,
        workspace,
        _envelope("user.registered", uid, {"email": "rev@example.com"}),
        _envelope("subscription.changed", uid, {"plan": "orion_pro", "mrr_inr": 20000}),
    )
    deal = (
        (await session.execute(select(Deal).where(Deal.external_id == f"user:{uid}")))
        .scalars()
        .one()
    )
    assert float(deal.amount) == 20000


def test_only_aakaarios_workspace_is_mapped(monkeypatch) -> None:
    """A customer's own WRITE key must not drive the AakaarIO mapping (and so
    the mirror into other customers' CRMs): only the configured workspace is."""
    from workers.crm_mapping_worker.tasks import is_aakaario_workspace

    internal, customer = uuid.uuid4(), uuid.uuid4()
    monkeypatch.setattr(get_settings(), "aakaario_workspace_id", None)
    assert not is_aakaario_workspace(internal)
    monkeypatch.setattr(get_settings(), "aakaario_workspace_id", str(internal))
    assert is_aakaario_workspace(internal)
    assert not is_aakaario_workspace(customer)


async def test_the_store_tells_the_engine_whether_this_workspace_may_run_workflows(crm_client: AsyncClient, sso_keys) -> None:
    """QA round 2, BUG-027: the web engine ran workflows (and their MCP calls)
    without re-checking the plan, so a downgraded workspace kept running them.
    The engine now refuses a live run unless the store says can_run."""
    basic = await _sso(crm_client, sso_keys, plan="orion_basic", ent=BASIC_ENT)
    pro = await _sso(crm_client, sso_keys, plan="orion_pro", ent=PRO_ENT)
    b = (await crm_client.get("/api/v1/automation-store", headers=_auth(basic["access_token"]))).json()
    p = (await crm_client.get("/api/v1/automation-store", headers=_auth(pro["access_token"]))).json()
    assert b["can_run"] is False and p["can_run"] is True


async def test_existing_owners_receive_permissions_added_later(crm_client: AsyncClient, sso_keys, session) -> None:
    """New catalog permissions (semantic:write, workspace:admin, …) reach an
    existing workspace's owner on their next sign-in."""
    from sqlalchemy import delete, select

    from shared.db.models.rbac import Permission, RolePermission

    uid = str(uuid.uuid4())
    first = await _sso(crm_client, sso_keys, uid=uid, plan="orion_pro", ent=PRO_ENT)
    perm = (await session.execute(select(Permission).where(Permission.resource == "workspace", Permission.action == "admin"))).scalar_one()
    await session.execute(delete(RolePermission).where(RolePermission.permission_id == perm.id))  # as if added after seeding
    await session.flush()
    me = (await crm_client.get("/api/v1/auth/me", headers=_auth(first["access_token"]))).json()
    assert "workspace:admin" not in me["permissions"]
    again = await _sso(crm_client, sso_keys, uid=uid, plan="orion_pro", ent=PRO_ENT)
    me = (await crm_client.get("/api/v1/auth/me", headers=_auth(again["access_token"]))).json()
    assert "workspace:admin" in me["permissions"] and "semantic:write" in me["permissions"]
