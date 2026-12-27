"""Nova builds an automation from a description, one step at a time.

The model doesn't write a workflow: it calls `start` and `add_step`, each call is
checked and passed on at once, so the person watches it being built. When it has
finished, the same check that guards activation runs, and anything wrong goes
back to the model to put right. The result is always a draft.

Without an AI key, the closest ready-made automation is used, and said to be one.
"""

from __future__ import annotations

import re
import uuid
from collections.abc import AsyncIterator, Callable
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select

from apps.crm_api.models.pipeline_stage import PipelineStage
from apps.crm_api.services import automation_steps as steps
from apps.crm_api.services import nova_models
from shared.auth_rbac.service import Principal
from shared.db.models.user import User
from shared.db.session import get_sessionmaker
from shared.integrations import gemini

MAX_NODES = 20
TURNS = 4
GAP_X, GAP_Y = 320, 200
CONFIG = {  # what the model calls a setting -> what the builder calls it
    "task_title": "taskTitle", "assignee": "assignee", "due_in_days": "dueInDays", "priority": "priority",
    "status": "status", "stage": "stage", "to": "to", "subject": "subject", "message": "message",
    "url": "url", "method": "method", "body": "body", "hour": "hour",
    "wait_value": "delayValue", "wait_unit": "delayUnit", "schedule": "schedule",
    "question": "question", "card_title": "cardTitle", "audience": "audience",
    "issue_title": "issueTitle", "repo": "repo", "issue_type": "issueType",
    "tag": "tag", "guidance": "guidance", "send_from": "sendFrom",
}  # fmt: skip

USES = {  # the settings each kind of step reads; anything else the model adds is dropped
    "Condition": {"conditions"}, "Filter": {"conditions"}, "Stop Workflow": set(),
    "Wait / Delay": {"delayValue", "delayUnit"}, "Wait for Approval": {"assignee", "message"},
    "Create Task": {"taskTitle", "assignee", "dueInDays", "priority", "message"},
    "Assign Lead": {"assignee"}, "Update Lead": {"status"}, "Change Deal Stage": {"stage"},
    "Create Calendar Event": {"subject", "dueInDays", "hour", "message"},
    "Send Email": {"to", "subject", "message", "sendFrom"}, "Send Slack Notification": {"url", "message"},
    "HTTP Request": {"url", "method", "body"}, "AI / Nova Action": {"message"},
    "Ask Your Data": {"question"}, "Post to Dashboard": {"cardTitle", "message", "audience"},
    "Create GitHub Issue": {"issueTitle", "repo", "message", "assignee", "issueType", "priority"},
    "Mark Email": {"tag"}, "Draft Email Reply": {"guidance", "message"},
}  # fmt: skip


class Draft:
    """The workflow so far, laid out left to right with branches below."""

    def __init__(self) -> None:
        self.name, self.description = "", ""
        self.nodes: list[dict[str, Any]] = []
        self.edges: list[dict[str, Any]] = []
        self.asks: list[dict[str, Any]] = []  # what Nova asked the person before building
        self.may_ask = False

    def get(self, ident: str) -> dict[str, Any] | None:
        return next((n for n in self.nodes if n["id"] == ident), None)

    def add(
        self, ident: str, kind: str, config: dict[str, Any], *, title: str = "", after: str = "", branch: str = ""
    ) -> dict[str, Any]:
        """Add a step, or correct one already there. Returns what to show."""
        trigger = kind in steps.TRIGGERS
        old = self.get(ident)
        before = self.get(after) if after else (self.nodes[-1] if self.nodes and not trigger and not old else None)
        node = old or {"id": ident or uuid.uuid4().hex[:8], "x": 96, "y": 160}
        node |= {
            "type": kind, "title": title[:80] or kind, "configured": True, "state": "idle", "config": config,
            "category": "trigger" if trigger else "logic" if kind in steps.LOGIC else "action",
        }  # fmt: skip
        out: dict[str, Any] = {"node": node}
        if before and before is not node:
            label = {"yes": "TRUE", "true": "TRUE", "no": "FALSE", "false": "FALSE"}.get(branch.lower())
            if before["type"] != "Condition":
                label = None
            elif label is None:
                used = {e["label"] for e in self.edges if e["source"] == before["id"]}
                label = "FALSE" if "TRUE" in used else "TRUE"
            self.edges = [e for e in self.edges if e["target"] != node["id"]]
            edge = {"id": f"{before['id']}-{node['id']}", "source": before["id"], "target": node["id"], "label": label}
            self.edges.append(edge)
            out["edge"] = edge
            if not old:
                x, y = before["x"] + GAP_X, before["y"] + (GAP_Y if label == "FALSE" else 0)
                while any(abs(n["x"] - x) < GAP_X / 2 and abs(n["y"] - y) < GAP_Y / 2 for n in self.nodes):
                    y += GAP_Y
                node["x"], node["y"] = x, y
        if not old:
            self.nodes.append(node)
        return out


