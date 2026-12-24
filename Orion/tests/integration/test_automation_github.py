"""Automations and GitHub: a pull request, issue or push in a chosen repository
starts them, and a step opens a GitHub issue (an ORION task kept in step with it).

GitHub is the stand-in from test_github_issues.py; webhooks are signed as GitHub signs them.
"""

from __future__ import annotations

# ruff: noqa: F811 — fixtures imported from other test modules
from collections.abc import AsyncIterator
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.github import GithubLink
from apps.crm_api.models.task import Task
from shared.db.models.workspace import Workspace
from shared.db.session import get_sessionmaker
from tests.integration.test_access_levels import Company, co  # noqa: F401
from tests.integration.test_automations import A, flow, node, ready, runs, save, work  # noqa: F401
from tests.integration.test_github_issues import FakeGithub, _connect, _send, gh  # noqa: F401
from tests.integration.test_github_tracking import _hook, _pull, _push

pytestmark = [pytest.mark.integration, pytest.mark.live_db]


@pytest.fixture(autouse=True)
async def _forget_the_company(co: Company, session: AsyncSession) -> AsyncIterator[None]:
    """These tests commit for real (live_db). Their GitHub connection uses the
    stand-in installation every GitHub test shares, and their sessions are real
    ones, so the company goes when the test ends: later tests must not hear it."""
    yield
    await session.rollback()
    await session.close()
    async with get_sessionmaker()() as db:
        await db.execute(delete(Workspace).where(Workspace.id == co.workspace_id))
        await db.commit()


def review() -> dict[str, Any]:
    return flow(
        node("t", "Pull Request Opened", "trigger"),
        node("k", "Create Task", taskTitle="Review #{{pull.number}}: {{pull.title}}", priority="High",
             message="{{pull.author}} wants {{pull.branch}} merged into {{pull.base}} in {{github.repo}}. {{pull.url}}"),
        node("d", "Post to Dashboard", cardTitle="New pull request", message="#{{pull.number}} {{pull.title}} by {{pull.author}}"),
        name="Review every pull request",
    )  # fmt: skip


async def test_github_events_start_automations_with_their_details(
    crm_client: AsyncClient, session: AsyncSession, ready: Company, gh: FakeGithub
) -> None:
    await _connect(crm_client, ready)
    shipped = flow(
        node("t", "Pull Request Merged", "trigger"),
        node("d", "Post to Dashboard", cardTitle="Shipped", message="{{pull.title}} is in {{pull.base}}"),
        name="Say what shipped",
    )
    pushed = flow(
        node("t", "Commits Pushed", "trigger"),
        node("c", "Condition", "logic", conditions=[{"field": "Commit Branch", "operator": "equals", "value": "main"}]),
        node("d", "Post to Dashboard", cardTitle="Pushed to main", message="{{commit.author}}: {{commit.title}}"),
        node("s", "Stop Workflow", "logic"),
        edges=[("t", "c"), ("c", "d", "TRUE"), ("c", "s", "FALSE")], name="Main changed",
    )  # fmt: skip
    a = review()
    await save(crm_client, ready, a, shipped, pushed)

    opened = _pull(7, "Faster checkout", "open", head={"ref": "7-faster"})
    assert (await _hook(crm_client, "pull_request", {"action": "opened", "pull_request": opened})).status_code == 204
    await work(session)
    (run,) = await runs(crm_client, ready, a)
    assert run["status"] == "Success" and run["triggerRecord"] == "#7 Faster checkout"
    task = (await session.execute(select(Task).where(Task.title == "Review #7: Faster checkout"))).scalar_one()
    assert task.priority == "high"
    assert task.description == "octocat wants 7-faster merged into main in acme/shop. https://github.com/acme/shop/pull/7"
    assert await runs(crm_client, ready, shipped) == []  # opening isn't merging

    merged = {**opened, "state": "closed", "merged": True, "merged_at": opened["updated_at"], "closed_at": opened["updated_at"]}
    await _hook(crm_client, "pull_request", {"action": "closed", "pull_request": merged})
    await _hook(crm_client, "pull_request", {"action": "labeled", "pull_request": merged})  # starts nothing
    await work(session)
    assert [r["status"] for r in await runs(crm_client, ready, shipped)] == ["Success"]
    assert len(await runs(crm_client, ready, a)) == 1

    await _hook(crm_client, "push", _push("main", "Fix rounding", after=f"{1000:040x}"))
    other = _push("feature/x", "Try things", after=f"{2000:040x}")
    other["commits"][0]["id"] = f"{2000:040x}"
    await _hook(crm_client, "push", other)
    await work(session)
    got = sorted((r["steps"][-1]["message"] for r in await runs(crm_client, ready, pushed)))
    assert got == ["Posted “Pushed to main” to the dashboard for owners and admins", "Stopped here"]
    cards = (await crm_client.get(f"{A}/cards", headers=ready.h("admin"))).json()
    assert {c["title"]: c["body"] for c in cards}["Pushed to main"] == "Octo Cat: Fix rounding"

    # A dry run uses the newest pull request.
    test = (await crm_client.post(f"{A}/{a['id']}/test", headers=ready.h("admin"))).json()
    assert test["steps"][1]["message"].startswith("Would create “Review #7: Faster checkout”")


async def test_a_step_opens_a_github_issue_kept_with_its_task(
    crm_client: AsyncClient, session: AsyncSession, ready: Company, gh: FakeGithub
) -> None:
    a = flow(
        node("t", "Scheduled Trigger", "trigger", schedule="Every Monday at 9:00 AM"),
        node("g", "Create GitHub Issue", issueTitle="Weekly check {{today}}", message="Look over the open bugs.",
             repo="acme/shop", assignee="Emp", issueType="Bug", priority="High"),
        name="Weekly GitHub check",
    )  # fmt: skip
    await save(crm_client, ready, a)
    # Not connected yet: the step says so, and nothing is made.
    r = await crm_client.post(f"{A}/{a['id']}/run", headers=ready.h("admin"), json={})
    assert r.status_code == 200, r.text
    await work(session)
    (failed,) = await runs(crm_client, ready, a)
    assert failed["status"] != "Success" and "GitHub isn't connected" in failed["steps"][-1]["message"]

    await _connect(crm_client, ready)
    cat = (await crm_client.get(f"{A}/catalog", headers=ready.h("admin"))).json()
    assert cat["github"] == {"connected": True, "repos": ["acme/shop"]}
    assert {"Pull Request Opened", "Pull Request Merged", "GitHub Issue Opened", "Commits Pushed"} <= set(cat["triggers"])
    test = (await crm_client.post(f"{A}/{a['id']}/test", headers=ready.h("admin"))).json()
    assert test["steps"][1]["message"].startswith("Would open the issue “Weekly check")
    await crm_client.post(f"{A}/{a['id']}/run", headers=ready.h("admin"), json={})
    await work(session)
    done = next(r for r in await runs(crm_client, ready, a) if r["status"] == "Success")
    assert done["steps"][1]["message"].startswith("Opened the issue “Weekly check") and done["steps"][1]["href"].startswith("/tasks?task=")
    task = (await session.execute(select(Task).where(Task.title.like("Weekly check %")))).scalar_one()
    assert (task.kind, task.priority, str(task.assigned_to)) == ("bug", "high", ready.ids["emp"])
    link = (await session.execute(select(GithubLink).where(GithubLink.task_id == task.id))).scalar_one()
    assert link.repo == "acme/shop" and link.status == "pending"
    await _send(session)  # what the GitHub sender does next
    (issue,) = gh.issues.values()
    assert issue["title"] == task.title
