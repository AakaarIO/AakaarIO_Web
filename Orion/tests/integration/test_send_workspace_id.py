"""seed_org --send-workspace-id: everyone active gets the ID, nobody a password."""

from __future__ import annotations

import argparse

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from scripts import seed_org
from shared.auth_rbac.repository import UserRepository
from shared.auth_rbac.service import AuthService
from shared.db.models.workspace import Workspace

pytestmark = [pytest.mark.integration, pytest.mark.live_db]


def _args(slug: str, **extra: object) -> argparse.Namespace:
    base = {"slug": slug, "url": "https://orion.example.com/login", "dry_run": False, "only": None}
    return argparse.Namespace(**{**base, **extra})


async def test_everyone_active_gets_the_workspace_id(
    session: AsyncSession, workspace: Workspace, monkeypatch: pytest.MonkeyPatch
) -> None:
    auth = AuthService(session, workspace.id)
    for email in ("nia@acme.example.com", "dev@acme.example.com", "gone@acme.example.com"):
        await auth.register_user(email=email, full_name=email[:3], password="starting-pass-1")
    gone = await UserRepository(session, workspace.id).get_by_email("gone@acme.example.com")
    assert gone is not None
    gone.is_active = False
    await session.commit()

    sent: list[tuple[str, str, str]] = []
    monkeypatch.setattr(seed_org, "email_ready", lambda: True)
    monkeypatch.setattr(
        seed_org, "send_email", lambda to, subj, body: sent.append((to, subj, body))
    )

    assert await seed_org.send_workspace_id(_args(workspace.slug, dry_run=True)) == 0
    assert sent == []

    assert await seed_org.send_workspace_id(_args(workspace.slug)) == 0
    assert sorted(to for to, _, _ in sent) == ["dev@acme.example.com", "nia@acme.example.com"]
    for _, subject, body in sent:
        assert workspace.name in subject
        assert f"Workspace ID: {workspace.id}" in body
        assert "starting-pass-1" not in body

    sent.clear()
    assert await seed_org.send_workspace_id(_args(workspace.slug, only="NIA@acme.example.com")) == 0
    assert [to for to, _, _ in sent] == ["nia@acme.example.com"]