# ── ready-made ────────────────────────────────────────────────────────────
def _when(*rules: tuple[str, str, str]) -> dict[str, Any]:
    return {"conditions": [
        {"id": uuid.uuid4().hex[:8], "field": f, "operator": o, "value": v, "join": "AND"} for f, o, v in rules
    ]}  # fmt: skip


def _task(title: str, days: int, priority: str = "Medium", who: str = "Record owner") -> dict[str, Any]:
    return {"taskTitle": title, "dueInDays": days, "priority": priority, "assignee": who}


BRIEFING = (
    "Give today's briefing: overdue tasks and who has them, who is on leave or hasn't punched in "
    "today, sessions at risk, deals that need attention, and meetings today. Lead with what matters most."
)

# (id, name, what it does, words that suggest it, [(step, settings, branch)])
RECIPES: list[tuple[str, str, str, str, list[tuple[str, dict[str, Any], str]]]] = [
    ("new-lead", "Follow up every new lead", "When a lead is added, its owner gets a task to call within a day.",
     "lead new call follow created contact", [
        ("Lead Created", {}, ""), ("Create Task", _task("Call {{lead.name}}", 1, "High"), "")]),
    ("hot-lead", "Put strong leads first", "Leads scoring over 70 get a call today. The rest get one in three days.",
     "lead score high value hot qualify strong priority", [
        ("Lead Created", {}, ""), ("Condition", _when(("Lead Score", "greater_than", "70")), ""),
        ("Create Task", _task("Call {{lead.name}} today", 0, "High"), "yes"),
        ("Create Task", _task("Get in touch with {{lead.name}}", 3), "no")]),
    ("chase-lead", "Chase leads nobody contacted", "Two days after a lead arrives, if it is still new, its owner is reminded.",
     "lead inactive remind wait days reply chase untouched", [
        ("Lead Created", {}, ""), ("Wait / Delay", {"delayValue": 2, "delayUnit": "days"}, ""),
        ("Filter", _when(("Lead Status", "equals", "NEW")), ""),
        ("Create Task", _task("{{lead.name}} is still waiting for a first call", 0, "High"), "")]),
    ("welcome-email", "Welcome new leads by email", "Emails each new lead, then reminds the owner to call two days later.",
     "email welcome send mail lead greet", [
        ("Lead Created", {}, ""),
        ("Send Email", {"to": "{{lead.email}}", "subject": "Thanks for getting in touch, {{lead.first_name}}",
                        "message": "Hi {{lead.first_name}},\n\nThank you for your interest. We will call you soon.\n"}, ""),
        ("Wait / Delay", {"delayValue": 2, "delayUnit": "days"}, ""),
        ("Create Task", _task("Call {{lead.name}} after the welcome email", 0), "")]),
    ("qualified", "Turn qualified leads into deals", "When a lead becomes qualified, its owner is asked to open a deal.",
     "lead status qualified deal convert changed", [
        ("Lead Status Changed", {}, ""), ("Filter", _when(("Lead Status", "equals", "QUALIFIED")), ""),
        ("Create Task", _task("Open a deal for {{lead.name}}", 1, "High"), "")]),
    ("deal-won", "Start onboarding when a deal is won", "Creates the kickoff task and books a kickoff meeting.",
     "deal won onboarding customer kickoff win closed", [
        ("Deal Won", {}, ""), ("Create Task", _task("Prepare the kickoff for {{deal.name}}", 2, "High"), ""),
        ("Create Calendar Event", {"subject": "Kickoff: {{deal.name}}", "dueInDays": 3, "hour": 11}, "")]),
    ("quiet-deal", "Catch deals going quiet", "A week after a deal is opened, if it is still open, someone checks on it.",
     "deal quiet stuck slow open week check stale", [
        ("Deal Created", {}, ""), ("Wait / Delay", {"delayValue": 7, "delayUnit": "days"}, ""),
        ("Filter", _when(("Deal Status", "equals", "OPEN")), ""),
        ("Create Task", _task("Check on {{deal.name}}: open for a week", 1), "")]),
    ("deal-lost", "Try lost deals again", "Sixty days after a deal is lost, someone is asked to try again.",
     "deal lost nurture again win back", [
        ("Deal Lost", {}, ""), ("Wait / Delay", {"delayValue": 60, "delayUnit": "days"}, ""),
        ("Create Task", _task("Try {{deal.name}} again", 3), "")]),
    ("deal-slack", "Tell Slack when a deal moves", "Posts to your Slack channel each time a deal changes stage.",
     "slack notify deal stage message channel alert tell", [
        ("Deal Stage Changed", {}, ""),
        ("Send Slack Notification", {"url": "", "message": "{{deal.name}} moved to {{deal.stage}} ({{deal.amount}})"}, "")]),
    ("daily-briefing", "Daily briefing on the dashboard",
     "Every weekday at 9, Nova reads the company's data and posts a short briefing to the dashboard for Admins.",
     "daily briefing report dashboard summary admin morning data overview every day", [
        ("Scheduled Trigger", {"schedule": "Every weekday at 9:00 AM"}, ""),
        ("Ask Your Data", {"question": BRIEFING}, ""),
        ("Post to Dashboard", {"cardTitle": "Today's briefing", "message": "{{data.answer}}",
                               "audience": "Owners and Admins"}, "")]),
    ("weekly-sales", "Weekly sales report by email",
     "Every Friday at 5 PM, Nova sums up the week's sales, posts it for Managers and emails it to you.",
     "weekly sales report friday email deals pipeline won lost summary", [
        ("Scheduled Trigger", {"schedule": "Every Friday at 5:00 PM"}, ""),
        ("Ask Your Data", {"question": "Sum up this week's sales: deals won and lost with amounts, the open pipeline by stage, new leads by source, and deals that have gone quiet."}, ""),
        ("Post to Dashboard", {"cardTitle": "This week's sales", "message": "{{data.answer}}",
                               "audience": "Managers and above"}, ""),
        ("Send Email", {"to": "", "subject": "This week's sales", "message": "{{data.answer}}"}, "")]),
    ("weekly-plan", "Plan the week every Monday", "Every Monday at 9, a task to plan the week.",
     "weekly monday schedule every week plan day month report", [
        ("Scheduled Trigger", {"schedule": "Every Monday at 9:00 AM"}, ""),
        ("Create Task", _task("Plan this week’s work", 0, "Medium", ""), "")]),
]  # fmt: skip


