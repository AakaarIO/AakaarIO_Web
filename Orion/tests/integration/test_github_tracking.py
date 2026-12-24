"""Commits, branches, pull requests and issues from the chosen repositories."""

from __future__ import annotations

# ruff: noqa: F811 — fixtures imported from other test modules
import hashlib
import hmac
import json
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from httpx import AsyncClient, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.github import (
    GithubBranch,
    GithubCommit,
    GithubConnection,
    GithubIssueRow,
    GithubPull,
)
from apps.crm_api.services import github_track
from shared.db.models.workspace import Workspace
from shared.integrations import github
from tests.integration.test_access_levels import Company, _person, co  # noqa: F401
from tests.integration.test_github_issues import (  # noqa: F401
    HOOK,
    FakeGithub,
    _bug,
    _connect,
    _send,
    gh,
)

pytestmark = pytest.mark.integration
G, T = "/api/v1/github", "/api/v1/tasks"
NOW = datetime.now(UTC).replace(microsecond=0)


def iso(at: datetime) -> str:
    return at.isoformat().replace("+00:00", "Z")


class Remote:
    """What acme/shop holds, for the catch-up."""

    def __init__(self) -> None:
        self.branches = ["main", "feature/x"]
        self.commits = [
            {
                "sha": f"{n:040x}",
                "html_url": f"https://github.com/acme/shop/commit/{n:040x}",
                "author": {"login": "octocat"},
                "commit": {
                    "message": f"Change {n}\n\nlonger text",
                    "author": {"name": "Octo Cat", "date": iso(NOW - timedelta(hours=n))},
                },
            }
            for n in range(1, 151)  # more than one page
        ]
        self.pulls = [_pull(5, "Faster checkout", "open"), _pull(6, "Old idea", "closed")]
        self.slow = False


def _pull(number: int, title: str, state: str, **over: Any) -> dict[str, Any]:
    return {
        "number": number, "title": title, "state": state, "draft": False,
        "user": {"login": "octocat"}, "head": {"ref": f"branch-{number}"}, "base": {"ref": "main"},
        "html_url": f"https://github.com/acme/shop/pull/{number}", "created_at": iso(NOW),
        "updated_at": iso(NOW), "merged_at": None, "closed_at": None, "body": "", **over,
    }  # fmt: skip


@pytest.fixture
def remote(gh: FakeGithub, monkeypatch: pytest.MonkeyPatch) -> Remote:
    r = Remote()
    caught: list[uuid.UUID] = []

    async def later(workspace_id: uuid.UUID) -> None:
        caught.append(workspace_id)

    monkeypatch.setattr(github_track, "catch_up_soon", later)

    def answer(req: httpx.Request) -> Response:
        path, q = req.url.path, req.url.params
        if r.slow and path.startswith("/repos/acme/shop"):
            return Response(403, headers={"x-ratelimit-remaining": "0"}, json={})
        if path == "/repos/acme/shop":
            return Response(200, json={"default_branch": "main"})
        page, per = int(q.get("page", 1)), int(q.get("per_page", 30))

        def paged(rows: list[Any]) -> Response:
            return Response(200, json=rows[(page - 1) * per : page * per])

        if path == "/repos/acme/shop/branches":
            return paged([{"name": b, "commit": {"sha": "a" * 40}, "protected": b == "main"} for b in r.branches])  # fmt: skip
        if path == "/repos/acme/shop/commits":
            assert q["sha"] == "main" and "since" in q
            return paged(r.commits)
        if path == "/repos/acme/shop/pulls":
            return paged(r.pulls)
        if path == "/repos/acme/shop/issues" and req.method == "GET" and "page" in q:
            pr = {**gh.issues.get(1, {"number": 99, "id": 1, "state": "open", "html_url": "u", "updated_at": iso(NOW)}), "number": 98, "pull_request": {}}  # fmt: skip
            return paged([*gh.issues.values(), pr])
        return gh(req)

    monkeypatch.setattr(
        github, "client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(answer))
    )
    return r


