"""Nova improves the automation already on the canvas.

The model is shown the flow as it stands and changes single steps with tools:
add, change, move or remove. Everything it doesn't name stays exactly as it was,
including where the person put it. Each change is passed on with the whole flow,
so the canvas can follow it.

Addresses, headers and request bodies can hold secrets (a Slack address is one),
so the model is told only that they are filled in.
"""

from __future__ import annotations

import copy
import re
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from typing import Any

from apps.crm_api.services import automation_steps as steps
from apps.crm_api.services import nova_build as nb
from apps.crm_api.services import nova_models
from shared.auth_rbac.service import Principal
from shared.integrations import gemini

MAX_NODES = 40
TURNS = 6  # a small change takes two
HIDDEN = "(filled in)"
SECRET = {"url", "body"}
SIDES = {"yes": "TRUE", "no": "FALSE"}
Answer = tuple[dict[str, Any] | None, str]


class Flow(nb.Draft):
    """A workflow being changed. The model calls steps by short names."""

    def __init__(self, current: dict[str, Any]) -> None:
        super().__init__()
        self.name = str(current.get("name") or "")
        self.description = str(current.get("description") or "")
        self.nodes = copy.deepcopy(current["nodes"])
        ids = {n["id"] for n in self.nodes}
        self.edges = [
            e for e in copy.deepcopy(current["edges"]) if e["source"] in ids and e["target"] in ids
        ]
        self.real: dict[str, str] = {}  # what the model calls it -> its id
        self.new: set[str] = set()
        short = {i for i in ids if re.fullmatch(r"\w{1,20}", i)}
        count = 0
        for n in self.nodes:
            name = n["id"]
            if name not in short:
                count += 1
                while f"s{count}" in short:
                    count += 1
                name = f"s{count}"
            self.real[name] = n["id"]

    def step(self, name: Any) -> dict[str, Any] | None:
        return self.get(self.real.get(str(name), ""))

    def called(self, ident: str) -> str:
        return next((k for k, v in self.real.items() if v == ident), ident)

    def trigger(self) -> dict[str, Any] | None:
        return next((n for n in self.nodes if n.get("category") == "trigger"), None)

    def out(self, ident: str) -> list[dict[str, Any]]:
        return [e for e in self.edges if e["source"] == ident]

    def below(self, ident: str) -> set[str]:
        """This step and everything after it."""
        seen: set[str] = set()
        todo = [ident]
        while todo:
            i = todo.pop()
            if i not in seen:
                seen.add(i)
                todo += [e["target"] for e in self.out(i)]
        return seen

    def link(self, source: str, target: str, label: str | None) -> None:
        self.edges.append(
            {"id": f"{source}-{target}", "source": source, "target": target, "label": label}
        )

    def shift(self, ident: str, dx: float, dy: float = 0) -> None:
        moved = self.below(ident)
        for n in self.nodes:
            if n["id"] in moved:
                n["x"], n["y"] = n["x"] + dx, n["y"] + dy

    def take_out(self, node: dict[str, Any], side: str | None = None) -> None:
        """Unhook a step and join what was before it to what comes after."""
        after = self.out(node["id"])
        follow = next((e for e in after if side is None or e.get("label") == side), None)
        before = [e for e in self.edges if e["target"] == node["id"]]
        self.edges = [e for e in self.edges if node["id"] not in (e["source"], e["target"])]
        if not follow:
            return
        for e in before:
            self.link(e["source"], follow["target"], e.get("label"))
        follower = self.get(follow["target"])
        if follower and before:
            self.shift(follower["id"], node["x"] - follower["x"], node["y"] - follower["y"])

    def put_in(self, node: dict[str, Any], before: dict[str, Any], branch: str) -> None:
        """Hook a step in after another. What came next now comes after it."""
        label = None
        if before["type"] == "Condition":
            taken = {e.get("label") for e in self.out(before["id"])}
            free = "FALSE" if "TRUE" in taken and "FALSE" not in taken else "TRUE"
            label = SIDES.get(branch) or free
        nxt = next(
            (e for e in self.out(before["id"]) if label is None or e.get("label") == label), None
        )
        follower = self.get(nxt["target"]) if nxt else None
        # A condition that is moved brings its own two sides along.
        if nxt and follower and not self.out(node["id"]):
            self.edges.remove(nxt)
            node["x"], node["y"] = follower["x"], follower["y"]
            self.shift(follower["id"], nb.GAP_X)
            self.link(
                node["id"], follower["id"], "TRUE" if node["type"] == "Condition" else None
            )
        else:
            x, y = before["x"] + nb.GAP_X, before["y"] + (nb.GAP_Y if label == "FALSE" else 0)
            mine = self.below(node["id"])
            others = [n for n in self.nodes if n["id"] not in mine]
            while any(
                abs(n["x"] - x) < nb.GAP_X / 2 and abs(n["y"] - y) < nb.GAP_Y / 2 for n in others
            ):
                y += nb.GAP_Y
            dx, dy = x - node["x"], y - node["y"]
            if self.get(node["id"]):
                self.shift(node["id"], dx, dy)
            else:
                node["x"], node["y"] = x, y
        self.link(before["id"], node["id"], label)


