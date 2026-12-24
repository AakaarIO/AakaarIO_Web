"""A lasting log of each tracked repository: what GitHub sent, and the issues
ORION opened there. Issues reported in ORION land in the repository's Issues."""

from __future__ import annotations

# ruff: noqa: F811 — fixtures imported from other test modules
import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from tests.integration.test_access_levels import Company, co  # noqa: F401
from tests.integration.test_github_issues import FakeGithub, _bug, _connect, _send, gh  # noqa: F401
from tests.integration.test_github_tracking import G, Remote, _get, _hook, _pull, _push, remote  # noqa: F401

pytestmark = pytest.mark.integration


async def test_every_update_is_kept_in_the_log(
    crm_client: AsyncClient, session: AsyncSession, co: Company, remote: Remote, gh: FakeGithub
) -> None:
    await _connect(crm_client, co)
    (repo,) = (await crm_client.get(f"{G}/repos", headers=co.h("emp"))).json()
    assert repo["can_report"] is True

    # Reported from ORION: the issue is opened in the repository, and the log says so.
    task = await _bug(crm_client, co, title="Checkout button does nothing", priority="urgent")
    await _send(session)
    (issue,) = gh.issues.values()
    assert issue["title"] == "Checkout button does nothing" and "P0 · Urgent priority" in issue["body"]
    listed = (await _get(crm_client, co, "/1/issues"))["items"]  # without waiting for GitHub's webhook
    assert [(i["number"], i["title"], i["task_id"]) for i in listed] == [(issue["number"], "Checkout button does nothing", task["id"])]

    sender = {"sender": {"login": "octocat"}}
    await _hook(crm_client, "push", {**_push("main", "Fix rounding", "Tidy up"), "compare": "https://github.com/acme/shop/compare/a...b", **sender})
    opened = _pull(7, "Faster checkout", "open")
    await _hook(crm_client, "pull_request", {"action": "opened", "pull_request": opened, **sender})
    await _hook(crm_client, "pull_request", {"action": "labeled", "pull_request": opened, **sender})  # not worth a line
    merged = {**opened, "state": "closed", "merged": True, "merged_at": opened["updated_at"], "closed_at": opened["updated_at"]}
    await _hook(crm_client, "pull_request", {"action": "closed", "pull_request": merged, **sender})
    await _hook(crm_client, "create", {"ref_type": "branch", "ref": "7-faster", **sender})
    await _hook(crm_client, "issues", {"action": "closed", "issue": {**issue, "state": "closed"}, **sender})

    log = await _get(crm_client, co, "/1/activity")
    lines = [(e["kind"], e["action"], e["title"]) for e in reversed(log["items"])]
    assert lines == [
        ("orion", "opened", f"#{issue['number']} Checkout button does nothing"),
        ("push", "pushed", "2 commits to main: x"),
        ("pull_request", "opened", "#7 Faster checkout"),
        ("pull_request", "merged", "#7 Faster checkout"),
        ("create", "created", "Branch 7-faster created"),
        ("issues", "closed", f"#{issue['number']} Checkout button does nothing"),
    ]
    assert log["items"][-1]["actor"] == "ORION" and log["items"][0]["actor"] == "octocat"
    assert (await _get(crm_client, co, "/1/activity", kind="pull_request"))["total"] == 2
    assert (await _get(crm_client, co, "/1/activity", kind="branch"))["total"] == 1
    # The task moved with its issue: closed on GitHub, it waits for approval in ORION.
    seen = (await crm_client.get(f"/api/v1/tasks/{task['id']}", headers=co.h("owner"))).json()
    assert seen["stage"] == "review"
