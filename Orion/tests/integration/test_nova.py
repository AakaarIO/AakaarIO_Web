"""Nova against a stand-in model that follows a script, and a stand-in GitHub.

What matters is checked from ORION's side: which lookups the model is offered,
what comes back to it for each level, and that nothing is changed or counted
that shouldn't be.
"""

from __future__ import annotations

# ruff: noqa: F811 — fixtures imported from other test modules
import base64
import json
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest
from httpx import AsyncClient, Response
from pydantic import SecretStr
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.calendar_event import CalendarEvent
from apps.crm_api.models.deal import Deal
from apps.crm_api.models.github import GithubConnection
from apps.crm_api.models.lead import Lead
from apps.crm_api.models.nova import NovaUsage
from apps.crm_api.models.pipeline_stage import PipelineStage
from apps.crm_api.models.task import Task
from apps.crm_api.services import nova, nova_models
from apps.crm_api.services.work import today
from shared.config.settings import get_settings
from shared.db.models.workspace import Workspace
from shared.integrations import gemini, github
from tests.integration.test_access_levels import Company, co  # noqa: F401
from tests.integration.test_github_issues import KEY

# Nova opens its own sessions (tests/conftest.py explains `live_db`).
pytestmark = [pytest.mark.integration, pytest.mark.live_db]
N = "/api/v1/nova"


def say(text: str) -> list[dict[str, Any]]:
    return [{"text": text}]


def call(name: str, /, **args: Any) -> dict[str, Any]:
    return {"functionCall": {"id": uuid.uuid4().hex[:6], "name": name, "args": args}}


class FakeModel:
    """Says the next thing in its script, and keeps what it was sent."""

    def __init__(self) -> None:
        self.script: list[list[dict[str, Any]]] = []
        self.sent: list[dict[str, Any]] = []
        self.fail: list[int] = []
        self.models: list[str] = []  # in the order they were called
        self.down: set[str] = set()
        self.cut = 0  # how many of the next answers end without a finish

    def __call__(self, r: httpx.Request) -> Response:
        assert r.headers["x-goog-api-key"] == "test-key" and "key=" not in str(r.url)
        self.models.append(r.url.path.rsplit("/", 1)[-1].split(":")[0])
        if self.models[-1] in self.down:
            return Response(503, text="high demand")
        if self.fail:
            return Response(self.fail.pop(0), text="no")
        self.sent.append(json.loads(r.content))
        parts = self.script.pop(0)
        lines = []
        for i, part in enumerate(parts):
            last = i == len(parts) - 1
            chunk: dict[str, Any] = {"candidates": [{"content": {"role": "model", "parts": [part]}}]}
            if last:
                if self.cut <= 0:
                    chunk["candidates"][0]["finishReason"] = "STOP"
                self.cut -= 1
                chunk["usageMetadata"] = {"promptTokenCount": 100, "candidatesTokenCount": 10}
            lines.append(f"data: {json.dumps(chunk)}\r\n\r\n")
        return Response(200, text="".join(lines))

    @property
    def offered(self) -> set[str]:
        tools = self.sent[0].get("tools") or [{"functionDeclarations": []}]
        return {t["name"] for t in tools[0]["functionDeclarations"]}

    def results(self, turn: int = -1) -> list[Any]:
        last = self.sent[turn]["contents"][-1]
        assert last["role"] == "user"
        return [p["functionResponse"]["response"]["result"] for p in last["parts"]]


@pytest.fixture
def model(monkeypatch: pytest.MonkeyPatch) -> FakeModel:
    fake = FakeModel()
    monkeypatch.setattr(get_settings(), "gemini_api_key", SecretStr("test-key"))
    monkeypatch.setattr(gemini, "RETRY_AFTER", (0.0,))
    gemini._resting.clear()
    monkeypatch.setattr(
        gemini, "client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(fake))
    )
    return fake


