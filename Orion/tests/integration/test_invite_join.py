"""Invitations are emailed; people join with their own password and an emailed code."""

from __future__ import annotations

import re
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from shared.auth_rbac import login_codes
from shared.config.settings import get_settings
from shared.db.models.invite import WorkspaceInvite
from shared.db.models.login_code import LoginCode
from shared.db.models.user import User
from shared.notifications import account_mail
from tests.integration.test_access_levels import API, Company, co  # noqa: F401

pytestmark = pytest.mark.integration

JOIN = f"{API}/invites/join"
PASSWORD = "a-strong-password-1"


@pytest.fixture
def outbox(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, str, str, str]]:
    """Every email ORION sends: (to, subject, text, html)."""
    sent: list[tuple[str, str, str, str]] = []
    settings = get_settings()
    monkeypatch.setattr(settings, "login_code_resend_seconds", 0)
    monkeypatch.setattr(settings, "aakaario_app_url", "https://aakaario.com")

    def record(to: str, mail) -> None:  # type: ignore[no-untyped-def]
        sent.append((to, mail.subject, mail.text, mail.html))

    for module in (login_codes, account_mail):
        monkeypatch.setattr(module, "email_ready", lambda: True)
        monkeypatch.setattr(module, "send", record)
    return sent


def _code(mail: tuple[str, str, str, str]) -> str:
    match = re.search(r"^\s+(\d{6})$", mail[2], re.M)
    assert match, mail[2]
    return match.group(1)


async def _invite(c: AsyncClient, co: Company, **over: object) -> dict:  # noqa: F811
    body = {"email": "Nia@Example.com", "level": 1, "link_base": "https://orion.aakaario.com"}
    r = await c.post(f"{API}/invites", headers=co.h("admin"), json={**body, **over})
    assert r.status_code == 201, r.text
    return r.json()


async def test_the_invitation_is_emailed_with_a_link_to_our_own_site(
    crm_client: AsyncClient,
    co: Company,  # noqa: F811
    outbox: list,
) -> None:
    invite = await _invite(crm_client, co)
    assert invite["emailed"] is True
    to, subject, text, html = outbox[0]
    assert to == "nia@example.com"
    assert "Admin invited you to Acme Corp" in subject
    link = f"https://orion.aakaario.com/join#invite={invite['token']}"
    assert link in text and link in html

    # a link base that isn't ours falls back to the deployment's own address
    outbox.clear()
    other = await _invite(
        crm_client, co, email="sam@example.com", link_base="https://evil.example.com"
    )
    assert f"https://aakaario.com/crm/join#invite={other['token']}" in outbox[0][2]
    assert "evil.example.com" not in outbox[0][3]


async def test_join_with_password_and_code(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
    outbox: list,
) -> None:
    token = (await _invite(crm_client, co))["token"]
    outbox.clear()

    r = await crm_client.post(
        f"{JOIN}/start", json={"token": token, "name": "Nia Rao", "password": PASSWORD}
    )
    assert r.status_code == 200, r.text
    started = r.json()
    assert started["email_hint"] == "n***@example.com"
    assert outbox[0][0] == "nia@example.com" and "join Acme Corp" in outbox[0][2]
    code = _code(outbox[0])
    # nothing exists until the code is entered
    assert (
        await session.execute(select(User).where(User.email == "nia@example.com"))
    ).scalar_one_or_none() is None

    wrong = f"{(int(code) + 1) % 1_000_000:06d}"
    bad = await crm_client.post(
        f"{JOIN}/verify", json={"challenge": started["challenge"], "code": wrong}
    )
    assert bad.status_code == 401 and "4 tries left" in bad.json()["detail"]

    ok = await crm_client.post(
        f"{JOIN}/verify",
        json={
            "challenge": started["challenge"],
            "code": code,
            "app_base": "https://orion.aakaario.com",
        },
    )
    assert ok.status_code == 200, ok.text
    h = {"Authorization": f"Bearer {ok.json()['access_token']}"}
    me = (await crm_client.get("/api/v1/auth/me", headers=h)).json()
    assert me["workspace_id"] == str(co.workspace_id) and me["full_name"] == "Nia Rao"
    assert me["level"] == 1

    # the welcome email went out, the password hash is gone from the code row
    assert any("You've joined Acme Corp" in m[1] for m in outbox)
    row = (
        await session.execute(select(LoginCode).where(LoginCode.purpose == "invite"))
    ).scalar_one()
    assert row.used_at is not None and row.payload is None

    # the invitation is spent, and the new password works with a sign-in code
    again = await crm_client.post(
        f"{JOIN}/start", json={"token": token, "name": "Nia", "password": PASSWORD}
    )
    assert again.status_code == 409 and "already used" in again.json()["detail"]
    login = await crm_client.post(
        "/api/v1/auth/login/start", json={"email": "nia@example.com", "password": PASSWORD}
    )
    assert login.status_code == 200