# ── what the model sees ───────────────────────────────────────────────────
def _settings(node: dict[str, Any]) -> str:
    c = node.get("config") or {}
    said = []
    rules = [r for r in c.get("conditions") or [] if isinstance(r, dict)]
    if rules:
        words = [f"{r.get('field')} {r.get('operator')} {r.get('value')!r}" for r in rules]
        joins = ["", *(f"{r.get('join') or 'AND'} " for r in rules[1:])]
        said.append("conditions: " + " ".join(j + w for j, w in zip(joins, words, strict=True)))
    for theirs, ours in nb.CONFIG.items():
        if c.get(ours) not in (None, ""):
            said.append(f"{theirs}: {HIDDEN if ours in SECRET else repr(str(c[ours])[:1500])}")
    return "; ".join(said) or "no settings"


def describe(f: Flow) -> str:
    """Every step, what it's set to and what it leads to."""
    start = f.trigger()
    joined = f.below(start["id"]) if start else set()
    lines = []
    for n in f.nodes:
        after = f.out(n["id"])
        if n["type"] == "Condition":
            side = {e.get("label"): f.called(e["target"]) for e in after}
            leads = f"yes -> {side.get('TRUE', 'nothing')}, no -> {side.get('FALSE', 'nothing')}"
        else:
            leads = "then " + (", ".join(f.called(e["target"]) for e in after) or "ends")
        loose = "" if n["id"] in joined else " [not connected]"
        lines.append(
            f"- {f.called(n['id'])}: {n['type']} {n.get('title')!r} ({_settings(n)}) {leads}{loose}"
        )
    return "\n".join(lines)


def _tools(stages: list[str]) -> list[dict[str, Any]]:
    start, add = copy.deepcopy(nb.tools(stages))
    change = copy.deepcopy(add)
    start["name"] = "set_details"
    start["description"] = (
        "Change its name, description, trigger or schedule. Give only what changes."
    )
    start["parameters"].pop("required")

    add["description"] = (
        "Add a new step after another. If a step already came next, the new one goes in between. "
        "When a Condition is put in between, what came next is on its yes side."
    )
    given = add["parameters"]["properties"]
    given["id"]["description"] = "A new id, not used in the flow"
    given["after"]["description"] = "id of the step before it"

    change["name"] = "change_step"
    change["description"] = (
        "Change a step that exists. Give its id and only what changes; the rest stays as it is."
    )
    change["parameters"]["required"] = ["id"]
    given = change["parameters"]["properties"]
    given["id"]["description"] = "id of the step"
    given["after"]["description"] = "Only to move it: id of the step it should come after"
    given["conditions"]["description"] = "All of its conditions; these replace the old ones"

    keep = "Only for a Condition: the side that carries on. Steps on the other side are removed"
    remove = {
        "name": "remove_step",
        "description": "Remove a step. What came after it joins what came before.",
        "parameters": {
            "type": "object",
            "required": ["id"],
            "properties": {
                "id": {"type": "string"},
                "keep": {"type": "string", "enum": ["yes", "no", "neither"], "description": keep},
            },
        },
    }
    return [start, add, change, remove]


