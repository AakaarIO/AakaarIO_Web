"""Invitations are emailed; people join with their own password and an emailed code."""

from __future__ import annotations

import re
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.lead import Lead
from apps.crm_api.models.task import Task
from apps.crm_api.services.work import today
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
    assert any("Welcome to the revolution: you've joined Acme Corp" == m[1] for m in outbox)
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


def _welcomes(outbox: list) -> list:
    """Welcome-back emails (they carry the sign-in details)."""
    return [m for m in outbox if "Sign-in details" in m[2]]


async def _sign_in(c: AsyncClient, outbox: list, email: str, headers: dict, **extra: str) -> None:
    r = await c.post(
        "/api/v1/auth/login/start",
        json={"email": email, "password": "correct-horse-1"},
        headers=headers,
    )
    code = _code([m for m in outbox if "sign-in code" in m[1]][-1])
    r = await c.post(
        "/api/v1/auth/login/verify",
        json={"challenge": r.json()["challenge"], "code": code, **extra},
        headers=headers,
    )
    assert r.status_code == 200, r.text


async def test_every_password_sign_in_gets_a_welcome(
    crm_client: AsyncClient,
    co: Company,  # noqa: F811
    outbox: list,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(get_settings(), "login_rate_limit_per_minute", 10_000)
    headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36"}
    email = f"emp@{co.domain}.example.com"
    for _ in range(2):
        await _sign_in(crm_client, outbox, email, headers)
    welcomes = _welcomes(outbox)
    assert len(welcomes) == 2 and all(m[0] == email for m in welcomes)


async def test_welcome_shows_the_day_at_a_glance(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
    outbox: list,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(get_settings(), "login_rate_limit_per_minute", 10_000)
    me = uuid.UUID(co.ids["lead"])
    day = today()
    session.add_all(
        [
            Task(workspace_id=co.workspace_id, title="Call Ravi", assigned_to=me, due_date=day),
            Task(workspace_id=co.workspace_id, title="Send quote", assigned_to=me, due_date=day),
            Task(
                workspace_id=co.workspace_id,
                title="Late one",
                assigned_to=me,
                due_date=day - timedelta(days=2),
            ),
            Task(workspace_id=co.workspace_id, title="Not mine", due_date=day),
            Lead(workspace_id=co.workspace_id, first_name="Asha", last_name="K", owner_id=me),
        ]
    )
    await session.flush()

    headers = {"User-Agent": "Mozilla/5.0 (Macintosh; Mac OS X 14) Firefox/133.0"}
    email = f"lead@{co.domain}.example.com"
    await _sign_in(crm_client, outbox, email, headers, app_base="https://orion.aakaario.com")
    to, subject, text, html = _welcomes(outbox)[0]
    assert to == email
    assert "Due today: 2" in text and "Overdue: 1" in text and "New leads this week: 1" in text
    assert "Firefox on macOS" in text and "Acme Corp" in text
    assert 'href="https://orion.aakaario.com"' in html
    assert subject  # a greeting, different from sign-in to sign-in