def recipe(ident: str) -> Draft:
    _, name, description, _, rows = next(r for r in RECIPES if r[0] == ident)
    d = Draft()
    d.name, d.description = name, description
    after = ""
    for i, (kind, config, branch) in enumerate(rows):
        step = d.add(f"s{i + 1}", kind, dict(config), after=after, branch=branch)["node"]
        if (kind == "Send Slack Notification" and not config["url"]) or (kind == "Send Email" and not config["to"]):
            step["configured"] = False
        if branch != "yes":  # the "no" side hangs off the condition too
            after = step["id"]
    return d


def closest(words: str) -> str:
    asked = set(re.findall(r"[a-z]+", words.lower()))
    asked |= {w[:-1] for w in asked if w.endswith("s")}
    return max(RECIPES, key=lambda r: len(asked & set(r[3].split())))[0]


# ── with the model ────────────────────────────────────────────────────────
def _string(description: str, enum: list[str] | None = None) -> dict[str, Any]:
    return {"type": "string", "description": description, **({"enum": enum} if enum else {})}


ASK = {
    "name": "ask",
    "description": (
        "Ask the person before you build, when something the automation can't work without is missing "
        "and you would have to guess it: who an email or task goes to, what starts it, the time it runs, "
        "what a message should say when they gave no idea of it. Call it alone, in place of start. Never "
        "ask what they already said, what has an obvious default, or about a webhook address or key."
    ),
    "parameters": {"type": "object", "required": ["questions"], "properties": {"questions": {
        "type": "array", "description": "One to three, the most important first", "items": {
            "type": "object", "required": ["question", "options"], "properties": {
                "question": _string("One short, plain question"),
                "options": {"type": "array", "items": {"type": "string"},
                            "description": "Two to four short answers they can press; the one you'd pick first. "
                                           "Real choices only: names from the list of people, real times"}}}}}},
}  # fmt: skip


