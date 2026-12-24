"""Tasks and GitHub issues, against a stand-in GitHub that keeps real state."""

from __future__ import annotations

# ruff: noqa: F811 — fixtures imported from other test modules
import hashlib
import hmac
import json
import re
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.rsa import generate_private_key
from httpx import AsyncClient, Response
from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.github import GithubConnection, GithubLink
from apps.crm_api.models.task import Task
from apps.crm_api.models.team import Team, TeamMember
from apps.crm_api.services import github_sync
from shared.config.settings import get_settings
from shared.db.models.workspace import Workspace
from shared.integrations import github
from tests.integration.test_access_levels import Company, _person, co  # noqa: F401

pytestmark = pytest.mark.integration
G, T = "/api/v1/github", "/api/v1/tasks"
BACK = "http://localhost:3000/connectors/github"
HOOK = "hook-secret"
KEY = generate_private_key(65537, 2048).private_bytes(
    serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
)


class FakeGithub:
    """Answers like api.github.com for the calls ORION makes."""

    def __init__(self) -> None:
        self.issues: dict[int, dict[str, Any]] = {}
        self.board: list[int] = []
        self.calls: list[str] = []
        self.account_type = "Organization"
        self.down = self.no_boards = self.lose_answer = False
        self.clock = datetime.now(UTC).replace(microsecond=0)
        self.installations = [(11, "acme", "orion-crm")]

    def tick(self) -> str:
        self.clock += timedelta(seconds=1)
        return self.clock.isoformat().replace("+00:00", "Z")

    def change(self, number: int, **fields: Any) -> dict[str, Any]:
        self.issues[number] |= {**fields, "updated_at": self.tick()}
        return self.issues[number]

    def __call__(self, r: httpx.Request) -> Response:
        path, method = r.url.path, r.method
        self.calls.append(f"{method} {path}")
        token = r.headers.get("authorization", "").removeprefix("Bearer ")
        body = json.loads(r.content) if r.content[:1] in (b"{", b"[") else {}
        if self.down:
            return Response(503)
        if path == "/login/oauth/access_token":
            return Response(
                200, json={"access_token": "user-token"} if b"good" in r.content else {}
            )
        if path == "/user/installations":
            assert token == "user-token"
            rows = [
                {"id": i, "account": {"login": a}, "target_type": self.account_type, "app_slug": s}
                for i, a, s in self.installations
            ]
            return Response(200, json={"installations": rows})
        if re.fullmatch(r"/user/installations/\d+/repositories", path):
            rows = [
                {"id": 1, "full_name": "acme/shop", "private": True, "permissions": {"push": True}},
                {
                    "id": 2,
                    "full_name": "acme/site",
                    "private": False,
                    "permissions": {"push": True},
                },
                {"id": 3, "full_name": "acme/read-only", "permissions": {"push": False}},
            ]
            return Response(200, json={"repositories": rows})
        if path.endswith("/access_tokens"):
            return Response(201, json={"token": "app-token"})
        assert token == "app-token", path  # never the person's own token
        if "projectsV2" in path:
            assert path.startswith("/orgs/" if self.account_type == "Organization" else "/users/")
            if self.no_boards:
                return Response(403, json={})
            if method == "POST":
                self.board.append(body["id"])
                return Response(201, json={})
            return Response(200, json=[
                {"number": 7, "title": "Bugs", "state": "open"},
                {"number": 8, "title": "Old", "state": "closed"},
            ])  # fmt: skip
        if path == "/repos/acme/shop/issues" and method == "GET":
            return Response(200, json=list(self.issues.values()))
        if path == "/repos/acme/shop/issues":
            n = len(self.issues) + 1
            self.issues[n] = {
                "number": n, "id": 900 + n, "state": "open", "html_url": f"https://github.com/acme/shop/issues/{n}",
                "updated_at": self.tick(), **body,
            }  # fmt: skip
            if self.lose_answer:  # it was created, but ORION never hears so
                raise httpx.ReadTimeout("slow")
            return Response(201, json=self.issues[n])
        if m := re.fullmatch(r"/repos/acme/shop/issues/(\d+)", path):
            n = int(m[1])
            return Response(
                200, json=self.change(n, **body) if method == "PATCH" else self.issues[n]
            )
        return Response(404, json={})