def _system(people: list[str], stages: list[str], email: str = "") -> str:
    return f"""You improve an automation that already exists in ORION, a CRM, by calling tools. First work out how it flows now, from the trigger to each end, and where the request fits. Then make the changes. You may make all the calls at once.

Rules:
- Change only what the request needs. Every other step, setting and wording stays as it is. Never rebuild what is there.
- "Also" or "then" adds to the flow at the place that makes sense. "Instead" or "change" alters the step that's there with change_step; don't add a second one like it.
- Put a step where it has to happen: a wait goes before what should be late, a check before what it guards.
- Something for "the others" or "otherwise" needs a Condition. If there is a Filter, change its type to Condition: what follows stays on its yes side, and you add the no side.
- If it's a completely different automation, change the trigger, remove every step that no longer fits (a filter on leads means nothing for a deal) and add what is needed.
- If the request is already met, or you can't tell what they want, change nothing and say so or ask one short question.
- If the changes make the description wrong, correct it with set_details. Change the name only if asked, or if it no longer fits.
- {HIDDEN} means a setting has a value you can't see. Leave it out of your calls.
{nb.RULES}
{nb.facts(people, stages, email)}

When the tools answer that it's done, reply with one or two plain sentences: what you changed, and anything the person still has to fill in or that you couldn't do. Call steps by their titles, never by ids. Never say it is active."""


# ── the changes ───────────────────────────────────────────────────────────
def _shown(f: Flow, did: str, node: dict[str, Any], **more: Any) -> dict[str, Any]:
    return {
        "did": did,
        "id": node["id"],
        "title": node.get("title") or node["type"],
        "nodes": copy.deepcopy(f.nodes),
        "edges": copy.deepcopy(f.edges),
        **more,
    }


def _ready(node: dict[str, Any]) -> bool:
    action = steps.ACTIONS.get(node["type"])
    return not action or all(node["config"].get(x) not in (None, "") for x in action.needs)


def _details(f: Flow, args: dict[str, Any]) -> Answer:
    node = f.trigger()
    kind = str(args.get("trigger") or (node["type"] if node else ""))
    if args.get("trigger") and kind not in steps.TRIGGERS:
        return None, "There's no such trigger"
    if not kind:
        return None, "It has no trigger yet. Give one"
    before = copy.deepcopy((f.name, f.description, f.nodes))
    f.name = str(args.get("name") or f.name)[:80]
    f.description = str(args.get("description") or f.description)[:300]
    if not node:
        heads = [n for n in f.nodes if not any(e["target"] == n["id"] for e in f.edges)]
        first = heads[0] if heads else None
        node = {
            "id": "trigger", "type": kind, "category": "trigger", "title": kind,
            "configured": True, "state": "idle", "config": {},
            "x": first["x"] - nb.GAP_X if first else 96, "y": first["y"] if first else 160,
        }  # fmt: skip
        f.nodes.insert(0, node)
        f.real["trigger"] = "trigger"
        if first:
            f.link("trigger", first["id"], None)
    elif kind != node["type"]:
        node |= {"type": kind, "title": kind, "config": {}, "configured": True}
    if kind == "Scheduled Trigger" and steps.schedule_slot(str(args.get("schedule") or ""), datetime.now(UTC)):
        node["config"] = {**(node.get("config") or {}), "schedule": args["schedule"]}
    if before == (f.name, f.description, f.nodes):
        return None, "It was already like that"
    did = "changed" if before[2] != f.nodes else "named"
    return _shown(f, did, node, name=f.name, description=f.description), "ok"