def questions(args: dict[str, Any]) -> list[dict[str, Any]]:
    """What the model asked, tidied: at most three, each with two to four answers."""
    found = []
    for q in args.get("questions") or []:
        text = " ".join(str(q.get("question") or "").split())[:200] if isinstance(q, dict) else ""
        seen: list[str] = []
        for o in (q.get("options") or []) if text else []:
            o = " ".join(str(o).split())[:80]
            if o and o.lower() not in [x.lower() for x in seen]:
                seen.append(o)
        if text and len(seen) >= 2:
            found.append({"question": text, "options": seen[:4]})
    return found[:3]


def tools(stages: list[str], ask: bool = False) -> list[dict[str, Any]]:
    kinds = [*sorted(steps.LOGIC), *steps.ACTIONS]
    return [
        *([ASK] if ask else []),
        {"name": "start", "description": "Name the automation and choose what starts it. Call this first, once.",
         "parameters": {"type": "object", "required": ["name", "trigger"], "properties": {
            "name": _string("Short name"), "description": _string("One sentence: what it does"),
            "trigger": _string("What starts it", [t for t in steps.TRIGGERS if t != "MCP Server Trigger"]),
            "schedule": _string(
                "Only for Scheduled Trigger, India time. One of these, or the same pattern with another "
                "time or days, such as Every Tue, Thu at 6:30 PM, Every 2 hours, Every month on day 15 at "
                f"9:00 AM: {', '.join(steps.SCHEDULES)}")}}},
        {"name": "add_step", "description": "Add the next step, or correct one by using its id again.",
         "parameters": {"type": "object", "required": ["id", "type", "title", "after"], "properties": {
            "id": _string("Your id for it: s1, s2, …"), "type": _string("Kind of step", kinds),
            "title": _string("A few words, such as Call the lead"),
            "after": _string('id of the step before it; "trigger" for the first'),
            "branch": _string("Only right after a Condition", ["yes", "no"]),
            "conditions": {"type": "array", "description": "Condition and Filter", "items": {
                "type": "object", "required": ["field", "operator", "value"], "properties": {
                    "field": _string("Such as Lead Score, Lead Source, Lead Status, Deal Amount, Deal Stage"),
                    "operator": _string("", ["equals", "not_equals", "greater_than", "less_than", "contains"]),
                    "value": _string("Lead statuses: NEW, CONTACTED, QUALIFIED, DISQUALIFIED. Deal statuses: OPEN, WON, LOST"),
                    "join": _string("With the one before", ["AND", "OR"])}}},
            "wait_value": {"type": "integer"}, "wait_unit": _string("", ["minutes", "hours", "days"]),
            "task_title": _string("Create Task"),
            "assignee": _string('Create Task, Assign Lead: a name from the list, or "Record owner"'),
            "due_in_days": {"type": "integer", "description": "Create Task, Create Calendar Event"},
            "priority": _string("Create Task, Create GitHub Issue: Urgent is P0, High P1, Medium P2, Low P3", ["Urgent", "High", "Medium", "Low"]),
            "status": _string("Update Lead", ["NEW", "CONTACTED", "QUALIFIED", "DISQUALIFIED"]),
            "stage": _string("Change Deal Stage", stages or None),
            "to": _string("Send Email. Usually {{lead.email}}. An address, or the name of someone from the list; several separated by commas"),
            "subject": _string("Send Email, Create Calendar Event"),
            "message": _string("Email or Slack text, task details, or what Nova should write"),
            "hour": {"type": "integer", "description": "Create Calendar Event, 0 to 23"},
            "url": _string("HTTP Request, or the Slack webhook. Only if they gave it; never make one up"),
            "method": _string("HTTP Request", ["GET", "POST", "PUT", "PATCH", "DELETE"]),
            "body": _string("HTTP Request: JSON"),
            "question": _string("Ask Your Data: what to find out from the company's data, in plain words"),
            "card_title": _string("Post to Dashboard: the card's title"),
            "audience": _string("Post to Dashboard: who sees it", list(steps.AUDIENCES)),
            "issue_title": _string("Create GitHub Issue: the issue's title"),
            "repo": _string("Create GitHub Issue: owner/name of the repository, only if they named one"),
            "issue_type": _string("Create GitHub Issue", ["Task", "Bug"]),
            "send_from": _string(
                "Send Email: mailbox sends it from the company's own connected address; orion from ORION's. "
                "Use mailbox when they name the company's address as the sender", ["orion", "mailbox"]),
            "tag": _string("Mark Email: what to mark it as", ["spam", "dummy", "inbox"]),
            "guidance": _string("Draft Email Reply: what Nova's reply should do, in a sentence")}}},
    ]  # fmt: skip