@pytest.fixture
def gh(monkeypatch: pytest.MonkeyPatch) -> FakeGithub:
    fake, s = FakeGithub(), get_settings()
    for name, value in {
        "github_app_slug": "orion-crm", "github_client_id": "Iv1.x",
        "github_client_secret": SecretStr("s"), "github_private_key": SecretStr(KEY.decode()),
        "github_webhook_secret": SecretStr(HOOK),
    }.items():  # fmt: skip
        monkeypatch.setattr(s, name, value)
    monkeypatch.setattr(
        github, "client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(fake))
    )
    github._tokens.clear()
    sent: list[uuid.UUID] = []

    async def later(link_id: uuid.UUID) -> None:  # tests send when they choose to
        sent.append(link_id)

    monkeypatch.setattr(github_sync, "send_soon", later)
    return fake


async def _send(session: AsyncSession) -> None:
    """What the background sender does, on the test's own session."""
    while (link := await github_sync.claim(session, now_please=True)) is not None:
        await github_sync.send(session, link)
        if link.status == "pending" and link.error:
            break


async def _callback(c: AsyncClient, co: Company, who: str, code: str = "good") -> Response:
    url = (await c.get(f"{G}/authorize", params={"redirect_uri": BACK}, headers=co.h(who))).json()[
        "url"
    ]
    state = httpx.URL(url).params["state"]
    return await c.post(
        f"{G}/callback",
        headers=co.h(who),
        json={"code": code, "state": state, "redirect_uri": BACK},
    )


async def _connect(c: AsyncClient, co: Company, board: int | None = 7) -> None:
    assert (await _callback(c, co, "admin")).json() == {"connected": True, "choices": []}
    r = await c.put(
        f"{G}/repositories",
        headers=co.h("admin"),
        json={"repositories": [{"id": 1, "board": board}]},
    )
    assert r.status_code == 200, r.text


async def _bug(c: AsyncClient, co: Company, who: str = "owner", **over: object) -> dict:
    body = {"title": "Total is wrong", "kind": "bug", "priority": "high", "description": "Two coupons", "github_repo_id": 1, **over}  # fmt: skip
    r = await c.post(T, headers=co.h(who), json=body)
    assert r.status_code == 201, r.text
    return r.json()


async def _hook(
    c: AsyncClient, gh: FakeGithub, action: str, number: int = 1, **over: Any
) -> Response:
    data = {
        "action": action, "installation": {"id": 11}, "repository": {"id": 1},
        "issue": gh.issues[number], "sender": {"login": "octocat"}, **over,
    }  # fmt: skip
    body = json.dumps(data).encode()
    sign = "sha256=" + hmac.new(HOOK.encode(), body, hashlib.sha256).hexdigest()
    h = {"X-Hub-Signature-256": sign, "X-GitHub-Event": "issues"}
    return await c.post(f"{G}/webhook", content=body, headers=h)


async def _stage(c: AsyncClient, co: Company, task: dict) -> dict:
    return (await c.get(f"{T}/{task['id']}", headers=co.h("owner"))).json()


# ── connecting ────────────────────────────────────────────────────────────
async def test_connecting_offers_only_what_that_person_can_write_to(
    crm_client: AsyncClient, session: AsyncSession, co: Company, gh: FakeGithub
) -> None:
    for who in ("manager", "lead", "emp"):
        assert (await crm_client.get(G, headers=co.h(who))).status_code == 403
        r = await crm_client.get(f"{G}/authorize", params={"redirect_uri": BACK}, headers=co.h(who))
        assert r.status_code == 403
    await _connect(crm_client, co)
    got = (await crm_client.get(G, headers=co.h("admin"))).json()
    assert [r["name"] for r in got["repositories"]] == ["acme/shop", "acme/site"]
    assert got["boards"] == [{"number": 7, "title": "Bugs"}]  # closed ones aren't offered
    assert got["chosen"] == [{"id": 1, "board": 7, "board_title": "Bugs"}]
    row = (await session.execute(select(GithubConnection))).scalar_one()
    assert "token" not in json.dumps([row.available, row.chosen])  # nothing secret is kept
    for bad in ([{"id": 3}], [{"id": 1, "board": 99}]):
        r = await crm_client.put(
            f"{G}/repositories", headers=co.h("admin"), json={"repositories": bad}
        )
        assert r.status_code == 422
    targets = (await crm_client.get(f"{G}/targets", headers=co.h("emp"))).json()
    assert targets == [{"id": 1, "name": "acme/shop", "private": True, "board": "Bugs"}]