@pytest.fixture
async def co_(session: AsyncSession, co: Company) -> Company:
    """The company, with work in it, saved for Nova's own sessions to see."""
    ws, day = co.workspace_id, today()

    def task(title: str, who: str | None, due: int | None, **kw: Any) -> Task:
        return Task(
            workspace_id=ws,
            title=title,
            assigned_to=uuid.UUID(co.ids[who]) if who else None,
            created_by=uuid.UUID(co.ids["owner"]),
            due_date=day + timedelta(days=due) if due is not None else None,
            **kw,
        )

    stage = PipelineStage(workspace_id=ws, name="Proposal", order=1)
    session.add_all([
        task("Emp late", "emp", -3, priority="high"), task("Emp soon", "emp", 2),
        task("Emp2 secret", "emp2", -1), task("Manager own", "manager", 1), stage,
        Lead(workspace_id=ws, first_name="Ravi", last_name="Kumar", score=80, source="web"),
        CalendarEvent(
            workspace_id=ws, title="Demo call", start_at=datetime.now(UTC) + timedelta(hours=2),
            end_at=datetime.now(UTC) + timedelta(hours=3),
        ),
    ])  # fmt: skip
    await session.flush()
    session.add(Deal(workspace_id=ws, name="Big deal", amount=5000, stage_id=stage.id))
    await session.commit()
    return co


async def ask(c: AsyncClient, co: Company, who: str, text: str = "Hi", **kw: Any) -> list[dict]:
    r = await c.post(f"{N}/ask", headers=co.h(who), json={"text": text, **kw})
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("text/event-stream")
    return [json.loads(x[6:]) for x in r.text.split("\n\n") if x.startswith("data: ")]


def words(events: list[dict]) -> str:
    return "".join(e.get("text", "") for e in events)


async def test_it_looks_things_up_then_answers_and_remembers(
    crm_client: AsyncClient, co_: Company, model: FakeModel
) -> None:
    model.script = [
        [{**call("find_tasks", overdue=True), "thoughtSignature": "SIG=="}, call("calendar")],
        [{"text": "**Emp late** is "}, {"text": "3 days late."}],
    ]
    got = await ask(crm_client, co_, "owner", "What is late?", page="Tasks")
    assert got[1] == {"doing": ["Looking at tasks", "Looking at the calendar"]}
    assert words(got) == "**Emp late** is 3 days late."
    assert got[-1]["done"] and {s["href"] for s in got[-1]["sources"]} == {"/tasks", "/calendar"}

    tasks, calendar = model.results()
    assert [(t["title"], t["days_overdue"]) for t in tasks["tasks"]] == [("Emp late", 3), ("Emp2 secret", 1)]  # fmt: skip
    assert calendar["events"][0]["title"] == "Demo call"
    # the model's own message goes back exactly as it came, signature included
    assert model.sent[1]["contents"][1]["parts"][0]["thoughtSignature"] == "SIG=="

    chat = got[0]["chat_id"]
    model.script = [say("Emp.")]
    await ask(crm_client, co_, "owner", "Who has it?", chat_id=chat)
    assert [x["role"] for x in model.sent[-1]["contents"]] == ["user", "model", "user"]
    saved = (await crm_client.get(f"{N}/chats/{chat}", headers=co_.h("owner"))).json()
    assert [m["role"] for m in saved["messages"]] == ["user", "nova", "user", "nova"]
    assert saved["title"] == "What is late?"


@pytest.mark.parametrize(
    ("who", "titles"),
    [
        ("owner", {"Emp late", "Emp soon", "Emp2 secret", "Manager own"}),
        ("manager", {"Emp late", "Emp soon", "Manager own"}),
        ("emp", {"Emp late", "Emp soon"}),
        ("emp2", {"Emp2 secret"}),
    ],
)
async def test_each_person_gets_only_what_they_can_already_see(
    crm_client: AsyncClient, co_: Company, model: FakeModel, who: str, titles: set[str]
) -> None:
    model.script = [[call("find_tasks"), call("team_workload"), call("performance")], say("ok")]
    await ask(crm_client, co_, who)
    tasks, load, perf = model.results()
    assert {t["title"] for t in tasks["tasks"]} == titles
    assert sum(r["open_tasks"] for r in load["people"]) == len(titles)
    if who == "owner":
        assert len(perf["people"]) == 8
    elif who == "manager":
        assert {r["name"] for r in perf["people"]} == {"Manager", "Lead", "Emp"}
    else:
        assert "people" not in perf  # only their own figures


