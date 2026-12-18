"""Starting passwords: flagged on /me, changed once, other sessions end."""

from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from shared.auth_rbac.service import AuthService
from shared.auth_rbac.tokens import create_access_token
from shared.db.models.workspace import Workspace

pytestmark = pytest.mark.integration


async def test_starting_password_must_be_changed(
    crm_client: AsyncClient, session: AsyncSession, workspace: Workspace
) -> None:
    user = await AuthService(session, workspace.id).register_user(
        email="new@acme.example.com", full_name="New", password="starting-pass-1"
    )
    user.must_change_password = True
    await session.flush()
    old = {
        "Authorization": f"Bearer {create_access_token(user_id=user.id, workspace_id=workspace.id)}"
    }

    me = await crm_client.get("/api/v1/auth/me", headers=old)
    assert me.json()["must_change_password"] is True

    url = "/api/v1/auth/change-password"
    wrong = {"current_password": "nope-nope-1", "new_password": "a-better-password"}
    assert (await crm_client.post(url, json=wrong, headers=old)).status_code == 403
    same = {"current_password": "starting-pass-1", "new_password": "starting-pass-1"}
    assert (await crm_client.post(url, json=same, headers=old)).status_code == 422
    short = {"current_password": "starting-pass-1", "new_password": "short"}
    assert (await crm_client.post(url, json=short, headers=old)).status_code == 422

    ok = {"current_password": "starting-pass-1", "new_password": "a-better-password"}
    r = await crm_client.post(url, json=ok, headers=old)
    assert r.status_code == 200
    new = {"Authorization": f"Bearer {r.json()['access_token']}"}

    assert (await crm_client.get("/api/v1/auth/me", headers=old)).status_code == 401
    me = await crm_client.get("/api/v1/auth/me", headers=new)
    assert me.json()["must_change_password"] is False
    login = await crm_client.post(
        "/api/v1/auth/login",
        json={"email": "new@acme.example.com", "password": "a-better-password"},
        headers={"X-Workspace-Id": str(workspace.id)},
    )
    assert login.status_code == 200


# ── issue #120: strength rules, lockout, email, sessions ──────────────────
from sqlalchemy import select  # noqa: E402

from shared.auth_rbac import aakaario_sso  # noqa: E402
from shared.db.models.audit import AuditLog  # noqa: E402
from shared.notifications import account_mail  # noqa: E402

URL = "/api/v1/auth/change-password"
CURRENT = "Current-pass-77"


@pytest.fixture
def mails(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, str, str]]:
    sent: list[tuple[str, str, str]] = []
    monkeypatch.setattr(account_mail, "email_ready", lambda: True)
    monkeypatch.setattr(account_mail, "send", lambda to, m: sent.append((to, m.subject, m.text)))
    return sent


async def _signed_in(session: AsyncSession, ws: Workspace, email: str) -> tuple[object, dict]:
    user = await AuthService(session, ws.id).register_user(
        email=email, full_name="Meera Iyer", password=CURRENT
    )
    await session.flush()
    token = create_access_token(user_id=user.id, workspace_id=ws.id)
    return user, {"Authorization": f"Bearer {token}"}


@pytest.mark.parametrize(
    ("new", "says"),
    [
        ("Password@123", "most common"),
        ("qwerty2024!!", "too easy"),
        ("aaaaaaaaaaaa", "too easy"),
        ("Meera#2026xy", "name or email"),
        ("lowercaseonly12", "three of"),
        ("Ab1!éé" * 10, "at most 72"),  # 60 letters, 80 bytes: a clear 422, not a 500
    ],
)
async def test_weak_new_passwords_are_refused(
    crm_client: AsyncClient, session: AsyncSession, workspace: Workspace, new: str, says: str
) -> None:
    _, h = await _signed_in(session, workspace, "meera@acme.example.com")
    r = await crm_client.post(
        URL, json={"current_password": CURRENT, "new_password": new}, headers=h
    )
    assert r.status_code == 422
    assert says in r.json()["detail"]


async def test_change_emails_the_owner_ends_refresh_tokens_and_is_audited(
    crm_client: AsyncClient,
    session: AsyncSession,
    workspace: Workspace,
    mails: list[tuple[str, str, str]],
) -> None:
    user, _ = await _signed_in(session, workspace, "meera@acme.example.com")
    login = await crm_client.post(
        "/api/v1/auth/login",
        json={"email": "meera@acme.example.com", "password": CURRENT},
        headers={"X-Workspace-Id": str(workspace.id)},
    )
    old = login.json()
    h = {"Authorization": f"Bearer {old['access_token']}"}

    r = await crm_client.post(
        URL, json={"current_password": CURRENT, "new_password": "Blue-Mango-71x"}, headers=h
    )
    assert r.status_code == 200

    stale = await crm_client.post(
        "/api/v1/auth/refresh", json={"refresh_token": old["refresh_token"]}
    )
    assert stale.status_code == 401
    assert [m[:2] for m in mails] == [("meera@acme.example.com", "Your ORION password was changed")]
    audit = await session.scalar(
        select(AuditLog).where(
            AuditLog.action == "user.password_changed", AuditLog.entity_id == user.id
        )
    )
    assert audit is not None


async def test_five_wrong_current_passwords_lock_the_form(
    crm_client: AsyncClient, session: AsyncSession, workspace: Workspace
) -> None:
    _, h = await _signed_in(session, workspace, "lock@acme.example.com")
    wrong = {"current_password": "not-it-at-all", "new_password": "Blue-Mango-71x"}
    for _ in range(5):
        assert (await crm_client.post(URL, json=wrong, headers=h)).status_code == 403
    right = {"current_password": CURRENT, "new_password": "Blue-Mango-71x"}
    assert (await crm_client.post(URL, json=right, headers=h)).status_code == 429


async def test_an_account_without_a_password_is_told_to_set_one(
    crm_client: AsyncClient, session: AsyncSession, workspace: Workspace
) -> None:
    user, h = await _signed_in(session, workspace, "sso-only@acme.example.com")
    user.hashed_password = aakaario_sso.SSO_ONLY_PASSWORD  # type: ignore[attr-defined]
    await session.flush()
    r = await crm_client.post(
        URL, json={"current_password": "anything", "new_password": "Blue-Mango-71x"}, headers=h
    )
    assert r.status_code == 409
