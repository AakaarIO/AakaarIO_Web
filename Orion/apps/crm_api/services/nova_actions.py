"""Changes Nova can make: only after the person reads the plan and presses Run.

While answering, each action Nova calls is checked straight away (the people
exist, the person asking may do it, the name is free) and becomes one step of a
plan. Nothing changes then. The plan is saved with Nova's answer, and the
browser runs it a step at a time (POST /api/v1/nova/messages/{id}/steps/{n}),
opening each page as it goes.

A step runs through the same route a button on that page calls, as the person
who pressed Run, with the same checks. So a plan can never do more than they
could do by hand, whatever the model asked for.

A step may name a team or session made by an earlier step of the same plan:
`team_ref` / `session_ref` then hold its name, and the id is filled in when that
step has run.
"""

from __future__ import annotations

import uuid
from datetime import date, datetime, time, timedelta
from typing import Any

from fastapi import BackgroundTasks, HTTPException
from pydantic import ValidationError
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.calendar_event import CalendarEvent
from apps.crm_api.models.mail import MailMessage
from apps.crm_api.models.task import Task
from apps.crm_api.models.team import SyncRoom, Team, TeamMember
from apps.crm_api.services.nova_tools import (
    Ctx,
    LookupError_,
    Tool,
    _find,
    _like,
    _name,
    _people,
    _s,
)
from apps.crm_api.services.series import MAX_DATES
from apps.crm_api.services.syncup import visible_rooms
from apps.crm_api.services.work import zone_of
from shared.auth_rbac import levels
from shared.auth_rbac.service import Principal
from shared.db.models.user import User

MAX_STEPS = 15
WAITING, RUNNING, DONE, FAILED, SKIPPED = "waiting", "running", "done", "failed", "skipped"


class StepError(Exception):
    """Why a step couldn't be done, in words for the person."""


# ── helpers ───────────────────────────────────────────────────────────────
def _planned(c: Ctx, action: str) -> dict[str, dict[str, Any]]:
    """What earlier steps of this plan will make, by lower-cased name."""
    return {s["args"]["name"].lower(): s for s in c.plan if s["action"] == action}


def _step(c: Ctx, action: str, args: dict[str, Any], summary: str, page: str) -> dict[str, Any]:
    if len(c.plan) >= MAX_STEPS:
        raise LookupError_(f"A plan has at most {MAX_STEPS} steps. Ask the person to split the work")
    step = {"action": action, "args": args, "summary": summary, "page": page, "state": WAITING}
    c.plan.append(step)
    return {
        "step": len(c.plan),
        "will": summary,
        "note": "Not done yet: the person checks the plan and presses Run.",
    }


def _held(c: Ctx) -> None:
    """Once a question is open, nothing else is planned in the same answer."""
    if c.asked and not c.may_default:
        raise LookupError_(
            "Nothing is planned in this answer: ask the person the open questions first"
        )


def _ask_first(c: Ctx, questions: list[str]) -> None:
    """Details that decide the outcome are the person's to give, not Nova's to
    guess. The first time any are missing, the plan waits and Nova asks, once:
    after they reply, whatever is still open takes the default named here."""
    if not questions or c.may_default:
        return
    c.asked.extend(q for q in questions if q not in c.asked)
    raise LookupError_(
        "Not planned yet. Ask the person these in one short numbered message, each with its "
        "default, and say they can reply 'you choose': " + " ".join(questions)
        + " Plan nothing until they answer."
    )


Q_WHO = "Who should do it? (default: nobody yet)"
Q_DUE = "When is it due? (default: no due date)"
Q_PRIORITY = "What priority: P0 urgent, P1 high, P2 medium or P3 low? (default: P2 medium)"
Q_TIME = "What time does it start, and for how long? Or is it all day? (default: all day)"
Q_GUESTS = "Who should be invited? (default: just you)"
Q_UNTIL = "Until which date should it repeat? (default: 4 weeks)"
#: Ready answers the chat offers as buttons under each question.
CHOICES: dict[str, list[str]] = {
    Q_WHO: ["Me", "Nobody yet"],
    Q_DUE: ["Today", "Tomorrow", "This Friday", "Next week", "No due date"],
    Q_PRIORITY: ["P0 urgent", "P1 high", "P2 medium", "P3 low"],
    Q_TIME: ["10:00 for 30 minutes", "15:00 for 1 hour", "All day"],
    Q_GUESTS: ["Just me"],
    Q_UNTIL: ["4 weeks", "8 weeks", "3 months"],
}


def choices(question: str) -> list[str]:
    if question.startswith("Who is the "):
        return ["Just me"]
    return CHOICES.get(question) or (["Nobody yet"] if question.startswith("Who should be in") else [])


MAX_QUESTIONS, MAX_OPTIONS = 3, 4


async def ask_person(c: Ctx, questions: list[dict[str, Any]] | None = None) -> dict[str, Any]:
    """Nova's own questions, shown as buttons to press: which of two teams, yes
    or no, this date or that. The answer comes back as the person's next message."""
    kept = 0
    for q in (questions or [])[:MAX_QUESTIONS]:
        ask = " ".join(str((q or {}).get("question", "")).split())[:200]
        if not ask or ask in c.asked or len(c.asked) >= MAX_QUESTIONS:
            continue
        offered = [" ".join(str(o).split())[:60] for o in (q.get("options") or []) if str(o).strip()]
        c.asked.append(ask)
        c.options[ask] = list(dict.fromkeys(offered))[:MAX_OPTIONS]
        kept += 1
    if not c.asked:
        raise LookupError_("Give one to three questions, each with two to four ready answers")
    return {"asked": kept, "note": "Shown to the person with buttons. Stop here: their answer is their next message."}


NOBODY = {"nobody", "no one", "none", "unassigned"}
NO_DATE = {"none", "no", "no due date", "no date"}
PRIORITY = {"urgent": "P0 · Urgent", "high": "P1 · High", "medium": "P2 · Medium", "low": "P3 · Low"}


def _names(people: list[User]) -> str:
    names = [str(_name(u)) for u in people]
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]


def _who(people: dict[uuid.UUID, User], names: list[str], me: uuid.UUID) -> list[User]:
    found: dict[uuid.UUID, User] = {}
    for n in names:
        if n.strip():
            u = _find(people, n, me)
            found[u.id] = u
    return list(found.values())


def _day(text: str, what: str) -> date:
    try:
        return date.fromisoformat(text.strip())
    except ValueError as exc:
        raise LookupError_(f"{what} must be a date like 2026-12-31") from exc


