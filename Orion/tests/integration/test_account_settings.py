"""Your own account, edited inside ORION: name, email (confirmed by code), password."""

from __future__ import annotations

import re
import uuid

import pytest
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from shared.auth_rbac import login_codes
from shared.auth_rbac.aakaario_sso import SSO_ONLY_PASSWORD
from shared.auth_rbac.service import AuthService
from shared.auth_rbac.tokens import create_access_token
from shared.config.settings import get_settings
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.notifications import account_mail
from tests.integration.test_aakaario_integration import _handoff, sso_keys  # noqa: F401

pytestmark = pytest.mark.integration

AUTH = "/api/v1/auth"


@pytest.fixture
def outbox(monkeypatch: pytest.MonkeyPatch) -> list[tuple[str, str, str]]:
    sent: list[tuple[str, str, str]] = []
    monkeypatch.setattr(get_settings(), "login_code_resend_seconds", 0)

    def record(to: str, mail) -> None:  # type: ignore[no-untyped-def]
        sent.append((to, mail.subject, mail.text))

    for module in (login_codes, account_mail):
        monkeypatch.setattr(module, "email_ready", lambda: True)
        monkeypatch.setattr(module, "send", record)
    return sent


def _code(text: str) -> str:
    match = re.search(r"^\s+(\d{6})$", text, re.M)
    assert match, text
    return match.group(1)


async def _person(session: AsyncSession, ws: Workspace, email: str) -> tuple[User, dict]:
    user = await AuthService(session, ws.id).register_user(
        email=email, full_name="Nia Rao", password="correct-horse-1"
    )
    await session.flush()
    token = create_access_token(user_id=user.id, workspace_id=ws.id)
    return user, {"Authorization": f"Bearer {token}"}


async def test_change_your_name(
    crm_client: AsyncClient, session: AsyncSession, workspace: Workspace
) -> None:
    _, h = await _person(session, workspace, "nia@acme.example.com")
    r = await crm_client.patch(f"{AUTH}/me", json={"full_name": "  Nia   Thomas "}, headers=h)
    assert r.status_code == 200, r.text
    assert r.json()["full_name"] == "Nia Thomas"
    me = await crm_client.get(f"{AUTH}/me", headers=h)
    assert me.json()["full_name"] == "Nia Thomas" and me.json()["has_password"] is True
    bad = await crm_client.patch(f"{AUTH}/me", json={"full_name": "Nia\nX"}, headers=h)
    assert bad.status_code == 422