async def test_the_sign_in_cannot_be_replayed_or_borrowed(
    crm_client: AsyncClient, co: Company, gh: FakeGithub
) -> None:
    assert (await _callback(crm_client, co, "admin", code="bad")).status_code == 400
    r = await crm_client.get(f"{G}/authorize", params={"redirect_uri": BACK}, headers=co.h("admin"))
    body = {
        "code": "good",
        "state": httpx.URL(r.json()["url"]).params["state"],
        "redirect_uri": BACK,
    }
    assert (
        await crm_client.post(f"{G}/callback", headers=co.h("owner"), json=body)
    ).status_code == 400
    assert (
        await crm_client.post(f"{G}/callback", headers=co.h("admin"), json=body)
    ).status_code == 200
    assert (
        await crm_client.post(f"{G}/callback", headers=co.h("admin"), json=body)
    ).status_code == 400


async def test_several_accounts_or_none(
    crm_client: AsyncClient, co: Company, gh: FakeGithub
) -> None:
    gh.installations = [(5, "elsewhere", "another-app")]
    assert (await _callback(crm_client, co, "admin")).json() == {"connected": False, "choices": []}
    gh.installations = [(11, "acme", "orion-crm"), (12, "side-project", "orion-crm")]
    choices = (await _callback(crm_client, co, "admin")).json()["choices"]
    assert [c["account"] for c in choices] == ["acme", "side-project"]
    forged = choices[0]["choice"].replace('"id": 11', '"id": 999')
    for choice, who, code in [(forged, "admin", 400), (choices[1]["choice"], "owner", 400), (choices[1]["choice"], "admin", 200)]:  # fmt: skip
        r = await crm_client.post(f"{G}/connect", headers=co.h(who), json={"choice": choice})
        assert r.status_code == code, (who, r.text)
    assert r.json()["account"] == "side-project"


async def test_not_set_up_says_so(crm_client: AsyncClient, co: Company) -> None:
    assert (await crm_client.get(G, headers=co.h("owner"))).json()["configured"] is False
    r = await crm_client.get(f"{G}/authorize", params={"redirect_uri": BACK}, headers=co.h("owner"))
    assert r.status_code == 503
    assert (await crm_client.post(f"{G}/webhook", content=b"{}")).status_code == 404


# ── ORION -> GitHub ───────────────────────────────────────────────────────
async def test_a_bug_becomes_an_issue_on_the_board(
    crm_client: AsyncClient, session: AsyncSession, co: Company, gh: FakeGithub
) -> None:
    await _connect(crm_client, co)
    task = await _bug(crm_client, co, "emp")  # anyone can report
    assert task["github"]["status"] == "pending"
    await _send(session)
    made = gh.issues[1]
    assert (made["title"], made["labels"]) == ("Total is wrong", ["bug"])
    assert "Two coupons" in made["body"] and "P1 · High priority" in made["body"]
    assert "@" not in made["body"] and "Emp" not in made["body"]  # it may be a public repository
    assert gh.board == [901]
    got = (await _stage(crm_client, co, task))["github"]
    assert (got["status"], got["number"], got["board"], got["state"]) == (
        "synced",
        1,
        "added",
        "open",
    )
    r = await crm_client.post(f"{G}/tasks/{task['id']}", headers=co.h("owner"), json={"repo_id": 1})
    assert r.status_code == 409  # one issue per task
    r = await crm_client.post(T, headers=co.h("emp"), json={"title": "x", "github_repo_id": 2})
    assert r.status_code == 422  # not opened for reporting


async def test_finishing_closes_it_and_edits_on_github_survive(
    crm_client: AsyncClient, session: AsyncSession, co: Company, gh: FakeGithub
) -> None:
    await _connect(crm_client, co)
    task = await _bug(crm_client, co)
    await _send(session)
    url = f"{T}/{task['id']}"
    gh.change(1, body="Added on GitHub: happens on Android too")
    await crm_client.patch(url, headers=co.h("owner"), json={"stage": "done"})
    await _send(session)
    assert gh.issues[1]["state"] == "closed" and gh.issues[1]["state_reason"] == "completed"
    assert "Android" in gh.issues[1]["body"]
    await crm_client.patch(url, headers=co.h("owner"), json={"stage": "in_progress"})
    await _send(session)
    assert gh.issues[1]["state"] == "open"
    await crm_client.patch(
        url, headers=co.h("owner"), json={"title": "Total is wrong with coupons"}
    )
    await _send(session)
    assert gh.issues[1]["title"] == "Total is wrong with coupons"
    before = len(gh.calls)
    await crm_client.patch(url, headers=co.h("owner"), json={"size": "L"})  # not GitHub's business
    await _send(session)
    assert len(gh.calls) == before


