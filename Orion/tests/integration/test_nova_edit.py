"""Nova improves the automation that's on the canvas instead of building it again."""

from __future__ import annotations

import copy
import json
from typing import Any

import pytest
from httpx import AsyncClient

from apps.crm_api.services import automation_steps, nova_edit
from tests.integration.test_nova import (  # noqa: F401
    Company,
    FakeModel,
    N,
    call,
    co,
    co_,
    model,
    say,
)

LONG = "6f9619ff-8b86-d011-b42d-00c04fc964ff"  # steps added by hand have ids like this


def node(ident: str, kind: str, x: int, y: int = 160, **config: Any) -> dict[str, Any]:
    category = (
        "trigger" if kind in automation_steps.TRIGGERS else "logic" if kind in automation_steps.LOGIC else "action"
    )
    return {"id": ident, "type": kind, "title": kind, "category": category, "x": x, "y": y, "configured": True, "config": config}


def edge(a: str, b: str, label: str | None = None) -> dict[str, Any]:
    return {"id": f"{a}-{b}", "source": a, "target": b, "label": label}


OVER_70 = [{"id": "r1", "field": "Lead Score", "operator": "greater_than", "value": "70", "join": "AND"}]


def hot() -> dict[str, Any]:
    """The one in the report: lead created, filter over 70, call them today."""
    return {
        "name": "Hot leads",
        "description": "Calls hot leads",
        "nodes": [
            node("trigger", "Lead Created", 96),
            node("s1", "Filter", 416, conditions=OVER_70),
            node(LONG, "Create Task", 736, taskTitle="Call {{lead.name}}", dueInDays=0, priority="High"),
        ],
        "edges": [edge("trigger", "s1"), edge("s1", LONG)],
    }


def forked() -> dict[str, Any]:
    d = hot()
    d["nodes"][1]["type"] = "Condition"
    d["nodes"].append(node("s3", "Create Task", 736, 360, taskTitle="Later", dueInDays=3))
    d["edges"] = [edge("trigger", "s1"), edge("s1", LONG, "TRUE"), edge("s1", "s3", "FALSE")]
    return d


def do(f: nova_edit.Flow, name: str, **args: Any) -> tuple[dict[str, Any] | None, str]:
    return nova_edit.apply(f, {"name": name, "args": args})


def links(f: nova_edit.Flow) -> set[tuple[str, str, str | None]]:
    return {(e["source"], e["target"], e["label"]) for e in f.edges}


def spread(f: nova_edit.Flow) -> bool:
    """No two steps on top of each other."""
    return all(
        abs(a["x"] - b["x"]) >= 200 or abs(a["y"] - b["y"]) >= 100
        for i, a in enumerate(f.nodes) for b in f.nodes[i + 1 :]
    )  # fmt: skip


def test_a_new_step_goes_in_between_and_the_rest_moves_along() -> None:
    f = nova_edit.Flow(hot())
    shown, said = do(f, "add_step", id="s9", type="Wait / Delay", title="Wait", after="s1", wait_value=1, wait_unit="days")
    assert said == "ok" and shown and shown["did"] == "added"
    assert links(f) == {("trigger", "s1", None), ("s1", "s9", None), ("s9", LONG, None)}
    assert [f.get(i)["x"] for i in ("s9", LONG)] == [736, 1056]  # type: ignore[index]
    assert spread(f) and not automation_steps.problems(f.nodes, f.edges)
    # an id already in the flow isn't a new step: that would write over it
    assert "already" in do(f, "add_step", id="s1", type="Create Task", title="x", after="s9")[1]


def test_changing_a_step_leaves_its_other_settings() -> None:
    f = nova_edit.Flow(hot())
    name = f.called(LONG)
    assert name != LONG and f"{name}: Create Task" in nova_edit.describe(f)
    shown, _ = do(f, "change_step", id=name, due_in_days=2)
    assert shown and shown["did"] == "changed" and shown["id"] == LONG
    assert f.get(LONG)["config"] == {"taskTitle": "Call {{lead.name}}", "dueInDays": 2, "priority": "High"}  # type: ignore[index]
    assert do(f, "change_step", id=name, due_in_days=2) == (None, "It was already like that")


