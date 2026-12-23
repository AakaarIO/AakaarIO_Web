"""Password sign-in with an emailed 6-digit code, and the ways around it."""

from __future__ import annotations

import re
import uuid
from datetime import timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from shared.auth_rbac import login_codes
from shared.auth_rbac.service import AuthService
from shared.config.settings import get_settings
from shared.db.models.login_code import LoginCode
from shared.db.models.workspace import Workspace

pytestmark = pytest.mark.integration

PASSWORD = "starting-pass-1"
START = "/api/v1/auth/login/start"
VERIFY = "/api/v1/auth/login/verify"


@pytest.fixture
def mailbox(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, str, str]]:
    sent: list[tuple[str, str, str]] = []
    settings = get_settings()
    monkeypatch.setattr(settings, "login_email_code", True)
    monkeypatch.setattr(settings, "login_rate_limit_per_minute", 10_000)
    monkeypatch.setattr(settings, "login_code_resend_seconds", 0)
    monkeypatch.setattr(login_codes, "email_ready", lambda: True)
    monkeypatch.setattr(
        login_codes, "send", lambda to, mail: sent.append((to, mail.subject, mail.text))
    )
    return sent


def _code(mail: tuple[str, str, str]) -> str:
    match = re.search(r"^\s+(\d{6})$", mail[2], re.M)
    assert match, mail[2]
    return match.group(1)


async def _person(session: AsyncSession, workspace: Workspace, email: str) -> None:
    await AuthService(session, workspace.id).register_user(
        email=email, full_name="Nia", password=PASSWORD
    )
    await session.flush()