async def test_performance_of_others_stays_hidden(
    crm_client: AsyncClient, co_: Company, model: FakeModel
) -> None:
    model.script = [[call("performance", who="Manager")], say("no")]
    await ask(crm_client, co_, "emp")
    assert "only see their own" in model.results()[0]["error"]
    model.script = [[call("performance", who="Emp2")], say("no")]
    await ask(crm_client, co_, "manager")
    assert "isn't visible" in model.results()[0]["error"]


async def test_it_is_never_offered_the_vault_or_github_when_not_connected(
    crm_client: AsyncClient, co_: Company, model: FakeModel
) -> None:
    model.script = [[call("open_vault"), call("github_read", path=".")], say("I can't.")]
    await ask(crm_client, co_, "owner")
    assert not any("vault" in t or "github" in t for t in model.offered)
    assert all(r == {"error": "There's no such lookup"} for r in model.results())


async def test_a_task_is_only_drafted(
    crm_client: AsyncClient, session: AsyncSession, co_: Company, model: FakeModel
) -> None:
    due = (today() + timedelta(days=2)).isoformat()
    model.script = [
        [call("draft_task", title="Call Ravi", assignee="Emp", due=due, priority="high")],
        say("The draft is ready."),
    ]
    got = await ask(crm_client, co_, "manager")
    (draft,) = got[-1]["drafts"]
    assert (draft["title"], draft["assigned_to"], draft["due_date"]) == ("Call Ravi", co_.ids["emp"], due)  # fmt: skip
    n = select(func.count()).select_from(Task).where(Task.workspace_id == co_.workspace_id)
    assert (await session.execute(n)).scalar_one() == 4  # nothing new
    # what the button sends is accepted as it is
    body = {k: v for k, v in draft.items() if k != "assignee"}
    r = await crm_client.post("/api/v1/tasks", headers=co_.h("manager"), json=body)
    assert r.status_code == 201, r.text

    model.script = [[call("draft_task", title="Do my work", assignee="Manager")], say("I can't.")]
    got = await ask(crm_client, co_, "emp")
    assert got[-1]["drafts"] == [] and "can't give work" in model.results()[0]["error"]


async def test_conversations_are_private_even_from_the_owner(
    crm_client: AsyncClient, co_: Company, model: FakeModel
) -> None:
    model.script = [say("Hello")]
    chat = (await ask(crm_client, co_, "emp"))[0]["chat_id"]
    for who, code in (("emp", 200), ("owner", 404)):
        r = await crm_client.get(f"{N}/chats/{chat}", headers=co_.h(who))
        assert r.status_code == code, who
    assert (await crm_client.get(f"{N}/chats", headers=co_.h("owner"))).json() == []
    body = {"text": "hi", "chat_id": chat}
    r = await crm_client.post(f"{N}/ask", headers=co_.h("owner"), json=body)
    assert r.status_code == 404
    r = await crm_client.delete(f"{N}/chats/{chat}", headers=co_.h("owner"))
    assert r.status_code == 404
    r = await crm_client.delete(f"{N}/chats/{chat}", headers=co_.h("emp"))
    assert r.status_code == 204


async def test_the_month_s_allowance(
    crm_client: AsyncClient, session: AsyncSession, co_: Company, model: FakeModel
) -> None:
    ws = await session.get(Workspace, co_.workspace_id)
    assert ws is not None
    ws.plan, ws.entitlements = "orion_basic", {"plan": "orion_basic", "nova_queries": 2}
    await session.commit()
    model.script = [say("one"), say("two")]
    await ask(crm_client, co_, "emp")
    # an answer that never came isn't counted
    model.fail = [400]
    assert (await ask(crm_client, co_, "emp"))[-1]["error"]
    await ask(crm_client, co_, "owner")
    r = await crm_client.post(f"{N}/ask", headers=co_.h("owner"), json={"text": "more"})
    assert r.status_code == 409 and "2 Nova questions" in r.json()["detail"]
    got = (await crm_client.get(N, headers=co_.h("emp"))).json()
    assert (got["used"], got["limit"], got["ready"]) == (2, 2, True)
    usage = (
        await session.execute(select(NovaUsage).where(NovaUsage.workspace_id == co_.workspace_id))
    ).scalar_one()
    assert (usage.tokens_in, usage.tokens_out) == (200, 20)