RULES = """- A Condition splits in two with branch yes and no; leave out a side that does nothing. A Filter stops unless it holds. Every other step leads to one next step.
- "A task in 3 days" is one Create Task with due_in_days 3, made now. Use a Wait only when the step itself must happen later, as in "wait two days, then email".
- When they want a sign-off, approval or a person's yes before something is sent or changed, put a Wait for Approval before that step: assignee is who decides (a name from the list; leave it out for any Admin or Owner), message is what they are asked. The run goes on only if they approve.
- "If they don't reply" can't be checked. Use a Wait, then a Filter on Lead Status equals NEW.
- Steps can use values: {{lead.name}}, {{lead.first_name}}, {{lead.email}}, {{lead.company}}, {{lead.source}}, {{lead.score}}, {{deal.name}}, {{deal.amount}}, {{deal.stage}}, {{contact.name}}, {{task.title}}, {{owner.name}}. After an AI / Nova Action, {{nova.text}}. After Ask Your Data, {{data.answer}}. From GitHub triggers: {{github.repo}}, {{pull.number}}, {{pull.title}}, {{pull.author}}, {{pull.branch}}, {{pull.url}}, {{issue.number}}, {{issue.title}}, {{issue.url}}, {{commit.title}}, {{commit.author}}, {{commit.branch}}, {{commit.url}}.
- For a report, summary or briefing about the company (tasks, people, attendance, leave, sessions, sales, calendar), use Ask Your Data with the question, then Post to Dashboard with message {{data.answer}}, and Send Email or Slack if they want it sent.
- Email in the company inbox: start with Email Received. Conditions can use Email From, Email Name, Email Domain, Email Subject, Email Body, Email Words, and Email Tag (what ORION's own check made of it: inbox, spam or dummy). Mark Email sets one aside as spam or dummy, or keeps it (inbox); the mailbox itself is never changed. Draft Email Reply writes a reply that waits for a person to read and send: give guidance for Nova to follow, or message for an exact text. No step sends a reply or deletes mail by itself; if they ask for that, use Draft Email Reply or Mark Email and say so. Values: {{email.from}}, {{email.name}}, {{email.subject}}, {{email.body}}.
- Send Email goes out from ORION's own address unless send_from is mailbox, which sends it from the company's connected mailbox (set up on the Inbox page). If they ask for it to come from the company's address, use send_from mailbox and say the company mailbox must be connected on the Inbox page. Never suggest HTTP Request for sending email.
- A message with no place named ("send a message", "wish everyone", "remind the team") goes to Post to Dashboard: it needs no setup and everyone chosen sees it. Use Send Slack Notification only when they say Slack, and Send Email only when they say email or give an address. Never pick Slack or email for them.
- WhatsApp, in-app notifications and other apps aren't available. Do the rest and say what you left out."""