async def _hook(
    c: AsyncClient, event: str, data: dict[str, Any], *, secret: str = HOOK
) -> Response:
    data = {"installation": {"id": 11}, "repository": {"id": 1, "full_name": "acme/shop"}, **data}
    body = json.dumps(data).encode()
    sign = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    h = {"X-Hub-Signature-256": sign, "X-GitHub-Event": event}
    return await c.post(f"{G}/webhook", content=body, headers=h)


def _push(branch: str, *messages: str, after: str = "b" * 40) -> dict[str, Any]:
    return {
        "ref": f"refs/heads/{branch}", "after": after, "deleted": False,
        "commits": [
            {"id": f"{i:040x}", "message": m, "timestamp": iso(NOW), "url": f"https://github.com/acme/shop/commit/{i:040x}",
             "author": {"name": "Octo Cat", "username": "octocat"}}
            for i, m in enumerate(messages, start=1000)
        ],
        "head_commit": {"id": after, "message": "x", "timestamp": iso(NOW), "author": {}},
    }  # fmt: skip


async def _count(session: AsyncSession, model: Any) -> int:
    return (await session.execute(select(func.count()).select_from(model))).scalar_one()


async def _get(c: AsyncClient, co: Company, path: str, who: str = "emp", **params: Any) -> Any:
    r = await c.get(f"{G}/repos{path}", headers=co.h(who), params=params)
    assert r.status_code == 200, r.text
    return r.json()


# ── webhooks ──────────────────────────────────────────────────────────────
async def test_a_push_stores_commits_and_the_branch_once(
    crm_client: AsyncClient, session: AsyncSession, co: Company, remote: Remote
) -> None:
    await _connect(crm_client, co)
    task = await _bug(crm_client, co)
    await _send(session)  # task -> issue #1
    data = _push(
        "1-fix-total",
        f"Fix rounding\n\nFor {task['id']}",
        "Unrelated tidy-up",
        "Handle coupons, closes #1",
    )
    for _ in range(2):  # GitHub redelivers: stored once
        assert (await _hook(crm_client, "push", data)).status_code == 204
    assert await _count(session, GithubCommit) == 3
    got = await _get(crm_client, co, "/1/commits", branch="1-fix-total")
    assert got["total"] == 3
    titles = {c["title"]: c["task_id"] for c in got["items"]}
    assert titles["Fix rounding"] == task["id"]
    assert titles["Handle coupons, closes #1"] == task["id"]
    # the branch is named for issue #1, so every commit on it counts
    assert titles["Unrelated tidy-up"] == task["id"]
    branches = (await _get(crm_client, co, "/1/branches"))["items"]
    assert [(b["name"], b["head_sha"], b["task_id"]) for b in branches] == [
        ("1-fix-total", "b" * 40, task["id"])
    ]
    seen = (await crm_client.get(f"{T}/{task['id']}", headers=co.h("owner"))).json()
    assert {a["kind"] for a in seen["github_activity"]} == {"commit"}
    assert len(seen["github_activity"]) == 3


async def test_bad_signatures_and_other_repositories_store_nothing(
    crm_client: AsyncClient, session: AsyncSession, co: Company, remote: Remote
) -> None:
    await _connect(crm_client, co)
    assert (await _hook(crm_client, "push", _push("main", "x"), secret="wrong")).status_code == 401
    r = await crm_client.post(f"{G}/webhook", content=b"{}", headers={"X-GitHub-Event": "push"})
    assert r.status_code == 401
    other = {"repository": {"id": 2, "full_name": "acme/site"}, **_push("main", "x")}
    assert (await _hook(crm_client, "push", other)).status_code == 204  # not chosen
    wrong = {"installation": {"id": 12}, **_push("main", "x")}
    assert (await _hook(crm_client, "push", wrong)).status_code == 204  # not this workspace
    tag = {**_push("main", "x"), "ref": "refs/tags/v1"}
    assert (await _hook(crm_client, "push", tag)).status_code == 204
    assert await _count(session, GithubCommit) == 0
    assert await _count(session, GithubBranch) == 0