async def test_a_busy_model_is_tried_again_and_a_bad_key_is_explained(
    crm_client: AsyncClient, co_: Company, model: FakeModel
) -> None:
    model.fail, model.script = [503, 429], [say("Here.")]
    assert words(await ask(crm_client, co_, "emp")) == "Here."
    model.fail = [403]
    assert "key" in (await ask(crm_client, co_, "emp"))[-1]["error"]


async def test_it_stops_looking_and_answers(
    crm_client: AsyncClient, co_: Company, model: FakeModel
) -> None:
    model.script = [[call("find_tasks", text=str(i))] for i in range(6)] + [say("Done.")]
    assert words(await ask(crm_client, co_, "owner")) == "Done."
    assert model.sent[-1]["toolConfig"]["functionCallingConfig"]["mode"] == "NONE"


async def test_without_a_key_it_says_so(crm_client: AsyncClient, co_: Company) -> None:
    assert (await crm_client.get(N, headers=co_.h("emp"))).json()["ready"] is False
    r = await crm_client.post(f"{N}/ask", headers=co_.h("emp"), json={"text": "hi"})
    assert r.status_code == 409 and "isn't set up" in r.json()["detail"]
    assert (await crm_client.get(N)).status_code == 401


# ── GitHub ────────────────────────────────────────────────────────────────
class FakeRepo:
    def __init__(self) -> None:
        self.calls: list[httpx.Request] = []

    def __call__(self, r: httpx.Request) -> Response:
        self.calls.append(r)
        path, now = r.url.path, datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
        web = "https://github.com/acme/shop"
        if path.endswith("/access_tokens"):
            return Response(201, json={"token": "app-token"})
        if path == "/repos/acme/shop/commits":
            row = {"commit": {"message": "Fix cart\n\nlong", "author": {"name": "Ann", "date": now}}, "author": None, "html_url": f"{web}/commit/1"}  # fmt: skip
            return Response(200, json=[row])
        if path == "/repos/acme/shop/pulls":
            base = {"title": "Cart", "user": {"login": "ann"}, "html_url": f"{web}/pull/2", "created_at": now}  # fmt: skip
            return Response(200, json=[
                {**base, "number": 2, "state": "closed", "merged_at": now},
                {**base, "number": 3, "state": "closed", "merged_at": "2020-01-01T00:00:00Z"},
                {**base, "number": 4, "state": "open", "merged_at": None},
            ])  # fmt: skip
        if path == "/search/code":
            return Response(200, json={"items": [
                {"path": "src/cart.py", "html_url": f"{web}/blob/x/src/cart.py", "repository": {"full_name": "acme/shop"}, "text_matches": [{"fragment": "def cart():"}]},
                {"path": "x.py", "html_url": "https://github.com/acme/private/x", "repository": {"full_name": "acme/private"}},
            ]})  # fmt: skip
        if path == "/repos/acme/shop/contents/src/cart.py":
            return Response(200, json={"type": "file", "encoding": "base64", "content": base64.b64encode(b"def cart(): ...").decode(), "html_url": f"{web}/blob/x/src/cart.py"})  # fmt: skip
        if path.endswith("/projectsV2/7/fields"):
            return Response(200, json=[{"id": 1, "name": "Title"}, {"id": 2, "name": "Status"}])
        if path.endswith("/projectsV2/7/items"):
            assert r.url.params["fields"] == "1,2"
            done = {"name": "Status", "value": {"name": {"raw": "Done"}}}
            return Response(200, json=[
                {"content_type": "Issue", "content": {"title": "Ours", "html_url": f"{web}/issues/1"}, "fields": [done]},
                {"content_type": "Issue", "content": {"title": "Hidden", "html_url": "https://github.com/acme/private/issues/1"}, "fields": []},
                {"content_type": "DraftIssue", "content": {"title": "Idea"}, "fields": []},
            ])  # fmt: skip
        return Response(404, json={})