def _move(f: Flow, node: dict[str, Any], args: dict[str, Any]) -> str:
    """Move a step, if it isn't there already. Returns what's wrong."""
    before = f.step(args.get("after"))
    if not before:
        return f"There's no step {args.get('after')!r} to put it after"
    branch = str(args.get("branch") or "").lower()
    here = next((e for e in f.edges if e["target"] == node["id"]), None)
    side = SIDES.get(branch) if before["type"] == "Condition" else None
    if here and here["source"] == before["id"] and side in (None, here.get("label")):
        return ""
    whole = node["type"] == "Condition"
    if before is node or (whole and before["id"] in f.below(node["id"])):
        return "A step can't come after itself"
    if whole:
        f.edges = [e for e in f.edges if e["target"] != node["id"]]
    else:
        f.take_out(node)
    f.put_in(node, before, branch)
    return ""


def _add(f: Flow, name: str, kind: str, args: dict[str, Any], config: dict[str, Any]) -> Answer:
    if not name:
        return None, "Give the step a new id such as s9"
    if len(f.nodes) >= MAX_NODES:
        return None, "That's the most steps one automation can have here"
    before = f.step(args.get("after"))
    if not before:
        return None, f"There's no step {args.get('after')!r} to put it after"
    needs = steps.ACTIONS[kind].needs if kind in steps.ACTIONS else ()
    short = {ours: theirs for theirs, ours in nb.CONFIG.items()}
    # Only the person can know an address; everything else can be given now.
    missing = [short[x] for x in needs if x != "url" and config.get(x) in (None, "")]
    if missing:
        return None, f"Not added: {kind} needs {', '.join(missing)}"
    ident = name
    while f.get(ident):
        ident += "x"
    if kind == "HTTP Request":
        config.setdefault("method", "POST")
    node: dict[str, Any] = {
        "id": ident, "x": 0, "y": 0, "type": kind, "state": "idle", "config": config,
        "category": "logic" if kind in steps.LOGIC else "action",
        "title": str(args.get("title") or kind)[:80],
    }  # fmt: skip
    node["configured"] = _ready(node)
    f.put_in(node, before, str(args.get("branch") or "").lower())
    f.nodes.append(node)
    f.real[name] = ident
    f.new.add(ident)
    return _shown(f, "added", node), "ok"


def _set(f: Flow, name: str, args: dict[str, Any], adding: bool) -> Answer:
    node = f.step(name)
    if adding and node and node["id"] not in f.new:
        return None, f"{name} is a step already. Use change_step, or a new id"
    if not adding and not node:
        return None, f"There's no step {name!r}"
    if node and node.get("category") == "trigger":
        return None, "Use set_details for the trigger"
    kind = str(args.get("type") or (node["type"] if node else ""))
    other = not node or kind != node["type"]
    if other and kind not in steps.LOGIC and kind not in steps.ACTIONS:
        return None, f"{kind} isn't available"
    given = nb.settings(kind, {k: v for k, v in args.items() if v != HIDDEN})
    if not node:
        return _add(f, name, kind, args, given)

    if other and {kind, node["type"]} != {"Condition", "Filter"}:
        return None, f"{name} can't become {kind}. Add that as a new step, and remove {name} if it isn't needed"
    after = f.out(node["id"])
    if other and node["type"] == "Condition" and any(e.get("label") == "FALSE" for e in after):
        return None, "It has a no side. Remove or move those steps first"
    old = copy.deepcopy((f.nodes, f.edges))
    config = dict(node.get("config") or {})
    if other:
        for e in after:
            e["label"] = "TRUE" if kind == "Condition" else None
        node["type"] = kind
    node["config"] = config | given
    if args.get("title"):
        node["title"] = str(args["title"])[:80]
    node["configured"] = _ready(node)
    wrong = _move(f, node, args) if args.get("after") else ""
    if wrong:
        f.nodes, f.edges = old
        return None, wrong
    if old == (f.nodes, f.edges):
        return None, "It was already like that"
    links = {(e["source"], e["target"]) for e in f.edges}
    moved = links != {(e["source"], e["target"]) for e in old[1]}
    return _shown(f, "moved" if moved else "changed", node), "ok"