async def _start(client: AsyncClient, email: str, password: str = PASSWORD) -> dict:
    r = await client.post(START, json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return r.json()


async def test_password_then_code_signs_in_once(
    crm_client: AsyncClient, session: AsyncSession, workspace: Workspace, mailbox: list
) -> None:
    await _person(session, workspace, "nia@acme.example.com")

    # The old one-step sign-in is closed.
    old = await crm_client.post(
        "/api/v1/auth/login", json={"email": "nia@acme.example.com", "password": PASSWORD}
    )
    assert old.status_code == 403

    started = await _start(crm_client, "NIA@acme.example.com")
    assert started["email_hint"] == "n***@acme.example.com"
    assert len(mailbox) == 1 and mailbox[0][0] == "nia@acme.example.com"
    code = _code(mailbox[0])
    assert code not in str(started)  # never in the API response
    assert code in mailbox[0][1]

    ok = await crm_client.post(VERIFY, json={"challenge": started["challenge"], "code": code})
    assert ok.status_code == 200, ok.text
    token = ok.json()["access_token"]
    me = await crm_client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.json()["email"] == "nia@acme.example.com"

    again = await crm_client.post(VERIFY, json={"challenge": started["challenge"], "code": code})
    assert again.status_code == 401  # works once


async def test_wrong_password_sends_nothing(
    crm_client: AsyncClient, session: AsyncSession, workspace: Workspace, mailbox: list
) -> None:
    await _person(session, workspace, "nia@acme.example.com")
    for email, password in (
        ("nia@acme.example.com", "not-the-password"),
        ("nobody@acme.example.com", PASSWORD),
    ):
        r = await crm_client.post(START, json={"email": email, "password": password})
        assert r.status_code == 401
        assert r.json()["detail"] == "Invalid credentials"  # same for both
    assert mailbox == []


async def test_five_wrong_codes_burn_it(
    crm_client: AsyncClient, session: AsyncSession, workspace: Workspace, mailbox: list
) -> None:
    await _person(session, workspace, "nia@acme.example.com")
    started = await _start(crm_client, "nia@acme.example.com")
    code = _code(mailbox[0])
    wrong = f"{(int(code) + 1) % 1_000_000:06d}"
    for left in (4, 3, 2, 1):
        r = await crm_client.post(VERIFY, json={"challenge": started["challenge"], "code": wrong})
        assert r.status_code == 401 and f"{left} tr" in r.json()["detail"]
    r = await crm_client.post(VERIFY, json={"challenge": started["challenge"], "code": wrong})
    assert "Too many" in r.json()["detail"]
    r = await crm_client.post(VERIFY, json={"challenge": started["challenge"], "code": code})
    assert r.status_code == 401  # the right code no longer helps


async def test_new_code_cancels_the_old_one_and_codes_expire(
    crm_client: AsyncClient, session: AsyncSession, workspace: Workspace, mailbox: list
) -> None:
    await _person(session, workspace, "nia@acme.example.com")
    first = await _start(crm_client, "nia@acme.example.com")
    second = await _start(crm_client, "nia@acme.example.com")
    r = await crm_client.post(
        VERIFY, json={"challenge": first["challenge"], "code": _code(mailbox[0])}
    )
    assert r.status_code == 401

    await session.execute(
        update(LoginCode)
        .where(LoginCode.email == "nia@acme.example.com", LoginCode.used_at.is_(None))
        .values(expires_at=LoginCode.created_at - timedelta(seconds=1))
    )
    r = await crm_client.post(
        VERIFY, json={"challenge": second["challenge"], "code": _code(mailbox[1])}
    )
    assert r.status_code == 401 and "expired" in r.json()["detail"]


async def test_only_hashes_are_stored(
    crm_client: AsyncClient, session: AsyncSession, workspace: Workspace, mailbox: list
) -> None:
    await _person(session, workspace, "nia@acme.example.com")
    started = await _start(crm_client, "nia@acme.example.com")
    row = (
        await session.execute(select(LoginCode).where(LoginCode.email == "nia@acme.example.com"))
    ).scalar_one()
    assert started["challenge"] not in (row.challenge_hash, row.code_hash)
    assert _code(mailbox[0]) not in row.code_hash


async def test_password_change_meanwhile_voids_the_code(
    crm_client: AsyncClient, session: AsyncSession, workspace: Workspace, mailbox: list
) -> None:
    await _person(session, workspace, "nia@acme.example.com")
    started = await _start(crm_client, "nia@acme.example.com")
    user = await AuthService(session, workspace.id)._users.get_by_email("nia@acme.example.com")
    assert user is not None
    await AuthService(session, workspace.id).revoke_all_tokens(user.id, reason="test")
    r = await crm_client.post(
        VERIFY, json={"challenge": started["challenge"], "code": _code(mailbox[0])}
    )
    assert r.status_code == 401 and "no longer valid" in r.json()["detail"]


async def test_resend_waits_and_is_capped(
    crm_client: AsyncClient,
    session: AsyncSession,
    workspace: Workspace,
    mailbox: list,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await _person(session, workspace, "nia@acme.example.com")
    monkeypatch.setattr(get_settings(), "login_code_resend_seconds", 30)
    await _start(crm_client, "nia@acme.example.com")
    r = await crm_client.post(START, json={"email": "nia@acme.example.com", "password": PASSWORD})
    assert r.status_code == 429 and int(r.headers["Retry-After"]) <= 30

    monkeypatch.setattr(get_settings(), "login_code_resend_seconds", 0)
    monkeypatch.setattr(get_settings(), "login_code_max_sends", 3)
    await _start(crm_client, "nia@acme.example.com")
    await _start(crm_client, "nia@acme.example.com")
    r = await crm_client.post(START, json={"email": "nia@acme.example.com", "password": PASSWORD})
    assert r.status_code == 429
    assert len(mailbox) == 3


async def test_several_workspaces_choose_by_name(
    crm_client: AsyncClient, session: AsyncSession, workspace: Workspace, mailbox: list
) -> None:
    other = Workspace(name="Beta Ltd", slug=f"beta-{uuid.uuid4().hex[:8]}")
    session.add(other)
    await session.flush()
    await _person(session, workspace, "sam@acme.example.com")
    await _person(session, other, "sam@acme.example.com")

    started = await _start(crm_client, "sam@acme.example.com")
    assert len(mailbox) == 1  # one email, not one per workspace
    code = _code(mailbox[0])
    body = {"challenge": started["challenge"], "code": code}

    r = await crm_client.post(VERIFY, json=body)
    assert r.status_code == 200 and r.json()["access_token"] is None
    assert {c["name"] for c in r.json()["choose"]} == {"Acme Corp", "Beta Ltd"}

    stranger = await crm_client.post(VERIFY, json={**body, "workspace_id": str(uuid.uuid4())})
    assert stranger.status_code == 401

    r = await crm_client.post(VERIFY, json={**body, "workspace_id": str(other.id)})
    token = r.json()["access_token"]
    me = await crm_client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.json()["workspace_id"] == str(other.id)


async def test_no_email_server_in_production_refuses(
    crm_client: AsyncClient,
    session: AsyncSession,
    workspace: Workspace,
    mailbox: list,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await _person(session, workspace, "nia@acme.example.com")
    monkeypatch.setattr(login_codes, "email_ready", lambda: False)
    monkeypatch.setattr(get_settings(), "environment", "production")
    r = await crm_client.post(START, json={"email": "nia@acme.example.com", "password": PASSWORD})
    assert r.status_code == 503
    assert mailbox == []


async def test_reset_code_is_single_use_and_separate_from_login(
    crm_client: AsyncClient, session: AsyncSession, workspace: Workspace, mailbox: list
) -> None:
    email = "reset@acme.example.com"
    await _person(session, workspace, email)
    base = "/api/v1/auth/password/reset"
    started = await crm_client.post(base + "/start", json={"email": email})
    proof = {"challenge": started.json()["challenge"], "code": _code(mailbox[-1])}
    assert (await crm_client.post(VERIFY, json=proof)).status_code != 200
    body = {**proof, "new_password": "Different-forest-482!"}
    assert (await crm_client.post(base + "/finish", json=body)).status_code == 200
    assert (await crm_client.post(base + "/finish", json=body)).status_code == 400
    await _start(crm_client, email, body["new_password"])


async def test_reset_unknown_email_looks_the_same_and_sends_nothing(
    crm_client: AsyncClient, session: AsyncSession, workspace: Workspace, mailbox: list
) -> None:
    await _person(session, workspace, "known@acme.example.com")
    base = "/api/v1/auth/password/reset/start"
    known = await crm_client.post(base, json={"email": "known@acme.example.com"})
    unknown = await crm_client.post(base, json={"email": "nobody@acme.example.com"})
    assert known.status_code == unknown.status_code == 200
    assert len(known.json()["challenge"]) >= 20
    assert len(unknown.json()["challenge"]) >= 20
    assert len(mailbox) == 1
    assert mailbox[0][:2] == ("known@acme.example.com", "Reset your ORION password")
    assert _code(mailbox[0]) not in str(known.json())


async def test_reset_same_email_in_two_workspaces_asks_which_company(
    crm_client: AsyncClient,
    session: AsyncSession,
    workspace: Workspace,
    other_workspace: Workspace,
    mailbox: list,
) -> None:
    email = "shared@acme.example.com"
    await _person(session, workspace, email)
    await _person(session, other_workspace, email)
    base = "/api/v1/auth/password/reset"
    started = await crm_client.post(base + "/start", json={"email": email})
    proof = {
        "challenge": started.json()["challenge"],
        "code": _code(mailbox[-1]),
        "new_password": "Different-forest-482!",
    }
    choice = await crm_client.post(base + "/finish", json=proof)
    assert choice.status_code == 200
    companies = choice.json()["choose"]
    assert sorted(company["name"] for company in companies) == ["Acme Corp", "Globex"]
    globex = next(company["id"] for company in companies if company["name"] == "Globex")
    done = await crm_client.post(base + "/finish", json={**proof, "workspace_id": globex})
    assert done.status_code == 200
    assert done.json()["choose"] == []
    await _start(crm_client, email, proof["new_password"])