@pytest.fixture
async def repo(
    session: AsyncSession, co_: Company, monkeypatch: pytest.MonkeyPatch
) -> FakeRepo:
    fake, s = FakeRepo(), get_settings()
    for name, value in {
        "github_app_slug": "orion-crm",
        "github_client_id": "Iv1.x",
        "github_client_secret": SecretStr("s"),
        "github_private_key": SecretStr(KEY.decode()),
    }.items():
        monkeypatch.setattr(s, name, value)
    monkeypatch.setattr(
        github, "client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(fake))
    )
    github._tokens.clear()
    session.add(
        GithubConnection(
            workspace_id=co_.workspace_id,
            installation_id=11,
            account="acme",
            account_type="Organization",
            available=[
                {"id": 1, "name": "acme/shop", "private": True},
                {"id": 2, "name": "acme/private", "private": True},
            ],
            chosen=[{"id": 1, "board": 7, "board_title": "Bugs"}],
            readable=[1],
        )
    )
    await session.commit()
    return fake


async def test_it_reads_the_repository_an_admin_opened(
    crm_client: AsyncClient, co_: Company, model: FakeModel, repo: FakeRepo
) -> None:
    model.script = [
        [
            call("github_activity"),
            call("github_search_code", text='cart" repo:acme/private'),
            call("github_read", path="src/cart.py", repo="shop"),
            call("github_board"),
        ],
        say("Cart was fixed."),
    ]
    got = await ask(crm_client, co_, "emp")
    activity, code, file, board = model.results()
    assert activity["commits"][0]["message"] == "Fix cart"
    assert [p["number"] for p in activity["merged_pull_requests"]] == [2]
    assert [p["number"] for p in activity["open_pull_requests"]] == [4]
    search = next(r for r in repo.calls if r.url.path == "/search/code")
    assert search.url.params["q"] == '"cart  repo:acme/private" repo:acme/shop'
    assert [m["path"] for m in code["matches"]] == ["src/cart.py"]
    assert file["text"] == "def cart(): ..."
    cards = board["boards"][0]["cards"]
    assert [(x["title"], x["status"]) for x in cards] == [("Ours", "Done"), ("Idea", None)]
    assert "https://github.com/acme/shop" in {s["href"] for s in got[-1]["sources"]}


async def test_other_repositories_secrets_and_tricks_are_refused(
    crm_client: AsyncClient, co_: Company, model: FakeModel, repo: FakeRepo
) -> None:
    model.script = [
        [
            call("github_read", repo="acme/private", path="a.py"),
            call("github_read", path="../private/contents/a.py"),
            call("github_read", path="config/.env"),
            call("github_read", path="deploy/server.pem"),
        ],
        say("I can't open those."),
    ]
    await ask(crm_client, co_, "owner")
    assert all("error" in r for r in model.results())
    assert not [r for r in repo.calls if "contents" in r.url.path]


async def test_only_an_admin_chooses_what_nova_reads(
    crm_client: AsyncClient, co_: Company, repo: FakeRepo, model: FakeModel
) -> None:
    body = {"repositories": [], "readable": [2]}
    url = "/api/v1/github/repositories"
    assert (await crm_client.put(url, headers=co_.h("manager"), json=body)).status_code == 403
    r = await crm_client.put(url, headers=co_.h("admin"), json={**body, "readable": [99]})
    assert r.status_code == 422
    r = await crm_client.put(url, headers=co_.h("admin"), json=body)
    assert r.status_code == 200 and r.json()["readable"] == [2]
    got = (await crm_client.get(N, headers=co_.h("emp"))).json()
    assert got["repositories"] == ["acme/private"]
    r = await crm_client.put(url, headers=co_.h("admin"), json={"repositories": []})
    assert r.json()["readable"] == [2]  # left out: unchanged


# ── building automations ──────────────────────────────────────────────────
async def build(c: AsyncClient, co: Company, who: str = "admin", text: str = "Call hot leads") -> list[dict]:
    r = await c.post(f"{N}/build", headers=co.h(who), json={"text": text})
    assert r.status_code == 200, r.text
    return [json.loads(x[6:]) for x in r.text.split("\n\n") if x.startswith("data: ")]