def _remove(f: Flow, args: dict[str, Any]) -> Answer:
    node = f.step(args.get("id"))
    if not node:
        return None, f"There's no step {args.get('id')!r}"
    if node.get("category") == "trigger":
        return None, "It needs a trigger. Change it with set_details instead"
    gone, side = {node["id"]}, None
    if node["type"] == "Condition":
        side = SIDES.get(str(args.get("keep") or "yes"), "NONE")
        ends = [e["target"] for e in f.out(node["id"]) if e.get("label") == side]
        gone |= f.below(node["id"]) - {i for end in ends for i in f.below(end)}
    f.take_out(node, side)
    f.nodes = [n for n in f.nodes if n["id"] not in gone]
    f.edges = [e for e in f.edges if e["source"] not in gone and e["target"] not in gone]
    f.real = {k: v for k, v in f.real.items() if v not in gone}
    more = len(gone) - 1
    said = f"ok; {more} on the other side went too" if more else "ok"
    return _shown(f, "removed", node), said


def apply(f: Flow, call: dict[str, Any]) -> Answer:
    args, tool = call.get("args") or {}, call.get("name")
    if tool == "set_details":
        return _details(f, args)
    if tool == "remove_step":
        return _remove(f, args)
    if tool in ("add_step", "change_step"):
        name = re.sub(r"\W", "", str(args.get("id") or ""))[:20]
        return _set(f, name, args, tool == "add_step")
    return None, "There's no such tool"


async def improve(
    p: Principal,
    asked: str,
    current: dict[str, Any],
    earlier: list[str],
    used: list[nova_models.Used],
) -> AsyncIterator[dict[str, Any]]:
    """Yields {did, id, title, nodes, edges} per change, then {done, changed, note} or {error}."""
    if not gemini.configured():
        yield {
            "error": "Nova’s AI isn’t set up on this server, so it can’t change an automation "
            "for you. You can still change the steps yourself"
        }
        return
    people, stages = await nb.around(p)
    email = await nb.email_fact(p)
    f = Flow(current)
    known = set(nb.left(f))  # wrong before we began: not Nova's to put right
    told = f"The automation now, {f.name!r} ({f.description or 'no description'}):\n{describe(f)}\n"
    if earlier:
        told += "\nAsked for earlier (what is shown above is what counts):" + "".join(f"\n- {x}" for x in earlier) + "\n"
    told += f"\nThe request now: {asked}"

    def review() -> str:
        return (
            f"Done. The flow is now:\n{describe(f)}\nCheck it against the request: {asked!r}. "
            "If something is missing, in the wrong place, or changed without being asked, put it "
            "right now. If it all matches, reply with your summary."
        )

    note, changed = "", False
    async for event in nb.converse(
        used,
        [{"role": "user", "parts": [{"text": told}]}],
        system=_system(people, stages, email),
        tools=_tools(stages),
        apply=lambda c: apply(f, c),
        wrong=lambda: [m for m in nb.left(f) if m not in known],
        review=review,
        turns=TURNS,
    ):
        if "said" in event:
            note = event["said"]
        else:
            changed = True
            yield event
    if not changed and not note:
        yield {"error": "Nova couldn’t work out what to change. Say which step, and what should be different"}
        return
    yield {"done": True, "by": "nova", "changed": changed, "note": note[:600]}


__all__ = ["Flow", "apply", "describe", "improve"]