def test_everyone_else_turns_a_filter_into_a_condition() -> None:
    f = nova_edit.Flow(hot())
    do(f, "change_step", id="s1", type="Condition")
    do(f, "add_step", id="s9", type="Create Task", title="Later", after="s1", branch="no", task_title="Later", due_in_days=3)
    assert links(f) == {("trigger", "s1", None), ("s1", LONG, "TRUE"), ("s1", "s9", "FALSE")}
    assert f.get("s1")["config"]["conditions"] == OVER_70  # type: ignore[index]
    assert spread(f) and not automation_steps.problems(f.nodes, f.edges)


def test_removing_and_moving_steps_keeps_the_flow_joined() -> None:
    f = nova_edit.Flow(hot())
    do(f, "remove_step", id="s1")
    assert links(f) == {("trigger", LONG, None)} and f.get(LONG)["x"] == 416  # type: ignore[index]

    f = nova_edit.Flow(forked())
    assert "no side" in do(f, "change_step", id="s1", type="Filter")[1]
    _, said = do(f, "remove_step", id="s1", keep="no")
    assert "1 on the other side" in said and links(f) == {("trigger", "s3", None)}
    assert "needs a trigger" in do(f, "remove_step", id="trigger")[1]

    f = nova_edit.Flow(hot())
    do(f, "add_step", id="s9", type="Wait / Delay", title="Wait", after=f.called(LONG), wait_value=1, wait_unit="days")
    shown, _ = do(f, "change_step", id="s9", after="trigger")
    assert shown and shown["did"] == "moved"
    assert links(f) == {("trigger", "s9", None), ("s9", "s1", None), ("s1", LONG, None)}
    assert spread(f) and not automation_steps.problems(f.nodes, f.edges)
    before = copy.deepcopy((f.nodes, f.edges))
    assert "itself" in do(f, "change_step", id="s9", after="s9", title="Other")[1]
    assert before == (f.nodes, f.edges)  # refused: nothing half done

    f = nova_edit.Flow(forked())  # a condition takes both its sides along
    do(f, "add_step", id="s9", type="Wait / Delay", title="Wait", after="trigger", wait_value=1, wait_unit="days")
    assert ("s9", "s1", None) in links(f) and spread(f)
    assert "itself" in do(f, "change_step", id="s1", after="s3")[1]


def test_no_half_made_steps_are_left_behind() -> None:
    f = nova_edit.Flow(hot())
    assert "needs task_title" in do(f, "add_step", id="s9", type="Create Task", title="x", after="s1")[1]
    assert "can't become" in do(f, "change_step", id="s1", type="Create Task", task_title="x")[1]
    assert len(f.nodes) == 3 and f.get("s1")["type"] == "Filter"  # type: ignore[index]
    # settings another kind of step uses are dropped, and numbers are numbers
    do(f, "add_step", id="s9", type="Wait / Delay", title="Wait", after="s1", wait_value="3", wait_unit="days", task_title="x")
    assert f.get("s9")["config"] == {"delayValue": 3, "delayUnit": "days"}  # type: ignore[index]


def test_addresses_are_not_shown_to_the_model_or_lost() -> None:
    d = hot()
    d["nodes"].append(node("s4", "Send Slack Notification", 1056, url="https://hooks.slack.test/T/SECRET", message="Hot!"))
    d["edges"].append(edge(LONG, "s4"))
    f = nova_edit.Flow(d)
    assert "SECRET" not in nova_edit.describe(f) and "(filled in)" in nova_edit.describe(f)
    do(f, "change_step", id="s4", message="New", url="(filled in)")
    assert f.get("s4")["config"] == {"url": "https://hooks.slack.test/T/SECRET", "message": "New"}  # type: ignore[index]


async def improve(c: AsyncClient, co: Company, text: str, **more: Any) -> list[dict[str, Any]]:
    r = await c.post(f"{N}/build", headers=co.h("admin"), json={"text": text, "current": hot(), **more})
    assert r.status_code == 200, r.text
    return [json.loads(x[6:]) for x in r.text.split("\n\n") if x.startswith("data: ")]