async def test_nova_builds_step_by_step_and_puts_mistakes_right(
    crm_client: AsyncClient, co_: Company, model: FakeModel
) -> None:
    score = [{"field": "Lead Score", "operator": "greater_than", "value": "70"}]
    model.script = [
        [
            call("start", name="Hot leads", trigger="Lead Created"),
            call("add_step", id="s1", type="Condition", title="Strong?", after="trigger", conditions=score),
            call("add_step", id="s2", type="Create Task", title="Call", after="s1", branch="yes"),
            call("add_step", id="s3", type="Send WhatsApp", title="Text", after="s1", branch="no"),
        ],
        [call("add_step", id="s2", type="Create Task", title="Call", after="s1", branch="yes", task_title="Call {{lead.name}}", assignee="Emp")],
        say("Strong leads get a call. WhatsApp isn't available."),
    ]  # fmt: skip
    got = await build(crm_client, co_)
    nodes = {e["node"]["id"]: e["node"] for e in got if "node" in e}
    edges = {e["edge"]["id"]: e["edge"] for e in got if e.get("edge")}
    assert [n["type"] for n in nodes.values()] == ["Lead Created", "Condition", "Create Task"]
    assert nodes["s2"]["config"] == {"taskTitle": "Call {{lead.name}}", "assignee": "Emp"}
    assert edges["s1-s2"]["label"] == "TRUE" and got[-1]["by"] == "nova" and "WhatsApp" in got[-1]["note"]
    last = model.sent[1]["contents"][-1]["parts"][-1]["functionResponse"]["response"]["result"]
    assert "Put these right" in last and "isn't filled in" in last
    # what it built can be activated as it is
    doc = {"automations": [{"id": "a", "name": got[0]["name"], "status": "Active", "nodes": list(nodes.values()), "edges": list(edges.values())}]}  # fmt: skip
    r = await crm_client.put("/api/v1/automation-store", headers=co_.h("admin"), json={"document": doc, "version": 0})
    assert r.status_code == 200, r.text


async def test_without_a_key_a_ready_made_one_is_used_and_said_to_be(
    crm_client: AsyncClient, co_: Company
) -> None:
    got = await build(crm_client, co_, text="When a deal is won start onboarding the customer")
    assert got[0]["name"] == "Start onboarding when a deal is won" and got[-1]["by"] == "ready-made"
    assert "isn’t set up" in got[-1]["note"]
    r = await crm_client.post(f"{N}/build", headers=co_.h("manager"), json={"text": "anything at all"})
    assert r.status_code == 403
    assert (await crm_client.get(N, headers=co_.h("emp"))).json()["used"] == 0


async def test_every_ready_made_automation_can_run(crm_client: AsyncClient, co_: Company) -> None:
    from apps.crm_api.services import automation_steps

    rows = (await crm_client.get("/api/v1/automations/recipes", headers=co_.h("manager"))).json()
    assert len(rows) == 10
    for r in rows:
        left = [p["message"] for p in automation_steps.problems(r["nodes"], r["edges"])]
        left = [m for m in left if "set up on this server" not in m]
        assert left == ([] if r["id"] != "deal-slack" else ["“Send Slack Notification” isn't filled in"]), r["id"]
        spots = [(n["x"], n["y"]) for n in r["nodes"]]
        assert len(set(spots)) == len(spots), r["id"]


# ── the right model for the work ──────────────────────────────────────────
@pytest.mark.parametrize(
    ("question", "job"),
    [
        ("What is late, and who has it?", "quick"), ("Find Ravi's phone number", "quick"),
        ("What meetings are there this week?", "quick"), ("Create a task to call Ravi", "quick"),
        ("Brief me for today", "analysis"), ("Who is behind, and on what?", "analysis"),
        ("What should I work on first today?", "analysis"), ("How is each session going?", "analysis"),
        ("What needs my attention today?", "analysis"), ("Why did we lose the Globex deal?", "analysis"),
        ("What changed in the repo this week?", "code"), ("Write release notes from the merged pull requests", "code"),
        ("Where in the code is the cart total worked out?", "code"),
    ],
)  # fmt: skip
def test_each_question_goes_to_the_right_kind_of_work(question: str, job: str) -> None:
    assert nova_models.job_for(question, has_code=True) == job
    assert nova_models.job_for(question, has_code=False) != "code"