async def _team(c: Ctx, name: str) -> tuple[Team | None, str | None]:
    """An existing team, or the name of one an earlier step makes."""
    want = " ".join(name.split()).lower()
    if want in _planned(c, "create_team"):
        return None, _planned(c, "create_team")[want]["args"]["name"]
    rows = list(
        (
            await c.db.execute(
                select(Team).where(Team.workspace_id == c.p.workspace_id, Team.name.ilike(_like(name)))
            )
        ).scalars()
    )
    exact = [t for t in rows if t.name.lower() == want]
    if len(exact or rows) == 1:
        return (exact or rows)[0], None
    if not rows:
        raise LookupError_(f"There's no team called {name!r}")
    raise LookupError_("Several teams match: " + ", ".join(t.name for t in rows[:8]))


# ── preparing steps (while Nova answers; read-only) ──────────────────────
async def create_team(
    c: Ctx, name: str, members: list[str] | None = None, leads: list[str] | None = None, description: str = ""
) -> dict[str, Any]:
    _held(c)
    name = " ".join(name.split())[:80]
    if not name:
        raise LookupError_("The team needs a name")
    if not (members or leads):
        _ask_first(c, [f"Who should be in the {name} team? (default: nobody yet)"])
    taken = await c.db.scalar(
        select(Team.name).where(Team.workspace_id == c.p.workspace_id, func.lower(Team.name) == name.lower())
    )
    if taken or name.lower() in _planned(c, "create_team"):
        raise LookupError_(f"There's already a team called {taken or name!r}. Pick another name or add people to it")
    people = await _people(c.db, c.p)
    lead_list = _who(people, leads or [], c.p.user_id)
    member_list = [u for u in _who(people, members or [], c.p.user_id) if u not in lead_list]
    everyone = lead_list + member_list
    roster = [{"user_id": str(u.id), "role": "lead" if u in lead_list else "member"} for u in everyone]
    said = f"Create the team **{name}**"
    if everyone:
        said += " with " + _names(everyone) + (f" ({_names(lead_list)} leading)" if lead_list else "")
    return _step(
        c, "create_team", {"name": name, "description": description.strip()[:2000] or None, "members": roster},
        said, "/team?view=teams",
    )  # fmt: skip


async def add_to_team(c: Ctx, team: str, members: list[str] | None = None, leads: list[str] | None = None) -> dict[str, Any]:
    _held(c)
    found, ref = await _team(c, team)
    people = await _people(c.db, c.p)
    lead_list = _who(people, leads or [], c.p.user_id)
    member_list = [u for u in _who(people, members or [], c.p.user_id) if u not in lead_list]
    if not lead_list and not member_list:
        raise LookupError_("Say who to add")
    if found is not None:
        leads_now = set((await c.db.execute(
            select(TeamMember.user_id).where(TeamMember.team_id == found.id, TeamMember.role == "lead")
        )).scalars())  # fmt: skip
        if not c.p.has_permission("teams", "write") and c.p.user_id not in leads_now:
            raise LookupError_(f"Only a lead of {found.name} or a team admin can change it")
        on = set((await c.db.execute(select(TeamMember.user_id).where(TeamMember.team_id == found.id))).scalars())
        member_list = [u for u in member_list if u.id not in on]
        if not member_list and not lead_list:
            raise LookupError_(f"They're already in {found.name}")
    roster = [{"user_id": str(u.id), "role": "lead"} for u in lead_list]
    roster += [{"user_id": str(u.id), "role": "member"} for u in member_list]
    label = found.name if found else ref
    return _step(
        c, "add_to_team",
        {"team_id": str(found.id) if found else None, "team_ref": ref, "members": roster},
        f"Add {_names(lead_list + member_list)} to **{label}**" + (f" ({_names(lead_list)} leading)" if lead_list else ""),
        f"/team?view=teams&id={found.id}" if found else "/team?view=teams",
    )  # fmt: skip


async def _session(c: Ctx, name: str) -> tuple[str | None, str | None, str]:
    """(id, ref, its name): a session they can see, or one an earlier step makes."""
    from apps.crm_api.routers.sessions import list_sessions

    want = " ".join(name.split()).lower()
    planned = _planned(c, "create_session")
    if want in planned:
        return None, planned[want]["args"]["name"], planned[want]["args"]["name"]
    rows = [s for s in await list_sessions(c.db, c.p) if s["state"] != "closed"]
    hits = [s for s in rows if want in s["name"].lower()]
    exact = [s for s in hits if s["name"].lower() == want]
    if len(exact or hits) == 1:
        s = (exact or hits)[0]
        return str(s["id"]), None, s["name"]
    if not hits:
        raise LookupError_(f"There's no open session called {name!r}")
    raise LookupError_("Several sessions match: " + ", ".join(s["name"] for s in hits[:8]))


async def create_task(
    c: Ctx,
    title: str,
    description: str = "",
    assignee: str = "",
    due: str = "",
    priority: str = "",
    kind: str = "task",
    session: str = "",
    team: str = "",
) -> dict[str, Any]:
    _held(c)
    people = await _people(c.db, c.p)
    nobody = assignee.strip().lower() in NOBODY
    person = _find(people, assignee, c.p.user_id) if assignee.strip() and not nobody else None
    if person and not c.reach.may_assign(person.id):
        raise LookupError_(f"The person asking can't give work to {_name(person)}")
    found, team_ref = await _team(c, team) if team.strip() else (None, None)
    if person and (found or team_ref):
        if found:
            ok = await c.db.scalar(
                select(TeamMember.id).where(TeamMember.team_id == found.id, TeamMember.user_id == person.id)
            )
        else:
            ok = any(m["user_id"] == str(person.id) for m in _planned(c, "create_team")[team_ref.lower()]["args"]["members"])  # type: ignore[union-attr]
        if not ok:
            raise LookupError_(f"{_name(person)} isn't in the {found.name if found else team_ref} team")
    no_date = due.strip().lower() in NO_DATE
    when = _day(due, "due") if due.strip() and not no_date else None
    session_id, session_ref, session_name = await _session(c, session) if session.strip() else (None, None, "")
    title = title.strip()[:200] or "Untitled task"
    _ask_first(c, [
        *([] if person or nobody else [Q_WHO]),
        *([] if when or no_date else [Q_DUE]),
        *([] if priority in PRIORITY else [Q_PRIORITY]),
    ])  # fmt: skip
    priority = priority if priority in PRIORITY else "medium"
    said = f"Create the {'bug' if kind == 'bug' else 'task'} **{title}**"
    said += f" for {_name(person)}" if person else ", not assigned yet"
    said += f", due {when:%a %d %b}" if when else ", no due date"
    said += f", {PRIORITY[priority]}"
    if found or team_ref:
        said += f" in the {found.name if found else team_ref} team"
    if session_name:
        said += f", in {session_name}"
    return _step(
        c, "create_task",
        {
            "title": title, "description": description.strip()[:5000] or None,
            "assigned_to": str(person.id) if person else None, "due_date": when.isoformat() if when else None,
            "priority": priority,
            "kind": kind if kind in ("task", "bug") else "task",
            "session_id": session_id, "session_ref": session_ref,
            "team_id": str(found.id) if found else None, "team_ref": team_ref,
        },
        said, "/tasks",
    )  # fmt: skip