def facts(people: list[str], stages: list[str], email: str = "") -> str:
    return f"""- People: {", ".join(people) or "nobody yet"}. Someone else's name isn't possible: use "Record owner" and say so at the end.
- Deal stages: {", ".join(stages) or "none yet"}.{chr(10) + "- " + email if email else ""}"""


async def email_fact(p: Principal) -> str:
    """How email can be sent here, so the model neither asks for setup that is
    done nor promises a sender that isn't there."""
    from apps.crm_api.services import mail  # it starts automations, which import the steps

    async with get_sessionmaker()() as db:
        box = await mail.company_box(db, p.workspace_id)
    own = steps.email_ready()
    if box is not None:
        return (
            f"Sending email: the company mailbox {box.address} is connected. Use send_from mailbox for "
            "Send Email so it comes from that address"
            + ("" if own else "; ORION has no address of its own on this server, so every email goes from it")
            + ". It is already set up: never tell them to set up or connect a mailbox."
        )
    if own:
        return (
            "Sending email: it goes out from ORION's own address. No company mailbox is connected; to send "
            "from the company's address they connect one on the Inbox page."
        )
    return (
        "Sending email: nothing can send email here yet. Build the step anyway, and say that an Admin must "
        "connect the company mailbox on the Inbox page before it can be activated."
    )


def _system(people: list[str], stages: list[str], email: str = "", ask: bool = False) -> str:
    first = (
        "If something it can't work without is missing and you would have to guess it, call ask instead, alone, "
        "and build nothing yet. Their answers come back in the next message under \"More details\": then build. "
        if ask else "Don't ask anything: choose sensible values for whatever they left open, and say which you chose. "
    )
    return f"""You build automations in ORION, a CRM, by calling tools. Call start, then add_step for every step in order. You may make all the calls at once. {first}

Rules:
- Build exactly what was asked, with the fewest steps. Don't add steps nobody asked for.
{RULES}
{facts(people, stages, email)}

When the tools answer that it's complete, reply with one or two plain sentences: what it does, and anything the person still has to fill in or that you couldn't do. Never say it is active."""


def settings(kind: str, args: dict[str, Any]) -> dict[str, Any]:
    """What the model gave, as the builder keeps it."""
    config = {CONFIG[k]: v for k, v in args.items() if k in CONFIG and v not in (None, "")}
    rules = [r for r in args.get("conditions") or [] if isinstance(r, dict)][:10]
    if rules:
        config["conditions"] = [
            {"id": uuid.uuid4().hex[:8], "field": str(r.get("field") or ""), "operator": r.get("operator") or "equals",
             "value": str(r.get("value") or ""), "join": r.get("join") or "AND"} for r in rules
        ]  # fmt: skip
    for k in ("dueInDays", "delayValue", "hour"):
        if isinstance(config.get(k), str):  # some models send "3"
            n = re.fullmatch(r"\d{1,5}", config[k].strip())
            config[k] = int(n[0]) if n else None
    return {k: v for k, v in config.items() if v is not None and k in USES.get(kind, set())}