async def test_an_outage_loses_nothing_and_never_duplicates(
    crm_client: AsyncClient, session: AsyncSession, co: Company, gh: FakeGithub
) -> None:
    await _connect(crm_client, co)
    gh.down = True
    task = await _bug(crm_client, co)  # still saved
    await _send(session)
    link = (await session.execute(select(GithubLink))).scalar_one()
    assert link.status == "pending" and link.error and link.next_try > datetime.now(UTC)
    assert await github_sync.claim(session) is None  # waits before trying again
    gh.down, gh.lose_answer = False, True
    await _send(session)
    assert len(gh.issues) == 1 and link.issue_number is None
    gh.lose_answer = False
    await _send(session)
    assert len(gh.issues) == 1  # found the one it had made
    assert (await _stage(crm_client, co, task))["github"]["number"] == 1


async def test_a_change_made_while_sending_is_sent_too(
    crm_client: AsyncClient, session: AsyncSession, co: Company, gh: FakeGithub
) -> None:
    await _connect(crm_client, co)
    task = await _bug(crm_client, co)
    link = await github_sync.claim(session)
    assert link is not None
    assert await github_sync.claim(session, now_please=True) is None  # one sender at a time
    real = github.create_issue

    async def slow(*a: Any, **kw: Any) -> dict[str, Any]:
        made = await real(*a, **kw)
        r = await crm_client.patch(
            f"{T}/{task['id']}", headers=co.h("owner"), json={"title": "Changed meanwhile"}
        )
        assert r.status_code == 200
        return made

    github.create_issue = slow  # type: ignore[assignment]
    try:
        assert await github_sync.send(session, link) is True
    finally:
        github.create_issue = real
    await _send(session)
    assert len(gh.issues) == 1 and gh.issues[1]["title"] == "Changed meanwhile"


async def test_boards_that_refuse_do_not_stop_the_issue(
    crm_client: AsyncClient, session: AsyncSession, co: Company, gh: FakeGithub
) -> None:
    gh.account_type = "User"
    await _connect(crm_client, co)
    gh.no_boards = True
    task = await _bug(crm_client, co)
    await _send(session)
    got = (await _stage(crm_client, co, task))["github"]
    assert (got["status"], got["board"], got["number"]) == ("synced", "refused", 1)
    settings = (await crm_client.get(G, headers=co.h("admin"))).json()
    assert "personal account" in settings["boards_error"] and settings["connected"] is True


# ── GitHub -> ORION ───────────────────────────────────────────────────────
async def test_closing_on_github_asks_for_approval(
    crm_client: AsyncClient, session: AsyncSession, co: Company, gh: FakeGithub
) -> None:
    await _connect(crm_client, co)
    task = await _bug(crm_client, co, assigned_to=co.ids["emp"])
    await _send(session)
    gh.change(1, state="closed")
    assert (await _hook(crm_client, gh, "closed")).status_code == 204
    got = await _stage(crm_client, co, task)
    assert (got["stage"], got["github"]["state"]) == ("review", "closed")  # a person still approves
    events = (await crm_client.get(f"{T}/{task['id']}/events", headers=co.h("owner"))).json()
    assert {(e["kind"], e["before"], e["after"], e["by"]) for e in events} >= {
        ("github", "octocat", "closed", "GitHub"), ("stage", "todo", "review", "GitHub"),
    }  # fmt: skip
    # sending it back in ORION reopens the issue, and that echo changes nothing
    url = f"{T}/{task['id']}"
    await crm_client.patch(url, headers=co.h("owner"), json={"stage": "in_progress"})
    await _send(session)
    assert gh.issues[1]["state"] == "open"
    await _hook(crm_client, gh, "reopened")
    assert (await _stage(crm_client, co, task))["sent_back"] == 1
    # approve, then someone reopens it on GitHub
    await crm_client.patch(url, headers=co.h("owner"), json={"stage": "done"})
    await _send(session)
    gh.change(1, state="open")
    await _hook(crm_client, gh, "reopened")
    assert (await _stage(crm_client, co, task))["stage"] == "in_progress"


