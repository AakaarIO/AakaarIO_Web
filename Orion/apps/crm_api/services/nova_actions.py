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
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.task import Task
from apps.crm_api.models.team import Team, TeamMember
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
    name = " ".join(name.split())[:80]
    if not name:
        raise LookupError_("The team needs a name")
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
    priority: str = "medium",
    kind: str = "task",
    session: str = "",
    team: str = "",
) -> dict[str, Any]:
    people = await _people(c.db, c.p)
    person = _find(people, assignee, c.p.user_id) if assignee.strip() else None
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
    when = _day(due, "due") if due.strip() else None
    session_id, session_ref, session_name = await _session(c, session) if session.strip() else (None, None, "")
    title = title.strip()[:200] or "Untitled task"
    said = f"Create the {'bug' if kind == 'bug' else 'task'} **{title}**"
    said += f" for {_name(person)}" if person else ", not assigned yet"
    if when:
        said += f", due {when:%a %d %b}"
    if found or team_ref:
        said += f" in the {found.name if found else team_ref} team"
    if session_name:
        said += f", in {session_name}"
    return _step(
        c, "create_task",
        {
            "title": title, "description": description.strip()[:5000] or None,
            "assigned_to": str(person.id) if person else None, "due_date": when.isoformat() if when else None,
            "priority": priority if priority in ("urgent", "high", "medium", "low") else "medium",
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
) -> dict[str, Any]:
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
    if not changes:
        raise LookupError_("Say what to change")
    return _step(
        c, "update_task", {"task_id": str(t.id), "changes": changes},
        f"Change **{t.title}**: " + ", ".join(said), f"/tasks?task={t.id}",
    )  # fmt: skip


async def create_session(
    c: Ctx, name: str, starts_on: str, ends_on: str, goal: str = "", team: str = ""
) -> dict[str, Any]:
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


async def schedule_meeting(
    c: Ctx, title: str, day: str, at: str = "", minutes: int = 30, invitees: list[str] | None = None, notes: str = ""
) -> dict[str, Any]:
    on = _day(day, "day")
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
    when = f"{on:%a %d %b}" + ("" if all_day else f" at {begins:%H:%M}")
    title = title.strip()[:200] or "Meeting"
    said = f"Schedule **{title}** on {when}" + (" (all day)" if all_day else f" for {int((ends - begins).total_seconds() // 60)} minutes")
    if names:
        said += ", inviting " + (names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1])
    return _step(
        c, "schedule_meeting",
        {"title": title, "start_at": begins.isoformat(), "end_at": ends.isoformat(), "all_day": all_day,
         "invitees": sorted(set(emails)), "notes": notes.strip()[:5000] or None},
        said, f"/calendar?day={on.isoformat()}",
    )  # fmt: skip


PEOPLE = {"type": "array", "items": {"type": "string"}, "description": 'People\'s names, or "me"'}
TOOLS: tuple[Tool, ...] = (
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
            "assignee": _s('A person\'s name or "me"'), "due": _s("YYYY-MM-DD"),
            "priority": _s("urgent is P0, high P1, medium P2, low P3", ["urgent", "high", "medium", "low"]), "kind": _s("Kind", ["task", "bug"]),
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
        "Plan putting a meeting on the calendar. Leave out at for an all-day event. Times are in the person's own time zone.",
        schedule_meeting,
        {"title": _s("What it is about"), "day": _s("YYYY-MM-DD"), "at": _s("Start time, HH:MM"),
         "minutes": {"type": "integer", "description": "How long, default 30"},
         "invitees": {**PEOPLE, "description": "People's names or email addresses"}, "notes": _s("Agenda or notes")},
        required=("title", "day"), needs=("tasks:write",),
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


async def run(db: AsyncSession, p: Principal, step: dict[str, Any], made: dict[str, str]) -> dict[str, Any]:
    """Do one step. Returns {href, ref, made?}: where to see it, the id of the card
    to show, and a name later steps can use. Raises StepError with the reason."""
    from apps.crm_api.routers import calendar, sessions, tasks, teams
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
            case _:
                raise StepError("Nova doesn't know how to do that step")
    except HTTPException as exc:
        raise _refused(exc) from exc
    except ValidationError as exc:
        raise StepError("; ".join(e["msg"] for e in exc.errors())[:300]) from exc
    await background()  # emails and GitHub, now the change is saved
    return out


__all__ = ["DONE", "FAILED", "MAX_STEPS", "NAMES", "RUNNING", "SKIPPED", "TOOLS", "WAITING", "StepError", "offered", "run"]