def _apply(d: Draft, call: dict[str, Any]) -> tuple[dict[str, Any] | None, str]:
    args = call.get("args") or {}
    if call.get("name") == "ask" and d.may_ask:
        if d.nodes:
            return None, "You have started building: finish it, and say in your summary what they should check"
        d.asks = questions(args)
        return ({"ask": d.asks}, "asked") if d.asks else (None, "Give each question two to four answers to press")
    if call.get("name") == "start":
        kind = str(args.get("trigger"))
        if kind not in steps.TRIGGERS:
            return None, "There's no such trigger"
        d.name, d.description = str(args.get("name") or "Automation")[:80], str(args.get("description") or "")[:300]
        when = str(args.get("schedule") or "")
        config = {"schedule": when} if steps.schedule_slot(when, datetime.now(UTC)) else {}
        return {"name": d.name, "description": d.description, **d.add("trigger", kind, config)}, "ok"
    if call.get("name") != "add_step":
        return None, "There's no such tool"
    kind, ident = str(args.get("type")), re.sub(r"\W", "", str(args.get("id") or ""))[:20]
    if not d.nodes:
        return None, "Call start first"
    if kind not in steps.LOGIC and kind not in steps.ACTIONS:
        return None, f"{kind} isn't available"
    if not ident or ident == "trigger":
        return None, "Give the step an id such as s1"
    if not d.get(str(args.get("after"))):
        return None, f"There's no step {args.get('after')!r} to put it after"
    if len(d.nodes) >= MAX_NODES:
        return None, "That's the most steps one automation can have here"
    config = settings(kind, args)
    if kind == "HTTP Request":
        config.setdefault("method", "POST")
    shown = d.add(ident, kind, config, title=str(args.get("title") or ""), after=str(args.get("after")), branch=str(args.get("branch") or ""))
    action = steps.ACTIONS.get(kind)
    if action and any(not config.get(x) for x in action.needs):
        shown["node"]["configured"] = False
    return shown, "ok"


def _outline(d: Draft) -> str:
    """The workflow in a line, so the model can check it against what was asked."""

    def walk(ident: str) -> str:
        node = d.get(ident)
        if node is None:
            return ""
        c = node["config"]
        said = "; ".join(f"{r['field']} {r['operator']} {r['value']}" for r in c.get("conditions") or [])
        said = said or ", ".join(f"{k}: {str(v)[:60]}" for k, v in c.items() if k != "conditions")
        here = node["type"] + (f" ({said})" if said else "")
        after = [e for e in d.edges if e["source"] == ident]
        if node["type"] == "Condition":
            sides = {e["label"]: walk(e["target"]) for e in after}
            return f"{here} [yes: {sides.get('TRUE') or 'nothing'}] [no: {sides.get('FALSE') or 'nothing'}]"
        return " then ".join([here, *(walk(e["target"]) for e in after)])

    return walk(d.nodes[0]["id"]) if d.nodes else "nothing"


def left(d: Draft) -> list[str]:
    """What's wrong, without what only a person or the server's owner can fix."""
    found = [p["message"] for p in steps.problems(d.nodes, d.edges)]
    slack = any(n["type"] == "Send Slack Notification" and not n["config"].get("url") for n in d.nodes)
    http = any(n["type"] == "HTTP Request" and not n["config"].get("url") for n in d.nodes)
    return [m for m in found if "set up on this server" not in m and not ((slack or http) and "isn't filled in" in m)]


async def around(p: Principal) -> tuple[list[str], list[str]]:
    """The people and deal stages a step can name."""
    async with get_sessionmaker()() as db:
        people = [n or e for n, e in await db.execute(
            select(User.full_name, User.email).where(User.workspace_id == p.workspace_id, User.is_active.is_(True)).limit(100))]  # fmt: skip
        stages = list((await db.execute(
            select(PipelineStage.name).where(PipelineStage.workspace_id == p.workspace_id, PipelineStage.is_lost.is_(False))
            .order_by(PipelineStage.order))).scalars())  # fmt: skip
    return people, stages