async def test_webhooks_are_checked_and_kept_in_order(
    crm_client: AsyncClient, session: AsyncSession, co: Company, gh: FakeGithub
) -> None:
    await _connect(crm_client, co)
    task = await _bug(crm_client, co)
    await _send(session)
    late = {**gh.change(1, state="closed")}
    body = json.dumps({"action": "closed"}).encode()
    for sign in ("", "sha256=" + "0" * 64):
        r = await crm_client.post(
            f"{G}/webhook", content=body, headers={"X-Hub-Signature-256": sign}
        )
        assert r.status_code == 401
    # signed by GitHub, but about an installation that isn't this workspace's
    await _hook(crm_client, gh, "closed", installation={"id": 12})
    assert (await _stage(crm_client, co, task))["stage"] == "todo"
    gh.change(1, state="open")
    await _hook(crm_client, gh, "reopened")
    await _hook(crm_client, gh, "closed", issue=late)  # the older one arrives last
    assert (await _stage(crm_client, co, task))["stage"] == "todo"


async def test_a_missed_webhook_is_caught_by_checking(
    crm_client: AsyncClient, session: AsyncSession, co: Company, gh: FakeGithub
) -> None:
    await _connect(crm_client, co)
    task = await _bug(crm_client, co)
    url = f"{G}/tasks/{task['id']}/refresh"
    r = await crm_client.post(url, headers=co.h("owner"))  # nothing sent it yet: this does
    assert r.json()["github"]["status"] == "synced"
    gh.change(1, state="closed")
    assert (await crm_client.post(url, headers=co.h("owner"))).json()["stage"] == "review"
    assert (await crm_client.post(url, headers=co.h("emp2"))).status_code == 404


async def test_disconnecting_stops_sending_and_other_companies_are_separate(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,
    gh: FakeGithub,
    workspace: Workspace,
    other_workspace: Workspace,
) -> None:
    await _connect(crm_client, co)
    task = await _bug(crm_client, co)
    await _send(session)
    spy = await _person(session, other_workspace, "spy", 5)
    other = Company({"spy": str(spy.id)}, other_workspace.id, other_workspace.slug)
    assert (await crm_client.get(f"{G}/targets", headers=other.h("spy"))).json() == []
    r = await crm_client.post(T, headers=other.h("spy"), json={"title": "x", "github_repo_id": 1})
    assert r.status_code == 422
    assert (await crm_client.delete(G, headers=co.h("admin"))).status_code == 204
    before = len(gh.calls)
    await crm_client.patch(f"{T}/{task['id']}", headers=co.h("owner"), json={"stage": "done"})
    await _send(session)
    got = (await _stage(crm_client, co, task))["github"]
    assert got["status"] == "failed" and "no longer connected" in got["error"]
    assert len(gh.calls) == before and gh.issues[1]["state"] == "open"


async def test_only_people_who_can_edit_a_task_send_it(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,
    gh: FakeGithub,
    workspace: Workspace,
) -> None:
    await _connect(crm_client, co)
    team = Team(workspace_id=workspace.id, name="Product")
    session.add(team)
    await session.flush()
    for who, role in (("lead", "lead"), ("emp", "member")):
        session.add(TeamMember(workspace_id=workspace.id, team_id=team.id, user_id=uuid.UUID(co.ids[who]), role=role))  # fmt: skip
    await session.flush()
    task = await _bug(crm_client, co, "lead", github_repo_id=None, assigned_to=co.ids["emp"])
    url = f"{G}/tasks/{task['id']}"
    assert (await crm_client.post(url, headers=co.h("emp"), json={"repo_id": 1})).status_code == 403
    assert (
        await crm_client.post(url, headers=co.h("emp2"), json={"repo_id": 1})
    ).status_code == 404
    assert (
        await crm_client.post(url, headers=co.h("lead"), json={"repo_id": 1})
    ).status_code == 200
    await _send(session)
    assert len(gh.issues) == 1
    mine = select(Task.id).where(Task.workspace_id == co.workspace_id)
    assert (await session.execute(mine)).scalar_one()