async def update_task(
    c: Ctx,
    task: str,
    assignee: str = "",
    due: str = "",
    priority: str = "",
    stage: str = "",
    title: str = "",
    description: str = "",
) -> dict[str, Any]:
    _held(c)
    rows = list(
        (
            await c.db.execute(
                select(Task)
                .where(
                    Task.workspace_id == c.p.workspace_id,
                    c.reach.visible(),
                    Task.title.ilike(_like(task)),
                )
                .order_by(Task.stage == "done", Task.updated_at.desc())
                .limit(10)
            )
        ).scalars()
    )
    exact = [t for t in rows if t.title.lower() == task.strip().lower()]
    if len(exact or rows) != 1:
        if not rows:
            raise LookupError_(f"No task they can see is called {task!r}")
        raise LookupError_("Several tasks match: " + "; ".join(t.title for t in rows[:8]))
    t = (exact or rows)[0]
    changes: dict[str, Any] = {}
    said: list[str] = []
    if assignee.strip():
        if assignee.strip().lower() in ("nobody", "unassigned", "no one"):
            changes["assigned_to"], who = None, "nobody"
        else:
            u = _find(await _people(c.db, c.p), assignee, c.p.user_id)
            if not c.reach.may_assign(u.id):
                raise LookupError_(f"The person asking can't give work to {_name(u)}")
            changes["assigned_to"], who = str(u.id), str(_name(u))
        said.append(f"give it to {who}")
    if due.strip():
        changes["due_date"] = _day(due, "due").isoformat()
        said.append(f"due {date.fromisoformat(changes['due_date']):%a %d %b}")
    if priority in ("urgent", "high", "medium", "low"):
        changes["priority"] = priority
        said.append(f"{priority} priority")
    if stage in ("todo", "in_progress", "review", "done"):
        changes["stage"] = stage
        said.append({"todo": "back to To do", "in_progress": "in progress", "review": "sent for approval", "done": "done"}[stage])
    if title.strip():
        changes["title"] = title.strip()[:200]
        said.append(f"rename it {changes['title']!r}")
    if description.strip():
        changes["description"] = description.strip()[:5000]
        said.append("rewrite its description")
    if not changes:
        raise LookupError_("Say what to change")
    return _step(
        c, "update_task", {"task_id": str(t.id), "changes": changes},
        f"Change **{t.title}**: " + ", ".join(said), f"/tasks?task={t.id}",
    )  # fmt: skip


async def create_session(
    c: Ctx, name: str, starts_on: str, ends_on: str, goal: str = "", team: str = ""
) -> dict[str, Any]:
    _held(c)
    if c.p.level < levels.MANAGER:
        raise LookupError_("Only a Manager or above creates sessions")
    name = " ".join(name.split())[:120]
    if not name:
        raise LookupError_("The session needs a name")
    start, end = _day(starts_on, "starts_on"), _day(ends_on, "ends_on")
    if end < start:
        raise LookupError_("A session can't end before it starts")
    if name.lower() in _planned(c, "create_session"):
        raise LookupError_(f"An earlier step already makes {name!r}")
    found, ref = await _team(c, team) if team.strip() else (None, None)
    if not team.strip() and c.p.level < levels.ADMIN:
        raise LookupError_("Only Admins make company-wide sessions: name the team it is for")
    label = found.name if found else ref
    return _step(
        c, "create_session",
        {"name": name, "goal": goal.strip()[:2000] or None, "team_id": str(found.id) if found else None,
         "team_ref": ref, "starts_on": start.isoformat(), "ends_on": end.isoformat()},
        f"Start the session **{name}** for {label or 'the whole company'}, {start:%d %b} to {end:%d %b}", "/sessions",
    )  # fmt: skip


def _repeats(
    c: Ctx, begins: datetime, ends: datetime, repeat: str, until: str
) -> tuple[list[dict[str, str]], str]:
    """The later dates of a repeating meeting, and how to say it ("every Monday,
    26 Dec to 01 Feb, 6 meetings"). Asks for the end date when none was given."""
    repeat = repeat.strip().lower()
    if repeat in ("", "none", "no", "once"):
        return [], ""
    if repeat not in ("daily", "weekly"):
        raise LookupError_("repeat must be daily or weekly")
    if not until.strip():
        _ask_first(c, [Q_UNTIL])
    last = _day(until, "until") if until.strip() else begins.date() + timedelta(weeks=4)
    if last <= begins.date():
        raise LookupError_("until must be after the first date")
    gap = timedelta(days=1 if repeat == "daily" else 7)
    later: list[dict[str, str]] = []
    start, end = begins + gap, ends + gap
    while start.date() <= last:
        if len(later) + 1 >= MAX_DATES:
            raise LookupError_(f"A repeating meeting has at most {MAX_DATES} dates. Pick an earlier end date")
        later.append({"start_at": start.isoformat(), "end_at": end.isoformat()})
        start, end = start + gap, end + gap
    if not later:
        return [], ""
    often = "every day" if repeat == "daily" else f"every {begins:%A}"
    final = datetime.fromisoformat(later[-1]["start_at"])
    return later, f" {often} until {final:%d %b} ({len(later) + 1} meetings)"