async def converse(
    used: list[nova_models.Used], contents: list[dict[str, Any]], *, system: str, tools: list[dict[str, Any]],
    apply: Callable[[dict[str, Any]], tuple[dict[str, Any] | None, str]],
    wrong: Callable[[], list[str]], review: Callable[[], str], turns: int = TURNS,
) -> AsyncIterator[dict[str, Any]]:  # fmt: skip
    """Let the model work until it and our own check are happy. Yields what `apply` shows, then {said}."""
    note, fixing = "", False
    for turn_no in range(turns):
        turn, answers, said = None, [], ""
        # The small model builds; a larger one is called in only to put things right.
        how = nova_models.step("build.fix" if fixing else "build.first")
        async for piece in gemini.stream(
            models=how.models, system=system, contents=contents, tools=tools,
            may_call=turn_no < turns - 1, temperature=how.temperature, thinking=how.thinking,
            cache_key="nova:build",
        ):  # fmt: skip
            if isinstance(piece, gemini.Turn):
                turn = piece
            elif isinstance(piece, str):
                said += piece
            else:
                shown, answer = apply(piece)
                if shown:
                    yield shown
                answers.append((piece, answer))
        assert turn is not None
        used.append(nova_models.Used("build", turn))
        note = said.strip() or note
        if not answers or any(a == "asked" for _, a in answers):  # nothing to do, or waiting for the person
            break
        bad = wrong()
        fixing = bool(bad)
        cut = "Your message was cut off, so something may be missing. " if turn.cut_off else ""
        result = "Put these right: " + "; ".join(bad) if bad else cut + review()
        contents += [
            {"role": "model", "parts": turn.parts},
            {"role": "user", "parts": [
                {"functionResponse": {**({"id": c["id"]} if c.get("id") else {}), "name": c.get("name", ""),
                                      "response": {"result": a if i < len(answers) - 1 else f"{a}. {result}"}}}
                for i, (c, a) in enumerate(answers)]},
        ]  # fmt: skip
    yield {"said": note}


async def build(
    p: Principal, asked: str, used: list[nova_models.Used], ask: bool = False
) -> AsyncIterator[dict[str, Any]]:
    """Yields {node, edge?, name?} per step, then {done, note, by} or {error}. With
    `ask`, it may yield {ask: [{question, options}]} then {done, waiting} and build nothing."""
    if not gemini.configured():
        d = recipe(closest(asked))
        yield {"name": d.name, "description": d.description, "node": d.nodes[0]}
        for node in d.nodes[1:]:
            yield {"node": node, "edge": next(e for e in d.edges if e["target"] == node["id"])}
        yield {"done": True, "by": "ready-made", "note": f"{d.description} This is the closest ready-made automation: Nova’s AI isn’t set up on this server, so it couldn’t follow your exact words."}
        return
    people, stages = await around(p)
    email = await email_fact(p)
    d, note = Draft(), ""
    d.may_ask = ask

    def review() -> str:
        return (
            f"So far: {_outline(d)}. Compare that with every part of the request: {asked!r}. "
            "If anything is missing or different, add or correct it now. If it all matches, reply with your summary."
        )

    async for event in converse(
        used, [{"role": "user", "parts": [{"text": asked}]}], system=_system(people, stages, email, ask), tools=tools(stages, ask),
        apply=lambda c: _apply(d, c), wrong=lambda: left(d), review=review,
    ):  # fmt: skip
        if "said" in event:
            note = event["said"]
        else:
            yield event
    if d.asks and len(d.nodes) < 2:
        yield {"done": True, "waiting": True}
        return
    if len(d.nodes) < 2:
        yield {"error": note[:400] or "Nova couldn’t turn that into an automation. Say what should start it and what should happen"}
        return
    yield {"done": True, "by": "nova", "note": note[:600] or d.description}


__all__ = [
    "CONFIG", "GAP_X", "GAP_Y", "RECIPES", "RULES", "Draft", "around", "build", "closest", "converse",
    "facts", "left", "questions", "recipe", "settings", "tools",
]  # fmt: skip