async def test_branches_come_and_go(
    crm_client: AsyncClient, session: AsyncSession, co: Company, remote: Remote
) -> None:
    await _connect(crm_client, co)
    await _hook(crm_client, "create", {"ref": "feature/y", "ref_type": "branch"})
    await _hook(crm_client, "create", {"ref": "v2", "ref_type": "tag"})
    assert [b["name"] for b in (await _get(crm_client, co, "/1/branches"))["items"]] == [
        "feature/y"
    ]
    await _hook(crm_client, "delete", {"ref": "feature/y", "ref_type": "branch"})
    assert (await _get(crm_client, co, "/1/branches"))["items"] == []
    gone = (await _get(crm_client, co, "/1/branches", deleted=True))["items"]
    assert [(b["name"], b["deleted"]) for b in gone] == [("feature/y", True)]
    await _hook(crm_client, "push", _push("feature/y", "back"))  # pushed again: it's back
    assert [b["name"] for b in (await _get(crm_client, co, "/1/branches"))["items"]] == [
        "feature/y"
    ]
    await _hook(crm_client, "push", {**_push("feature/y"), "deleted": True})
    assert (await _get(crm_client, co, "/1/branches"))["items"] == []


async def test_pull_requests_open_merge_and_stay_in_order(
    crm_client: AsyncClient, session: AsyncSession, co: Company, remote: Remote
) -> None:
    await _connect(crm_client, co)
    task = await _bug(crm_client, co)
    await _send(session)
    opened = _pull(7, "Fix totals", "open", head={"ref": "1-fix-total"}, draft=True)
    await _hook(crm_client, "pull_request", {"action": "opened", "pull_request": opened})
    later = iso(NOW + timedelta(minutes=5))
    merged = {**opened, "state": "closed", "draft": False, "merged_at": later, "closed_at": later, "updated_at": later}  # fmt: skip
    await _hook(crm_client, "pull_request", {"action": "closed", "pull_request": merged})
    # the older "ready_for_review" arrives last and changes nothing
    await _hook(crm_client, "pull_request", {"action": "ready_for_review", "pull_request": opened})
    await _hook(crm_client, "pull_request", {"action": "labeled", "pull_request": opened})
    items = (await _get(crm_client, co, "/1/pulls"))["items"]
    assert [(p["number"], p["state"], p["draft"], p["task_id"]) for p in items] == [
        (7, "merged", False, task["id"])
    ]
    assert (await _get(crm_client, co, "/1/pulls", state="open"))["total"] == 0
    assert (await _get(crm_client, co, "/1/pulls", state="merged"))["total"] == 1
    seen = (await crm_client.get(f"{T}/{task['id']}", headers=co.h("owner"))).json()
    assert [(a["kind"], a["ref"], a["state"]) for a in seen["github_activity"]] == [
        ("pull", "#7", "merged")
    ]


async def test_issues_are_kept_and_task_issues_still_move_the_task(
    crm_client: AsyncClient, session: AsyncSession, co: Company, remote: Remote, gh: FakeGithub
) -> None:
    await _connect(crm_client, co)
    task = await _bug(crm_client, co)
    await _send(session)
    other = {
        "number": 2, "id": 902, "title": "Docs typo", "state": "open", "user": {"login": "someone"},
        "html_url": "https://github.com/acme/shop/issues/2", "created_at": iso(NOW),
        "updated_at": iso(NOW), "labels": [], "assignees": [],
    }  # fmt: skip
    await _hook(crm_client, "issues", {"action": "opened", "issue": other})
    labeled = {**other, "labels": [{"name": "docs"}], "assignees": [{"login": "octocat"}], "updated_at": iso(NOW + timedelta(seconds=5))}  # fmt: skip
    await _hook(crm_client, "issues", {"action": "labeled", "issue": labeled})
    await _hook(crm_client, "issues", {"action": "opened", "issue": other})  # stale: ignored
    closed = gh.change(1, state="closed")
    await _hook(
        crm_client, "issues", {"action": "closed", "issue": closed, "sender": {"login": "o"}}
    )
    items = {i["number"]: i for i in (await _get(crm_client, co, "/1/issues"))["items"]}
    assert (items[2]["labels"], items[2]["assignees"], items[2]["task_id"]) == (["docs"], ["octocat"], None)  # fmt: skip
    assert (items[1]["state"], items[1]["task_id"]) == ("closed", task["id"])
    assert (await crm_client.get(f"{T}/{task['id']}", headers=co.h("owner"))).json()["stage"] == "review"  # fmt: skip
    assert [i["number"] for i in (await _get(crm_client, co, "/1/issues", state="open"))["items"]] == [2]  # fmt: skip
    await _hook(crm_client, "issues", {"action": "deleted", "issue": labeled})
    assert (await _get(crm_client, co, "/1/issues"))["total"] == 1