async def schedule_meeting(
    c: Ctx, title: str, day: str, at: str = "", minutes: int = 30, invitees: list[str] | None = None, notes: str = "",
    repeat: str = "", until: str = "",
) -> dict[str, Any]:
    _held(c)
    on = _day(day, "day")
    whole_day = at.strip().lower() in ("all day", "all-day", "allday")
    _ask_first(c, [
        *([] if at.strip() else [Q_TIME]),
        *([] if invitees is not None else [Q_GUESTS]),
    ])  # fmt: skip
    at = "" if whole_day else at
    all_day = not at.strip()
    try:
        start = time.fromisoformat(at.strip()) if not all_day else time(0)
    except ValueError as exc:
        raise LookupError_("at must be a time like 15:30") from exc
    tz = await zone_of(c.db, c.p.workspace_id, c.p.user_id)
    begins = datetime.combine(on, start, tz)
    ends = begins + (timedelta(days=1) if all_day else timedelta(minutes=max(15, min(int(minutes or 30), 480))))
    people = await _people(c.db, c.p)
    emails: list[str] = []
    names: list[str] = []
    for n in invitees or []:
        if "@" in n and " " not in n.strip():
            emails.append(n.strip().lower())
            names.append(n.strip())
        elif n.strip():
            u = _find(people, n, c.p.user_id)
            emails.append(u.email.lower())
            names.append(str(_name(u)))
    later, often = _repeats(c, begins, ends, repeat, until)
    when = f"{on:%a %d %b}" + ("" if all_day else f" at {begins:%H:%M}")
    title = title.strip()[:200] or "Meeting"
    said = f"Schedule **{title}** on {when}" + (" (all day)" if all_day else f" for {int((ends - begins).total_seconds() // 60)} minutes")
    said += often
    if names:
        said += ", inviting " + (names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1])
    return _step(
        c, "schedule_meeting",
        {"title": title, "start_at": begins.isoformat(), "end_at": ends.isoformat(), "all_day": all_day,
         "invitees": sorted(set(emails)), "notes": notes.strip()[:5000] or None, "repeats": later},
        said, f"/calendar?day={on.isoformat()}",
    )  # fmt: skip


# ── Sync-up capsules ─────────────────────────────────────────────────────
async def _capsule(c: Ctx, name: str) -> tuple[SyncRoom | None, str | None]:
    """A capsule they can open, or the name of one an earlier step makes."""
    want = " ".join(name.split()).lower()
    if want in _planned(c, "create_capsule"):
        return None, _planned(c, "create_capsule")[want]["args"]["name"]
    rows = list(
        (
            await c.db.execute(
                select(SyncRoom).where(
                    SyncRoom.workspace_id == c.p.workspace_id,
                    SyncRoom.id.in_(visible_rooms(c.p)),
                    SyncRoom.name.ilike(_like(name)),
                )
            )
        ).scalars()
    )
    exact = [r for r in rows if r.name.lower() == want]
    if len(exact or rows) == 1:
        return (exact or rows)[0], None
    if not rows:
        raise LookupError_(f"There's no capsule called {name!r} that they can open")
    raise LookupError_("Several capsules match: " + ", ".join(r.name for r in rows[:8]))


async def create_capsule(
    c: Ctx, name: str, team: str = "", members: list[str] | None = None, description: str = ""
) -> dict[str, Any]:
    _held(c)
    name = " ".join(name.split())[:80]
    if not name:
        raise LookupError_("The capsule needs a name")
    taken = await c.db.scalar(
        select(SyncRoom.id).where(
            SyncRoom.workspace_id == c.p.workspace_id, func.lower(SyncRoom.name) == name.lower()
        )
    )
    if taken or name.lower() in _planned(c, "create_capsule"):
        raise LookupError_(f"There is already a capsule called {name!r}. Pick another name, or use that one")
    found, ref = await _team(c, team) if team.strip() else (None, None)
    people = _who(await _people(c.db, c.p), members or [], c.p.user_id)
    if not (found or ref or people or members is not None):
        _ask_first(c, [f"Who is the {name} capsule for: a team, or which people? (default: just you)"])
    said = f"Create the capsule **{name}**"
    if found or ref:
        said += f" for the whole {found.name if found else ref} team"
    elif people:
        said += f" for {_names(people)}"
    else:
        said += " for you"
    return _step(
        c, "create_capsule",
        {"name": name, "description": description.strip()[:2000] or None,
         "team_id": str(found.id) if found else None, "team_ref": ref,
         "access": "team" if found or ref else "members", "member_ids": [str(u.id) for u in people]},
        said, "/sync-up",
    )  # fmt: skip


async def schedule_capsule_meeting(
    c: Ctx, capsule: str, title: str, day: str, at: str = "", minutes: int = 30, agenda: str = "",
    repeat: str = "", until: str = "",
) -> dict[str, Any]:
    _held(c)
    room, ref = await _capsule(c, capsule)
    on = _day(day, "day")
    whole_day = at.strip().lower() in ("all day", "all-day", "allday")
    if not at.strip():
        _ask_first(c, [Q_TIME])
    at = "" if whole_day else at
    all_day = not at.strip()
    try:
        start = time.fromisoformat(at.strip()) if not all_day else time(0)
    except ValueError as exc:
        raise LookupError_("at must be a time like 15:30") from exc
    tz = await zone_of(c.db, c.p.workspace_id, c.p.user_id)
    begins = datetime.combine(on, start, tz)
    if begins < datetime.now(tz) and not all_day:
        raise LookupError_("That time has already passed. Pick a later day or time")
    ends = begins + (timedelta(days=1) if all_day else timedelta(minutes=max(15, min(int(minutes or 30), 480))))
    later, often = _repeats(c, begins, ends, repeat, until)
    title = title.strip()[:200] or "Meeting"
    where = room.name if room else ref
    said = f"Schedule **{title}** in the {where} capsule on {on:%a %d %b}"
    said += " (all day)" if all_day else f" at {begins:%H:%M} for {int((ends - begins).total_seconds() // 60)} minutes"
    said += often + ", for everyone in the capsule"
    return _step(
        c, "schedule_capsule_meeting",
        {"room_id": str(room.id) if room else None, "room_ref": ref, "title": title,
         "agenda": agenda.strip()[:5000] or None, "start_at": begins.isoformat(), "end_at": ends.isoformat(),
         "all_day": all_day, "repeats": later},
        said, "/sync-up",
    )  # fmt: skip