async def test_a_small_model_gathers_and_a_larger_one_judges(
    crm_client: AsyncClient, session: AsyncSession, co_: Company, model: FakeModel
) -> None:
    model.script = [[call("team_workload")], say("Emp is behind.")]
    await ask(crm_client, co_, "owner", "Who is behind, and what should we do first?")
    assert model.models == ["gemini-3.5-flash-lite", "gemini-3.6-flash"]
    assert model.sent[1]["generationConfig"]["thinkingConfig"] == {"thinkingLevel": "LOW"}
    model.models.clear()
    model.script = [[call("find_tasks")], say("Two.")]
    await ask(crm_client, co_, "owner", "List my tasks")
    assert model.models == ["gemini-3.5-flash-lite"] * 2

    # the larger one is overloaded: the next takes over, and it's left alone for a while
    model.models.clear()
    model.down = {"gemini-3.6-flash"}
    model.script = [[call("team_workload")], say("Emp."), [call("team_workload")], say("Emp.")]
    assert words(await ask(crm_client, co_, "owner", "Why is Emp behind?")) == "Emp."
    await ask(crm_client, co_, "owner", "Why is Emp behind?")
    assert model.models == [
        "gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-4-hydrogen", "gemini-3.5-flash-lite", "gemini-4-hydrogen",
    ]  # fmt: skip

    r = await crm_client.get(f"{N}/usage", headers=co_.h("admin"))
    jobs = {j["job"]: j for j in r.json()["jobs"]}
    assert (jobs["analysis"]["calls"], jobs["analysis"]["failed"], jobs["quick"]["calls"]) == (6, 1, 2)
    assert jobs["analysis"]["model"] == "gemini-3.6-flash" and jobs["analysis"]["tokens"] == 660
    assert (await crm_client.get(f"{N}/usage", headers=co_.h("manager"))).status_code == 403


async def test_a_model_can_be_changed_without_a_release(
    crm_client: AsyncClient, co_: Company, model: FakeModel, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(get_settings(), "nova_models", {"quick.gather": ["gemini-x"]})
    model.script = [say("Hi")]
    await ask(crm_client, co_, "emp", "Hello")
    assert model.models == ["gemini-x"]


async def test_the_nova_step_in_an_automation_counts_as_a_question(
    session: AsyncSession, co_: Company, model: FakeModel
) -> None:
    ws = await session.get(Workspace, co_.workspace_id)
    assert ws is not None
    ws.plan, ws.entitlements = "orion_pro", {"plan": "orion_pro", "nova_queries": 1}
    await session.commit()
    model.script = [say("Dear Ravi")]
    assert await nova.writes(co_.workspace_id, "A short hello", "lead.name: Ravi") == "Dear Ravi"
    with pytest.raises(gemini.ModelError, match="used up"):
        await nova.writes(co_.workspace_id, "Another", "")


async def test_an_answer_cut_off_midway_is_carried_on(
    crm_client: AsyncClient, co_: Company, model: FakeModel
) -> None:
    model.cut, model.script = 1, [say("**Emp** has "), say("two late tasks.")]
    assert words(await ask(crm_client, co_, "owner", "List late tasks")) == "**Emp** has two late tasks."
    assert "cut off" in model.sent[1]["contents"][-1]["parts"][0]["text"]


async def test_a_build_cut_off_midway_is_finished(
    crm_client: AsyncClient, co_: Company, model: FakeModel
) -> None:
    score = [{"field": "Lead Score", "operator": "greater_than", "value": "70"}]
    task = {"type": "Create Task", "task_title": "Call", "after": "s1"}
    model.cut, model.script = 1, [
        [
            call("start", name="Hot", trigger="Lead Created"),
            call("add_step", id="s1", type="Condition", title="Hot?", after="trigger", conditions=score),
            call("add_step", id="s2", title="Today", branch="yes", **task),
        ],
        [call("add_step", id="s3", title="Later", branch="no", **task)],
        say("Both sides get a task."),
    ]  # fmt: skip
    got = await build(crm_client, co_, text="Hot leads today, everyone else later")
    assert [e["node"]["id"] for e in got if "node" in e] == ["trigger", "s1", "s2", "s3"]
    told = model.sent[1]["contents"][-1]["parts"][-1]["functionResponse"]["response"]["result"]
    assert "cut off" in told and "[no: nothing]" in told and "everyone else later" in told