async def test_change_your_email_with_a_code(
    crm_client: AsyncClient, session: AsyncSession, workspace: Workspace, outbox: list
) -> None:
    _, h = await _person(session, workspace, "nia@acme.example.com")
    r = await crm_client.post(
        f"{AUTH}/email/start", json={"new_email": "Nia.New@acme.example.com"}, headers=h
    )
    assert r.status_code == 200, r.text
    to, subject, text = outbox[-1]
    assert to == "nia.new@acme.example.com" and "confirms your new ORION email" in subject
    challenge = r.json()["challenge"]

    wrong = f"{(int(_code(text)) + 1) % 1_000_000:06d}"
    bad = await crm_client.post(
        f"{AUTH}/email/verify", json={"challenge": challenge, "code": wrong}, headers=h
    )
    assert bad.status_code == 401 and "4 tries left" in bad.json()["detail"]

    ok = await crm_client.post(
        f"{AUTH}/email/verify", json={"challenge": challenge, "code": _code(text)}, headers=h
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["email"] == "nia.new@acme.example.com"
    # the old address is told, so nobody can take the account quietly
    assert any(m[0] == "nia@acme.example.com" and "was changed" in m[1] for m in outbox)

    # the new email is now the sign-in email
    login = await crm_client.post(
        f"{AUTH}/login/start",
        json={"email": "nia.new@acme.example.com", "password": "correct-horse-1"},
    )
    assert login.status_code == 200


async def test_email_change_guards(
    crm_client: AsyncClient, session: AsyncSession, workspace: Workspace, outbox: list
) -> None:
    _, nia = await _person(session, workspace, "nia@acme.example.com")
    _, dev = await _person(session, workspace, "dev@acme.example.com")

    taken = await crm_client.post(
        f"{AUTH}/email/start", json={"new_email": "dev@acme.example.com"}, headers=nia
    )
    assert taken.status_code == 409
    same = await crm_client.post(
        f"{AUTH}/email/start", json={"new_email": "nia@acme.example.com"}, headers=nia
    )
    assert same.status_code == 422

    # Nia's code can't change Dev's email
    r = await crm_client.post(
        f"{AUTH}/email/start", json={"new_email": "nia2@acme.example.com"}, headers=nia
    )
    stolen = await crm_client.post(
        f"{AUTH}/email/verify",
        json={"challenge": r.json()["challenge"], "code": _code(outbox[-1][2])},
        headers=dev,
    )
    assert stolen.status_code == 401
    me = await crm_client.get(f"{AUTH}/me", headers=dev)
    assert me.json()["email"] == "dev@acme.example.com"


async def test_set_a_first_password_once(
    crm_client: AsyncClient, session: AsyncSession, workspace: Workspace
) -> None:
    user, h = await _person(session, workspace, "sso@acme.example.com")
    user.hashed_password = SSO_ONLY_PASSWORD
    await session.flush()
    assert (await crm_client.get(f"{AUTH}/me", headers=h)).json()["has_password"] is False

    short = await crm_client.post(f"{AUTH}/password/set", json={"new_password": "x"}, headers=h)
    assert short.status_code == 422
    ok = await crm_client.post(
        f"{AUTH}/password/set", json={"new_password": "a-brand-new-pass"}, headers=h
    )
    assert ok.status_code == 200
    # Setting a password ends every other session; this one gets new tokens.
    assert (await crm_client.get(f"{AUTH}/me", headers=h)).status_code == 401
    h = {**h, "Authorization": f"Bearer {ok.json()['access_token']}"}
    assert (await crm_client.get(f"{AUTH}/me", headers=h)).json()["has_password"] is True
    again = await crm_client.post(
        f"{AUTH}/password/set", json={"new_password": "another-new-pass"}, headers=h
    )
    assert again.status_code == 409  # from now on it's "change password"


async def test_aakaario_sign_in_still_finds_you_after_an_email_change(
    crm_client: AsyncClient,
    session: AsyncSession,
    sso_keys: Ed25519PrivateKey,  # noqa: F811
    outbox: list,
) -> None:
    uid = str(uuid.uuid4())
    first = await crm_client.post(
        f"{AUTH}/sso/aakaario", json={"token": _handoff(sso_keys, uid=uid, email="ada@example.com")}
    )
    assert first.status_code == 200, first.text
    h = {"Authorization": f"Bearer {first.json()['access_token']}"}
    me = (await crm_client.get(f"{AUTH}/me", headers=h)).json()
    assert me["aakaario_linked"] is True and me["has_password"] is False

    r = await crm_client.post(
        f"{AUTH}/email/start", json={"new_email": "ada@work.example.com"}, headers=h
    )
    await crm_client.post(
        f"{AUTH}/email/verify",
        json={"challenge": r.json()["challenge"], "code": _code(outbox[-1][2])},
        headers=h,
    )

    again = await crm_client.post(
        f"{AUTH}/sso/aakaario", json={"token": _handoff(sso_keys, uid=uid, email="ada@example.com")}
    )
    assert again.status_code == 200, again.text
    h2 = {"Authorization": f"Bearer {again.json()['access_token']}"}
    assert (await crm_client.get(f"{AUTH}/me", headers=h2)).json()["user_id"] == me["user_id"]
    ws = uuid.UUID(me["workspace_id"])
    count = await session.scalar(
        select(func.count()).select_from(User).where(User.workspace_id == ws)
    )
    assert count == 1  # no duplicate account