async def update_meeting(
    c: Ctx, meeting: str = "", capsule: str = "", day: str = "", every: bool | None = None, link: str = "",
    at: str = "", minutes: int = 0, new_day: str = "", title: str = "", notes: str = "",
) -> dict[str, Any]:
    """Change meetings that are still ahead: one date, or every date that matches."""
    _held(c)
    if not (meeting.strip() or capsule.strip()):
        raise LookupError_("Say which meeting: its title, its capsule, or both")
    now = datetime.now(c.tz)
    ahead = [
        CalendarEvent.workspace_id == c.p.workspace_id,
        CalendarEvent.end_at > now,
        or_(CalendarEvent.room_id.is_(None), CalendarEvent.room_id.in_(visible_rooms(c.p))),
    ]

    async def find(*more: Any) -> list[CalendarEvent]:
        q = select(CalendarEvent).where(*ahead, *more).order_by(CalendarEvent.start_at).limit(MAX_DATES)
        return list((await c.db.execute(q)).scalars())

    room, _ = await _capsule(c, capsule) if capsule.strip() else (None, None)
    if capsule.strip() and room is None:
        raise LookupError_("That capsule is only planned: its meetings don't exist yet")
    in_room = [CalendarEvent.room_id == room.id] if room else []
    named = [CalendarEvent.title.ilike(_like(meeting))] if meeting.strip() else []
    rows = await find(*in_room, *named)
    if not rows and meeting.strip() and room is None:
        # People name a meeting by its capsule ("the SDE standup"): try that.
        match = SyncRoom.name.ilike(_like(meeting))
        rooms = select(SyncRoom.id).where(SyncRoom.workspace_id == c.p.workspace_id, match)
        rows = await find(CalendarEvent.room_id.in_(rooms))
    if len({e.room_id for e in rows}) > 1:
        names = {
            r.id: r.name
            for r in (await c.db.execute(select(SyncRoom).where(SyncRoom.id.in_({e.room_id for e in rows if e.room_id})))).scalars()
        }  # fmt: skip
        places = sorted({names.get(e.room_id, "the calendar") if e.room_id else "the calendar" for e in rows})
        raise LookupError_(
            "Meetings with that title are in more than one place: " + ", ".join(places)
            + ". Ask with ask_person which one, then call again with capsule set"
        )
    if day.strip():
        on = _day(day, "day")
        rows = [e for e in rows if e.start_at.astimezone(c.tz).date() == on]
    if not rows:
        raise LookupError_(
            f"No meeting still ahead matches {meeting or capsule!r}" + (" on that day" if day.strip() else "")
            + ". Look at the calendar lookup for its exact title and capsule"
        )
    dates = ", ".join(f"{e.start_at.astimezone(c.tz):%d %b}" for e in rows[:8])
    if len(rows) > 1 and not every:
        if every is None:
            raise LookupError_(
                f"{len(rows)} meetings match ({dates}). Ask with ask_person whether to change all of them or "
                "one date, then call again with every=true, or with day"
            )
        raise LookupError_(f"{len(rows)} meetings match ({dates}). Give the day of the one to change")
    if new_day.strip() and len(rows) > 1:
        raise LookupError_("Only one meeting can be moved to another day at a time: give its day")

    changes: dict[str, Any] = {}
    said: list[str] = []
    if link.strip():
        url = link.strip()
        if not url.startswith("https://") or len(url) > 300 or " " in url:
            raise LookupError_("The meeting link must be an https:// address")
        changes["link"] = url
        said.append("set its meeting link")
    if new_day.strip():
        changes["day"] = _day(new_day, "new_day").isoformat()
        said.append(f"move it to {date.fromisoformat(changes['day']):%a %d %b}")
    if at.strip():
        try:
            changes["at"] = time.fromisoformat(at.strip()).isoformat(timespec="minutes")
        except ValueError as exc:
            raise LookupError_("at must be a time like 15:30") from exc
        said.append(f"start at {changes['at']}")
    if minutes:
        changes["minutes"] = max(15, min(int(minutes), 480))
        said.append(f"make it {changes['minutes']} minutes")
    if title.strip():
        changes["title"] = title.strip()[:200]
        said.append(f"rename it {changes['title']!r}")
    if notes.strip():
        changes["notes"] = notes.strip()[:5000]
        said.append("rewrite its notes")
    if not changes:
        raise LookupError_("Say what to change")
    first = rows[0]
    name = (await c.db.get(SyncRoom, first.room_id)).name if first.room_id else None  # type: ignore[union-attr]
    what = f"Change **{first.title}**" + (f" in the {name} capsule" if name else "")
    what += f" on {dates}" if len(rows) == 1 else f" ({len(rows)} meetings: {dates})"
    page = f"/sync-up?capsule={first.room_id}&meeting={first.id}" if first.room_id else f"/calendar?event={first.id}"
    return _step(
        c, "update_meeting",
        {"events": [{"id": str(e.id), "room_id": str(e.room_id) if e.room_id else None} for e in rows], "changes": changes},
        what + ": " + ", ".join(said), page,
    )  # fmt: skip


# ── the company inbox ─────────────────────────────────────────────────────
async def _email(c: Ctx, email: str) -> MailMessage:
    """One recent email, by its subject or who sent it."""
    like = _like(email)
    rows = list(
        (
            await c.db.execute(
                select(MailMessage)
                .where(
                    MailMessage.workspace_id == c.p.workspace_id,
                    MailMessage.received_at >= datetime.now(c.tz) - timedelta(days=30),
                    or_(MailMessage.subject.ilike(like), MailMessage.from_email.ilike(like), MailMessage.from_name.ilike(like)),
                )
                .order_by(MailMessage.received_at.desc())
                .limit(6)
            )
        ).scalars()
    )  # fmt: skip
    if not rows:
        raise LookupError_(f"No email in the last 30 days matches {email!r}. Look at company_inbox for its subject")
    exact = [m for m in rows if m.subject.lower() == email.strip().lower()]
    if len(exact or rows) > 1 and not exact:
        listed = "; ".join(f"“{m.subject}” from {m.from_name or m.from_email}" for m in rows[:5])
        raise LookupError_(f"Several emails match: {listed}. Ask with ask_person which one")
    return (exact or rows)[0]


async def draft_email_reply(c: Ctx, email: str, guidance: str = "", text: str = "") -> dict[str, Any]:
    _held(c)
    m = await _email(c, email)
    if m.tag != "inbox":
        raise LookupError_(f"That email is set aside as {m.tag}. It has to be moved back to the inbox before it is answered")
    who = m.from_name or m.from_email
    said = f"Draft a reply to **{who}** about “{m.subject or '(no subject)'}”"
    said += ", with your text" if text.strip() else ", written by Nova"
    return _step(
        c, "draft_email_reply",
        {"message_id": str(m.id), "guidance": guidance.strip()[:1000], "text": text.strip()[:20_000]},
        said + ". It waits in the Inbox for you to read and send", "/inbox?view=waiting",
    )  # fmt: skip


async def mark_email(c: Ctx, email: str, mark: str) -> dict[str, Any]:
    _held(c)
    if mark not in ("spam", "dummy", "inbox"):
        raise LookupError_("mark must be spam, dummy or inbox")
    m = await _email(c, email)
    label = {"spam": "as spam", "dummy": "as a dummy message", "inbox": "as a real email, back in the inbox"}[mark]
    return _step(
        c, "mark_email", {"message_id": str(m.id), "tag": mark},
        f"Mark “{m.subject or '(no subject)'}” from {m.from_name or m.from_email} {label}", "/inbox",
    )  # fmt: skip