async def test_each_dead_link_says_why(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
    outbox: list,
) -> None:
    async def why(token: str) -> str:
        r = await crm_client.post(f"{API}/invites/preview", json={"token": token})
        assert r.status_code == 404
        return str(r.json()["detail"])

    assert "isn't valid" in await why("x" * 43)

    first = await _invite(crm_client, co)
    renewed = await crm_client.post(
        f"{API}/invites/{first['id']}/renew",
        headers=co.h("admin"),
        json={"link_base": "https://orion.aakaario.com"},
    )
    assert renewed.json()["emailed"] is True
    assert "newer invitation replaced it" in await why(first["token"])

    await session.execute(
        update(WorkspaceInvite)
        .where(WorkspaceInvite.id == first["id"])
        .values(expires_at=datetime.now(UTC) - timedelta(days=1))
    )
    assert "expired on" in await why(renewed.json()["token"])

    other = await _invite(crm_client, co, email="sam@example.com")
    await crm_client.delete(f"{API}/invites/{other['id']}", headers=co.h("admin"))
    assert "cancelled" in await why(other["token"])


async def test_renewing_voids_a_code_already_sent(
    crm_client: AsyncClient,
    co: Company,  # noqa: F811
    outbox: list,
) -> None:
    invite = await _invite(crm_client, co)
    r = await crm_client.post(
        f"{JOIN}/start", json={"token": invite["token"], "name": "Nia", "password": PASSWORD}
    )
    code = _code(outbox[-1])
    await crm_client.post(f"{API}/invites/{invite['id']}/renew", headers=co.h("admin"))
    late = await crm_client.post(
        f"{JOIN}/verify", json={"challenge": r.json()["challenge"], "code": code}
    )
    assert late.status_code == 401 and "isn't valid" in late.json()["detail"]


async def test_weak_password_and_existing_member_are_refused(
    crm_client: AsyncClient,
    co: Company,  # noqa: F811
    outbox: list,
) -> None:
    token = (await _invite(crm_client, co))["token"]
    short = await crm_client.post(
        f"{JOIN}/start", json={"token": token, "name": "Nia", "password": "short"}
    )
    assert short.status_code == 422
    taken = await crm_client.post(
        f"{API}/invites",
        headers=co.h("admin"),
        json={"email": f"emp@{co.domain}.example.com", "level": 1},
    )
    assert taken.status_code == 409  # already a member: no invitation at all


async def test_a_sign_in_sends_one_alert_per_device(
    crm_client: AsyncClient,
    co: Company,  # noqa: F811
    outbox: list,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(get_settings(), "login_rate_limit_per_minute", 10_000)
    headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36"}
    email = f"emp@{co.domain}.example.com"
    for _ in range(2):
        r = await crm_client.post(
            "/api/v1/auth/login/start",
            json={"email": email, "password": "correct-horse-1"},
            headers=headers,
        )
        code = _code([m for m in outbox if "sign-in code" in m[1]][-1])
        r = await crm_client.post(
            "/api/v1/auth/login/verify",
            json={"challenge": r.json()["challenge"], "code": code},
            headers=headers,
        )
        assert r.status_code == 200
    alerts = [m for m in outbox if m[1] == "New sign-in to your ORION account"]
    assert len(alerts) == 1  # the second sign-in from the same device didn't alert


async def test_first_sign_in_alert_content(
    crm_client: AsyncClient,
    co: Company,  # noqa: F811
    outbox: list,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(get_settings(), "login_rate_limit_per_minute", 10_000)
    headers = {"User-Agent": "Mozilla/5.0 (Macintosh; Mac OS X 14) Firefox/133.0"}
    email = f"lead@{co.domain}.example.com"
    r = await crm_client.post(
        "/api/v1/auth/login/start",
        json={"email": email, "password": "correct-horse-1"},
        headers=headers,
    )
    await crm_client.post(
        "/api/v1/auth/login/verify",
        json={
            "challenge": r.json()["challenge"],
            "code": _code(outbox[0]),
            "app_base": "https://orion.aakaario.com",
        },
        headers=headers,
    )
    alert = next(m for m in outbox if m[1] == "New sign-in to your ORION account")
    assert alert[0] == email
    assert "Firefox on macOS" in alert[2] and "Acme Corp" in alert[2]
    assert "https://orion.aakaario.com/settings" in alert[3]