# ── catching up ───────────────────────────────────────────────────────────
async def test_catching_up_fills_in_once_and_notices_deleted_branches(
    crm_client: AsyncClient, session: AsyncSession, co: Company, remote: Remote
) -> None:
    await _connect(crm_client, co)
    await _bug(crm_client, co)
    await _send(session)
    await _hook(crm_client, "create", {"ref": "gone-on-github", "ref_type": "branch"})
    conn = (await session.execute(select(GithubConnection))).scalar_one()
    for _ in range(2):
        await github_track.catch_up(session, conn, 1, "acme/shop")
    assert await _count(session, GithubCommit) == 150
    assert await _count(session, GithubPull) == 2
    assert await _count(session, GithubIssueRow) == 1  # pull requests aren't issues
    repos = await _get(crm_client, co, "")
    assert repos == [{
        "id": 1, "name": "acme/shop", "private": True, "commits": 150, "branches": 2,
        "open_pulls": 1, "open_issues": 1, "can_report": True,
    }]  # fmt: skip
    page = await _get(crm_client, co, "/1/commits", per_page=20, page=2)
    assert (page["total"], len(page["items"]), page["items"][0]["title"]) == (150, 20, "Change 21")
    assert page["items"][0]["branch"] == "main"
    main = next(
        b for b in (await _get(crm_client, co, "/1/branches"))["items"] if b["name"] == "main"
    )
    assert main["protected"] is True
    assert (await _get(crm_client, co, "/1/branches", deleted=True))["total"] == 3


async def test_catching_up_stops_politely_when_github_says_slow_down(
    crm_client: AsyncClient, session: AsyncSession, co: Company, remote: Remote
) -> None:
    await _connect(crm_client, co)
    remote.slow = True
    conn = (await session.execute(select(GithubConnection))).scalar_one()
    with pytest.raises(github.GithubError) as caught:
        await github_track.catch_up(session, conn, 1, "acme/shop")
    assert caught.value.retry


async def test_choosing_repositories_starts_a_catch_up(
    crm_client: AsyncClient, co: Company, remote: Remote, monkeypatch: pytest.MonkeyPatch
) -> None:
    caught: list[uuid.UUID] = []

    async def later(workspace_id: uuid.UUID) -> None:
        caught.append(workspace_id)

    monkeypatch.setattr(github_track, "catch_up_soon", later)
    await _connect(crm_client, co)
    assert caught == [co.workspace_id]


# ── who may read ──────────────────────────────────────────────────────────
async def test_lists_are_for_this_workspace_and_its_chosen_repositories(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,
    remote: Remote,
    other_workspace: Workspace,
) -> None:
    assert (await _get(crm_client, co, "")) == []  # not connected
    assert (await crm_client.get(f"{G}/repos/1/commits", headers=co.h("emp"))).status_code == 404
    await _connect(crm_client, co)
    await _hook(crm_client, "push", _push("main", "hello"))
    for kind in ("commits", "branches", "pulls", "issues"):
        r = await crm_client.get(f"{G}/repos/2/{kind}", headers=co.h("owner"))
        assert r.status_code == 404, kind  # available, but not chosen
    assert (await crm_client.get(f"{G}/repos")).status_code == 401
    r = await crm_client.get(f"{G}/repos/1/pulls", params={"state": "bogus"}, headers=co.h("emp"))
    assert r.status_code == 422
    spy = await _person(session, other_workspace, "spy", 5)
    other = Company({"spy": str(spy.id)}, other_workspace.id, other_workspace.slug)
    assert (await _get(crm_client, other, "", who="spy")) == []
    r = await crm_client.get(f"{G}/repos/1/commits", headers=other.h("spy"))
    assert r.status_code == 404