# ── leads ─────────────────────────────────────────────────────────────────
async def create_lead(
    c: Ctx, name: str, email: str = "", phone: str = "", company: str = "", source: str = ""
) -> dict[str, Any]:
    _held(c)
    words = " ".join(name.split()).split(" ")
    if not words[0]:
        raise LookupError_("The lead needs a name")
    if not (email.strip() or phone.strip()):
        _ask_first(c, ["What is their email or phone number? (default: none yet)"])
    first, last = words[0][:100], " ".join(words[1:])[:100] or "-"
    said = f"Add the lead **{' '.join(words)}**"
    if company.strip():
        said += f" from {company.strip()}"
    if email.strip() or phone.strip():
        said += f" ({email.strip() or phone.strip()})"
    return _step(
        c, "create_lead",
        {"first_name": first, "last_name": last, "email": email.strip() or None, "phone": phone.strip() or None,
         "company_name": company.strip()[:200] or None, "source": source.strip()[:100] or "Nova"},
        said, "/leads",
    )  # fmt: skip


PEOPLE = {"type": "array", "items": {"type": "string"}, "description": 'People\'s names, or "me"'}
TOOLS: tuple[Tool, ...] = (
    Tool(
        "ask_person", "Asking you",
        "Ask the person to choose or confirm something before you go on. This is the only way to ask them "
        "anything: never put a question in your answer's text. One to three short questions, each with two "
        "to four ready answers they can press, the one you would pick first.",
        ask_person,
        {"questions": {
            "type": "array", "description": "One to three questions",
            "items": {"type": "object", "properties": {
                "question": _s("One short question, one thing only"),
                "options": {"type": "array", "items": {"type": "string"}, "description": "Two to four short ready answers"},
            }, "required": ["question", "options"]},
        }},
        required=("questions",),
    ),
    Tool(
        "create_team", "Planning a new team",
        "Plan creating a team, with its members. Leads are members too.",
        create_team,
        {"name": _s("The team's name"), "members": PEOPLE, "leads": {**PEOPLE, "description": "Who leads it, if asked"},
         "description": _s("What the team does")},
        required=("name",), needs=("teams:write",),
    ),
    Tool(
        "add_to_team", "Planning team changes", "Plan adding people to a team that exists or that an earlier step creates.",
        add_to_team,
        {"team": _s("The team's name"), "members": PEOPLE, "leads": {**PEOPLE, "description": "People to add as leads"}},
        required=("team",), needs=("teams:read",),
    ),
    Tool(
        "create_task", "Planning a task",
        "Plan creating one task or bug. Call once per task: one for each person when everyone gets one.",
        create_task,
        {
            "title": _s("Short and specific"), "description": _s("What to do and why"),
            "assignee": _s('A person\'s name or "me"; "nobody" only if they said to leave it unassigned'),
            "due": _s('YYYY-MM-DD; "none" only if they said there is no due date'),
            "priority": _s("Only what they said: urgent is P0, high P1, medium P2, low P3", ["urgent", "high", "medium", "low"]), "kind": _s("Kind", ["task", "bug"]),
            "session": _s("The session it belongs to, if asked"),
            "team": _s("The team the work is for. Only its members can be given it"),
        },
        required=("title",), needs=("tasks:write",),
    ),
    Tool(
        "update_task", "Planning a task change",
        "Plan changing one task they can see: who has it, due date, priority, stage or title.",
        update_task,
        {
            "task": _s("The task's title, as find_tasks gave it"), "assignee": _s('A person\'s name, "me" or "nobody"'),
            "due": _s("YYYY-MM-DD"), "priority": _s("urgent is P0, high P1, medium P2, low P3", ["urgent", "high", "medium", "low"]),
            "stage": _s("Stage", ["todo", "in_progress", "review", "done"]), "title": _s("A new title"),
            "description": _s("A new description: the whole text, not just what to add"),
        },
        required=("task",), needs=("tasks:write",),
    ),
    Tool(
        "create_session", "Planning a session",
        "Plan starting a work session (a planned period of work) for a team.",
        create_session,
        {"name": _s("The session's name"), "starts_on": _s("YYYY-MM-DD"), "ends_on": _s("YYYY-MM-DD"),
         "goal": _s("What it should achieve"), "team": _s("The team it is for")},
        required=("name", "starts_on", "ends_on"), needs=("tasks:read",), level=levels.MANAGER,
    ),
    Tool(
        "schedule_meeting", "Planning a meeting",
        "Plan putting a meeting on the calendar. Times are in the person's own time zone.",
        schedule_meeting,
        {"title": _s("What it is about"), "day": _s("YYYY-MM-DD"), "at": _s('Start time, HH:MM; "all day" only if they said so'),
         "minutes": {"type": "integer", "description": "How long, default 30"},
         "invitees": {**PEOPLE, "description": "People's names or email addresses; an empty list only if they said nobody else"}, "notes": _s("Agenda or notes"),
         "repeat": _s("How often it repeats", ["none", "daily", "weekly"]),
         "until": _s("YYYY-MM-DD, the last day it may repeat on; only what they said")},
        required=("title", "day"), needs=("tasks:write",),
    ),
    Tool(
        "create_capsule", "Planning a capsule",
        "Plan creating a Sync-up capsule: a standing room where a team or a few people meet. "
        "For a session's team, name that team.",
        create_capsule,
        {"name": _s("The capsule's name"), "team": _s("The team it is for: every member is in it"),
         "members": {**PEOPLE, "description": "The people in it, when it is not for a whole team"},
         "description": _s("What it is for")},
        required=("name",), needs=("syncup:write",),
    ),
    Tool(
        "schedule_capsule_meeting", "Planning a capsule meeting",
        "Plan a meeting in a Sync-up capsule that exists or that an earlier step creates. Everyone in the "
        "capsule is invited. For a repeating one, day is its first date.",
        schedule_capsule_meeting,
        {"capsule": _s("The capsule's name"), "title": _s("What it is about"), "day": _s("YYYY-MM-DD, the first date"),
         "at": _s('Start time, HH:MM; "all day" only if they said so'),
         "minutes": {"type": "integer", "description": "How long, default 30"}, "agenda": _s("Agenda or notes"),
         "repeat": _s("How often it repeats", ["none", "daily", "weekly"]),
         "until": _s("YYYY-MM-DD, the last day it may repeat on; only what they said")},
        required=("capsule", "title", "day"), needs=("syncup:write",),
    ),
    Tool(
        "update_meeting", "Planning a meeting change",
        "Plan changing meetings that are still ahead, on the calendar or in a capsule: add or replace the "
        "meeting link, move the time, rename it, or rewrite its notes. With every=true the change applies "
        "to every upcoming date that matches; with day, to that one date.",
        update_meeting,
        {"meeting": _s("The meeting's title. Leave out to mean every meeting in the capsule"),
         "capsule": _s("The capsule it is in, when they named one"),
         "day": _s("YYYY-MM-DD: the one date to change"),
         "every": {"type": "boolean", "description": "true: every upcoming date. Only if they said all of them"},
         "link": _s("The https:// meeting link to put on it"), "at": _s("New start time, HH:MM"),
         "minutes": {"type": "integer", "description": "New length"}, "new_day": _s("YYYY-MM-DD: move one meeting to this day"),
         "title": _s("A new title"), "notes": _s("New agenda or notes: the whole text")},
        needs=("tasks:write",),
    ),
    Tool(
        "draft_email_reply", "Planning an email reply",
        "Plan a reply to one email in the company inbox. It is only drafted: it waits in the Inbox until a "
        "person reads it and presses Send. Nova never sends email itself.",
        draft_email_reply,
        {"email": _s("The email's subject or sender, as company_inbox gave it"),
         "guidance": _s("What the reply should say or do, in a sentence, when Nova writes it"),
         "text": _s("The exact reply, only if they dictated it")},
        required=("email",), level=levels.MANAGER,
    ),
    Tool(
        "mark_email", "Planning an inbox change",
        "Plan setting one email aside as spam or a dummy message, or moving it back to the inbox. This is "
        "ORION's own note: nothing in the mailbox is moved or deleted.",
        mark_email,
        {"email": _s("The email's subject or sender"), "mark": _s("What to mark it as", ["spam", "dummy", "inbox"])},
        required=("email", "mark"), level=levels.MANAGER,
    ),
    Tool(
        "create_lead", "Planning a lead", "Plan adding one lead (a possible customer) to the CRM.",
        create_lead,
        {"name": _s("The person's full name"), "email": _s("Their email"), "phone": _s("Their phone number"),
         "company": _s("Their company"), "source": _s("Where the lead came from")},
        required=("name",), needs=("leads:write",),
    ),
)  # fmt: skip
NAMES = {t.name for t in TOOLS}