async def test_the_next_request_improves_what_is_there(
    crm_client: AsyncClient, co_: Company, model: FakeModel  # noqa: F811
) -> None:
    model.script = [
        [call("add_step", id="s9", type="Wait / Delay", title="Wait a day", after="s1", wait_value=1, wait_unit="days")],
        say("It now waits a day before the call."),
    ]  # fmt: skip
    got = await improve(crm_client, co_, "Wait a day before that", earlier=["When a lead over 70 arrives, call them"])
    told = model.sent[0]["contents"][0]["parts"][0]["text"]
    assert "Lead Score greater_than '70'" in told and "Call {{lead.name}}" in told  # it reads the flow
    assert "When a lead over 70 arrives" in told and told.endswith("Wait a day before that")
    assert model.offered == {"set_details", "add_step", "change_step", "remove_step"}
    assert [e.get("did") for e in got] == ["added", None]
    old, new = {n["id"]: n for n in hot()["nodes"]}, {n["id"]: n for n in got[0]["nodes"]}
    assert all(new[i]["config"] == old[i]["config"] for i in old) and len(new) == 4
    assert got[-1]["changed"] and got[-1]["note"] == "It now waits a day before the call."
    assert "The flow is now" in model.results()[-1]


async def test_it_can_ask_instead_of_guessing_and_never_replaces_without_a_key(
    crm_client: AsyncClient, co_: Company, model: FakeModel, monkeypatch: pytest.MonkeyPatch  # noqa: F811
) -> None:
    model.script = [say("Which step should be different?")]
    got = await improve(crm_client, co_, "make it better")
    assert got == [{"done": True, "by": "nova", "changed": False, "note": "Which step should be different?"}]
    monkeypatch.setattr(nova_edit.gemini, "configured", lambda: False)
    got = await improve(crm_client, co_, "Wait a day before that")
    assert len(got) == 1 and "isn’t set up" in got[0]["error"]
    r = await crm_client.post(f"{N}/build", headers=co_.h("manager"), json={"text": "anything", "current": hot()})
    assert r.status_code == 403


async def build(c: AsyncClient, co: Company, text: str, **more: Any) -> list[dict[str, Any]]:
    r = await c.post(f"{N}/build", headers=co.h("admin"), json={"text": text, **more})
    assert r.status_code == 200, r.text
    return [json.loads(x[6:]) for x in r.text.split("\n\n") if x.startswith("data: ")]


async def test_building_asks_first_with_answers_to_press_then_builds(
    crm_client: AsyncClient, co_: Company, model: FakeModel  # noqa: F811
) -> None:
    asking = call("ask", questions=[
        {"question": "Who should the email go to?", "options": ["The lead", "The lead's owner", "the lead"]},
        {"question": "When?", "options": ["Only one"]},  # not a choice: dropped
        {"question": "What time each day?", "options": ["9:00 AM", "1:00 PM", "6:00 PM", "8:00 AM", "Noon"]},
    ])  # fmt: skip
    model.script = [[asking]]
    got = await build(crm_client, co_, "Email people every day", ask=True)
    # One call to the model, nothing built, and the questions tidied.
    assert got == [
        {"ask": [
            {"question": "Who should the email go to?", "options": ["The lead", "The lead's owner"]},
            {"question": "What time each day?", "options": ["9:00 AM", "1:00 PM", "6:00 PM", "8:00 AM"]},
        ]},
        {"done": True, "waiting": True},
    ]  # fmt: skip
    assert len(model.sent) == 1 and "ask" in model.offered
    assert "call ask instead" in model.sent[0]["systemInstruction"]["parts"][0]["text"]

    # The answers come back with the request, and it builds.
    model.sent.clear()
    model.script = [
        [call("start", name="Daily email", trigger="Scheduled Trigger", schedule="Every day at 9:00 AM"),
         call("add_step", id="s1", type="Post to Dashboard", title="Tell everyone", after="trigger", card_title="Hello", message="Good morning")],
        say("Every day at 9 it posts a card."),
    ]  # fmt: skip
    got = await build(crm_client, co_, "Email people every day\n\nMore details:\n- What time each day? 9:00 AM", ask=True)
    assert [bool(e.get("node")) for e in got] == [True, True, False] and got[-1]["done"]

    # Asked twice already: the builder stops offering it, and Nova is told to choose.
    model.sent.clear()
    model.script = [[asking], say("I couldn't.")]
    got = await build(crm_client, co_, "Email people every day")
    assert "ask" not in model.offered and "ask" not in got[0]
    assert "Don't ask anything" in model.sent[0]["systemInstruction"]["parts"][0]["text"]
    assert model.results()[0].startswith("There's no such tool")