def offered(p: Principal) -> list[Tool]:
    return [t for t in TOOLS if p.level >= t.level and all(n in p.permissions for n in t.needs)]


# ── running one step (after Run; through the page's own route) ───────────
def _refused(exc: HTTPException) -> StepError:
    detail = exc.detail
    if isinstance(detail, list):  # FastAPI's validation list
        detail = "; ".join(str(d.get("msg", d)) for d in detail)
    return StepError(str(detail))


def _id(args: dict[str, Any], key: str, made: dict[str, str], kind: str) -> uuid.UUID | None:
    if args.get(f"{key}_id"):
        return uuid.UUID(args[f"{key}_id"])
    ref = args.get(f"{key}_ref")
    if not ref:
        return None
    if f"{kind}:{ref.lower()}" not in made:
        raise StepError(f"The {kind} {ref!r} wasn't made, so this step can't use it")
    return uuid.UUID(made[f"{kind}:{ref.lower()}"])


async def _inbox_step(db: AsyncSession, p: Principal, action: str, a: dict[str, Any]) -> dict[str, Any]:
    from apps.crm_api.services import mail as inbox

    if p.level < levels.MANAGER:
        raise StepError("The company inbox is for Managers and above")
    m = (
        await db.execute(
            select(MailMessage)
            .where(MailMessage.id == uuid.UUID(a["message_id"]), MailMessage.workspace_id == p.workspace_id)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if m is None:
        raise StepError("That email is no longer in ORION")
    if action == "mark_email":
        m.tag, m.tagged_by = a["tag"], "person"
        m.tag_reason = None if a["tag"] == "inbox" else "Marked through Nova"
        await db.commit()
        return {"href": "/inbox", "ref": str(m.id)}
    if m.tag != "inbox":
        raise StepError(f"That email is now set aside as {m.tag}, so no reply was drafted")
    body, by = a.get("text") or "", "person"
    if not body:
        try:
            body, by = await inbox.write_with_nova(m, a.get("guidance") or ""), "nova"
        except Exception as exc:  # the model was busy, or the month's questions are used up
            raise StepError(str(exc) or "Nova couldn't write the reply just now") from exc
        if not body:
            raise StepError("Nova didn't write anything. Try again")
    await inbox.draft(db, m, body=body, written_by=by, created_by=p.user_id)
    await db.commit()
    return {"href": "/inbox?view=waiting", "ref": str(m.id), "note": "Drafted, not sent. Read it in the Inbox and press Send."}


async def _change_meetings(
    db: AsyncSession, p: Principal, a: dict[str, Any], background: BackgroundTasks
) -> dict[str, Any]:
    """Each meeting is read as it is now and saved through its own page's route,
    with only the asked-for fields different."""
    from apps.crm_api.routers import calendar, syncup
    from apps.crm_api.services.syncup import room_user_ids, workspace_users

    ch, tz = a["changes"], await zone_of(db, p.workspace_id, p.user_id)
    notes: list[str] = []
    for ref in a["events"]:
        e = await db.get(CalendarEvent, uuid.UUID(ref["id"]))
        if e is None or e.workspace_id != p.workspace_id:
            raise StepError("One of those meetings no longer exists")
        start, length = e.start_at.astimezone(tz), e.end_at - e.start_at
        if "day" in ch or "at" in ch:
            on = date.fromisoformat(ch["day"]) if "day" in ch else start.date()
            start = datetime.combine(on, time.fromisoformat(ch["at"]) if "at" in ch else start.timetz().replace(tzinfo=None), tz)
        if "minutes" in ch:
            length = timedelta(minutes=ch["minutes"])
        common = {"title": ch.get("title", e.title), "start_at": start, "end_at": start + length, "all_day": e.all_day}
        if e.room_id is not None:
            if not p.has_permission("syncup", "write"):
                raise StepError("You can't change capsule meetings")
            room = await db.get(SyncRoom, e.room_id)
            members = await room_user_ids(db, room)  # type: ignore[arg-type]
            users = await workspace_users(db, p.workspace_id, members)
            invited = {str(i).lower() for i in (e.invitees or [])}
            keep = [uid for uid, u in users.items() if u.email.lower() in invited]
            video = "link" if "link" in ch else (e.video or "none")
            body = syncup.MeetingIn(
                **common, agenda=ch.get("notes", e.notes), attendee_ids=keep or None, video=video,
                video_url=ch.get("link") or (e.meet_url if video == "link" else None),
            )
            m = await syncup.reschedule(e.room_id, e.id, body, db, p, background)
            warning = getattr(m, "warning", None)
        else:
            if not p.has_permission("tasks", "write"):
                raise StepError("You can't change the calendar")
            body_ = calendar.EventIn(
                **common, kind=e.kind, account=e.account, location=ch.get("link", e.location),
                notes=ch.get("notes", e.notes), invitees=list(e.invitees or []),
                google_meet=bool(e.meet_url) and "link" not in ch,
            )
            m = await calendar.update_event(e.id, body_, db, p, background)
            warning = getattr(m, "warning", None)
        if warning and warning not in notes:
            notes.append(warning)
    first = a["events"][0]
    href = f"/sync-up?capsule={first['room_id']}&meeting={first['id']}" if first["room_id"] else f"/calendar?event={first['id']}"
    return {"href": href, "ref": first["id"], **({"note": " · ".join(notes)} if notes else {})}


async def run(db: AsyncSession, p: Principal, step: dict[str, Any], made: dict[str, str]) -> dict[str, Any]:
    """Do one step. Returns {href, ref, made?}: where to see it, the id of the card
    to show, and a name later steps can use. Raises StepError with the reason."""
    from apps.crm_api.routers import calendar, leads, sessions, syncup, tasks, teams
    from apps.crm_api.schemas.lead import LeadCreate
    from apps.crm_api.schemas.task import TaskCreate, TaskUpdate

    a, background = step["args"], BackgroundTasks()
    try:
        match step["action"]:
            case "create_team":
                if not p.has_permission("teams", "write"):
                    raise StepError("You can't create teams")
                team = await teams.create_team(teams.TeamIn(**a), db, p)
                out = {"href": f"/team?view=teams&id={team.id}", "ref": str(team.id), "made": {f"team:{team.name.lower()}": str(team.id)}}
            case "add_to_team":
                team_id = _id(a, "team", made, "team")
                assert team_id is not None
                on = (await db.execute(select(TeamMember).where(TeamMember.team_id == team_id))).scalars()
                roster = {m.user_id: m.role for m in on}
                for m in a["members"]:
                    roster[uuid.UUID(m["user_id"])] = "lead" if m["role"] == "lead" else roster.get(uuid.UUID(m["user_id"]), "member")
                body = teams.MembersIn(members=[teams.MemberIn(user_id=k, role=v) for k, v in roster.items()])  # type: ignore[arg-type]
                await teams.replace_members(team_id, body, db, p)
                out = {"href": f"/team?view=teams&id={team_id}", "ref": str(team_id)}
            case "create_task":
                if not p.has_permission("tasks", "write"):
                    raise StepError("You can't create tasks")
                session_id = _id(a, "session", made, "session")
                team_id = _id(a, "team", made, "team")
                fields = {k: v for k, v in a.items() if k not in ("session_id", "session_ref", "team_id", "team_ref")}
                made_task = await tasks.create_task(
                    TaskCreate(**fields, session_id=session_id, team_id=team_id), db, p, background
                )
                await db.commit()
                out = {"href": f"/tasks?task={made_task.id}", "ref": str(made_task.id)}
            case "update_task":
                if not p.has_permission("tasks", "write"):
                    raise StepError("You can't change tasks")
                body = TaskUpdate(**a["changes"])
                changed = await tasks.update_task(uuid.UUID(a["task_id"]), body, db, p, background)
                await db.commit()
                out = {"href": f"/tasks?task={changed.id}", "ref": str(changed.id)}
            case "create_session":
                team_id = _id(a, "team", made, "team")
                fields = {k: v for k, v in a.items() if k not in ("team_id", "team_ref")}
                s = await sessions.create_session(sessions.SessionIn(**fields, team_id=team_id), db, p)
                await db.commit()
                out = {"href": f"/sessions?id={s['id']}", "ref": str(s["id"]), "made": {f"session:{s['name'].lower()}": str(s["id"])}}
            case "schedule_meeting":
                if not p.has_permission("tasks", "write"):
                    raise StepError("You can't add to the calendar")
                e = await calendar.create_event(calendar.EventIn(**a), db, p, background)
                out = {"href": f"/calendar?day={a['start_at'][:10]}", "ref": str(e.id), **({"note": e.warning} if getattr(e, "warning", None) else {})}
            case "create_capsule":
                if not p.has_permission("syncup", "write"):
                    raise StepError("You can't create capsules")
                team_id = _id(a, "team", made, "team")
                fields = {k: v for k, v in a.items() if k not in ("team_id", "team_ref")}
                room = await syncup.create_room(syncup.RoomIn(**fields, team_id=team_id), db, p)
                out = {"href": f"/sync-up?capsule={room.id}", "ref": str(room.id), "made": {f"capsule:{room.name.lower()}": str(room.id)}}
            case "schedule_capsule_meeting":
                if not p.has_permission("syncup", "write"):
                    raise StepError("You can't schedule capsule meetings")
                room_id = _id(a, "room", made, "capsule")
                assert room_id is not None
                fields = {k: v for k, v in a.items() if k not in ("room_id", "room_ref")}
                m = await syncup.schedule(room_id, syncup.MeetingIn(**fields), db, p, background)
                out = {"href": f"/sync-up?capsule={room_id}&meeting={m.id}", "ref": str(m.id), **({"note": m.warning} if getattr(m, "warning", None) else {})}
            case "update_meeting":
                out = await _change_meetings(db, p, a, background)
            case "draft_email_reply" | "mark_email":
                out = await _inbox_step(db, p, step["action"], a)
            case "create_lead":
                if not p.has_permission("leads", "write"):
                    raise StepError("You can't add leads")
                lead = await leads.create_lead(LeadCreate(**a, owner_id=p.user_id), db, p, False)
                await db.commit()
                out = {"href": f"/leads?lead={lead.id}", "ref": str(lead.id)}
            case _:
                raise StepError("Nova doesn't know how to do that step")
    except HTTPException as exc:
        raise _refused(exc) from exc
    except ValidationError as exc:
        raise StepError("; ".join(e["msg"] for e in exc.errors())[:300]) from exc
    await background()  # emails and GitHub, now the change is saved
    return out


__all__ = ["DONE", "FAILED", "MAX_STEPS", "NAMES", "RUNNING", "SKIPPED", "TOOLS", "WAITING", "StepError", "offered", "run"]
