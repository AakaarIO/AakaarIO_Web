"""What Nova can look up, and only that.

Every lookup runs as the person asking: the same permissions and the same
`Reach` as the pages they can open, so Nova can't tell anyone something ORION
wouldn't show them. Lookups never change anything. The one exception in name,
`draft_task`, only fills in a form; the person presses the button.

The Secure Vault is deliberately not here.
"""

from __future__ import annotations

import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta, tzinfo
from typing import Any

from sqlalchemy import ColumnElement, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.calendar_event import CalendarEvent
from apps.crm_api.models.company import Company
from apps.crm_api.models.contact import Contact
from apps.crm_api.models.deal import Deal, DealStatus
from apps.crm_api.models.github import GithubConnection
from apps.crm_api.models.lead import Lead, LeadStatus
from apps.crm_api.models.pipeline_stage import PipelineStage
from apps.crm_api.models.task import Task
from apps.crm_api.services.syncup import visible_rooms
from apps.crm_api.services.work import IST, Reach, reach_of, start_of, today, zone_of
from shared.auth_rbac import levels
from shared.auth_rbac.service import Principal
from shared.db.models.user import User
from shared.integrations import github

LIMIT = 25


class LookupError_(Exception):
    """Told to the model, so it can try differently or explain."""


@dataclass
class Ctx:
    db: AsyncSession
    p: Principal
    reach: Reach
    github: GithubConnection | None
    tz: tzinfo = IST
    sources: dict[str, dict[str, str]] = field(default_factory=dict)
    drafts: list[dict[str, Any]] = field(default_factory=list)

    def source(self, label: str, href: str) -> None:
        self.sources[href] = {"label": label, "href": href}


Run = Callable[..., Awaitable[dict[str, Any]]]


@dataclass(frozen=True)
class Tool:
    name: str
    doing: str  # shown while it runs
    description: str
    run: Run
    args: dict[str, dict[str, Any]]
    required: tuple[str, ...] = ()
    needs: tuple[str, ...] = ()  # permissions
    level: int = levels.EMPLOYEE
    github: bool = False

    def declaration(self) -> dict[str, Any]:
        d: dict[str, Any] = {"name": self.name, "description": self.description}
        if self.args:
            d["parameters"] = {
                "type": "object",
                "properties": self.args,
                **({"required": list(self.required)} if self.required else {}),
            }
        return d


def _like(text: str) -> str:
    return "%" + text.strip().replace("\\", "\\\\").replace("%", r"\%").replace("_", r"\_") + "%"


def _s(description: str, enum: list[str] | None = None) -> dict[str, Any]:
    return {"type": "string", "description": description, **({"enum": enum} if enum else {})}


def _day(moment: datetime | None, tz: tzinfo = IST) -> str | None:
    return moment.astimezone(tz).date().isoformat() if moment else None


async def _people(db: AsyncSession, p: Principal) -> dict[uuid.UUID, User]:
    rows = await db.execute(
        select(User).where(User.workspace_id == p.workspace_id, User.is_active.is_(True))
    )
    return {u.id: u for u in rows.scalars()}


def _name(u: User | None) -> str | None:
    return (u.full_name or u.email) if u else None


def _find(people: dict[uuid.UUID, User], who: str, me: uuid.UUID) -> User:
    if who.strip().lower() in ("me", "myself", "i"):
        return people[me]
    want = who.strip().lower()
    hits = [u for u in people.values() if want in (u.full_name or "").lower() or want == u.email]
    exact = [u for u in hits if (u.full_name or "").lower() == want]
    if len(exact or hits) == 1:
        return (exact or hits)[0]
    if not hits:
        raise LookupError_(f"Nobody called {who!r} is in this company's ORION")
    raise LookupError_(f"Several people match {who!r}: " + ", ".join(str(_name(u)) for u in hits))


# ── work ──────────────────────────────────────────────────────────────────
async def find_tasks(
    c: Ctx,
    who: str = "",
    stage: str = "",
    overdue: bool = False,
    due_within_days: int | None = None,
    priority: str = "",
    kind: str = "",
    text: str = "",
) -> dict[str, Any]:
    people = await _people(c.db, c.p)
    now = today(c.tz)
    q = select(Task).where(Task.workspace_id == c.p.workspace_id, c.reach.visible())
    if who.strip().lower() == "unassigned":
        q = q.where(Task.assigned_to.is_(None))
    elif who:
        q = q.where(Task.assigned_to == _find(people, who, c.p.user_id).id)
    if stage in ("todo", "in_progress", "review", "done"):
        q = q.where(Task.stage == stage)
    elif stage != "any":
        q = q.where(Task.stage != "done")
    if overdue:
        q = q.where(Task.due_date < now, Task.stage.in_(("todo", "in_progress")))
    if due_within_days is not None:
        last = now + timedelta(days=max(0, min(int(due_within_days), 366)))
        q = q.where(Task.due_date.between(now, last))
    if priority in ("low", "medium", "high"):
        q = q.where(Task.priority == priority)
    if kind in ("task", "bug"):
        q = q.where(Task.kind == kind)
    if text:
        q = q.where(or_(Task.title.ilike(_like(text)), Task.description.ilike(_like(text))))
    total = (await c.db.execute(select(func.count()).select_from(q.subquery()))).scalar_one()
    rows = (
        await c.db.execute(q.order_by(Task.due_date.asc().nulls_last(), Task.title).limit(LIMIT))
    ).scalars()
    c.source("Tasks", "/tasks")
    return {
        "total": total,
        "tasks": [
            {
                "title": t.title,
                "assignee": _name(people.get(t.assigned_to)) if t.assigned_to else "unassigned",
                "stage": t.stage,
                "priority": t.priority,
                "kind": t.kind,
                "due": t.due_date.isoformat() if t.due_date else None,
                "days_overdue": (now - t.due_date).days
                if t.due_date and t.due_date < now and t.stage in ("todo", "in_progress")
                else 0,
            }
            for t in rows
        ],
    }


async def team_workload(c: Ctx) -> dict[str, Any]:
    people = await _people(c.db, c.p)
    late = Task.due_date < today(c.tz)
    rows = await c.db.execute(
        select(
            Task.assigned_to,
            func.count().label("open"),
            func.count().filter(late, Task.stage != "review").label("overdue"),
            func.count().filter(Task.stage == "review").label("waiting"),
            func.count().filter(Task.priority == "high").label("high"),
        )
        .where(Task.workspace_id == c.p.workspace_id, Task.stage != "done", c.reach.visible())
        .group_by(Task.assigned_to)
        .order_by(func.count().desc())
        .limit(50)
    )
    c.source("Tasks", "/tasks")
    return {
        "people": [
            {
                "name": _name(people.get(r.assigned_to)) or "unassigned",
                "open_tasks": r.open,
                "overdue": r.overdue,
                "waiting_for_approval": r.waiting,
                "high_priority": r.high,
            }
            for r in rows
        ]
    }


async def work_sessions(c: Ctx) -> dict[str, Any]:
    from apps.crm_api.routers.sessions import list_sessions

    rows = await list_sessions(c.db, c.p)
    c.source("Sessions", "/sessions")
    keep = []
    for r in rows[:12]:
        progress = {
            k: v
            for k, v in r["progress"].items()
            if isinstance(v, (int, float, str)) or k in ("late_tasks", "people")
        }
        for row in [*progress.get("late_tasks", []), *progress.get("people", [])]:
            row.pop("id", None)
        keep.append(
            {
                "name": r["name"],
                "goal": r["goal"],
                "team": r["team"]["name"] if r["team"] else "whole company",
                "from": r["starts_on"],
                "to": r["ends_on"],
                "state": r["state"],
                "progress": progress,
            }
        )
    return {"total": len(rows), "sessions": keep}


async def performance(c: Ctx, who: str = "", days: int = 30) -> dict[str, Any]:
    from apps.crm_api.routers import performance as perf

    days = max(7, min(int(days), 365))
    if c.p.level < levels.MANAGER:
        if who and _find(await _people(c.db, c.p), who, c.p.user_id).id != c.p.user_id:
            raise LookupError_("The person asking may only see their own performance")
        data = await perf.mine(c.db, c.p, days)
        c.source("My work", "/panel")
        return {k: v for k, v in data.items() if k != "recent"}
    data = await perf.everyone(c.db, c.p, days)  # only people this caller may see
    c.source("Performance", "/panel")
    rows = [{k: v for k, v in r.items() if k != "id"} for r in data["people"]]
    if who:
        name = _name(_find(await _people(c.db, c.p), who, c.p.user_id))
        rows = [r for r in rows if r["name"] == name]
        if not rows:
            raise LookupError_(f"{name}'s performance isn't visible to the person asking")
    return {"from": data["from"], "to": data["to"], "people": rows[:60]}


async def calendar(c: Ctx, start: str = "", days: int = 7) -> dict[str, Any]:
    try:
        first = date.fromisoformat(start) if start else today(c.tz)
    except ValueError as exc:
        raise LookupError_("start must be a date like 2026-12-31") from exc
    end = first + timedelta(days=max(1, min(int(days), 62)))
    rows = (
        await c.db.execute(
            select(CalendarEvent)
            .where(
                CalendarEvent.workspace_id == c.p.workspace_id,
                CalendarEvent.start_at < start_of(end, c.tz),
                CalendarEvent.end_at > start_of(first, c.tz),
                or_(
                    CalendarEvent.room_id.is_(None), CalendarEvent.room_id.in_(visible_rooms(c.p))
                ),
            )
            .order_by(CalendarEvent.start_at)
            .limit(40)
        )
    ).scalars()
    c.source("Calendar", "/calendar")
    return {
        "from": first.isoformat(),
        "to": (end - timedelta(days=1)).isoformat(),
        "events": [
            {
                "title": e.title,
                "kind": e.kind,
                "starts": e.start_at.astimezone(c.tz).strftime("%a %d %b %Y %H:%M"),
                "ends": e.end_at.astimezone(c.tz).strftime("%H:%M"),
                "with": e.account,
                "location": e.location,
            }
            for e in rows
        ],
    }


# ── sales ─────────────────────────────────────────────────────────────────
def _deals(c: Ctx) -> ColumnElement[bool]:
    return Deal.workspace_id == c.p.workspace_id


async def sales_summary(c: Ctx) -> dict[str, Any]:
    stages = await c.db.execute(
        select(PipelineStage.name, func.count(Deal.id), func.coalesce(func.sum(Deal.amount), 0))
        .join(Deal, Deal.stage_id == PipelineStage.id)
        .where(_deals(c), Deal.status == DealStatus.OPEN)
        .group_by(PipelineStage.id, PipelineStage.name, PipelineStage.order)
        .order_by(PipelineStage.order)
    )
    since = datetime.now(UTC) - timedelta(days=30)
    closed = await c.db.execute(
        select(
            Deal.status,
            func.count(),
            func.coalesce(func.sum(func.coalesce(Deal.realized_revenue, Deal.amount)), 0),
        )
        .where(_deals(c), Deal.status != DealStatus.OPEN, Deal.closed_at >= since)
        .group_by(Deal.status)
    )
    leads = await c.db.execute(
        select(Lead.status, func.count())
        .where(Lead.workspace_id == c.p.workspace_id)
        .group_by(Lead.status)
    )
    sources = await c.db.execute(
        select(
            func.coalesce(Lead.source, "unknown"),
            func.count(),
            func.count().filter(Lead.status == LeadStatus.CONVERTED),
        )
        .where(Lead.workspace_id == c.p.workspace_id)
        .group_by(Lead.source)
        .order_by(func.count().desc())
        .limit(12)
    )
    c.source("Deals", "/deals")
    c.source("Leads", "/leads")
    return {
        "open_deals_by_stage": [{"stage": n, "deals": k, "amount": float(a)} for n, k, a in stages],
        "closed_in_last_30_days": [
            {"result": s.value, "deals": k, "amount": float(a)} for s, k, a in closed
        ],
        "leads_by_status": {s.value: k for s, k in leads},
        "lead_sources": [{"source": s, "leads": k, "converted": v} for s, k, v in sources],
    }


async def find_deals(
    c: Ctx, text: str = "", status: str = "OPEN", stage: str = "", sort: str = "amount"
) -> dict[str, Any]:
    q = (
        select(Deal, PipelineStage.name, Company.name, Contact.first_name, Contact.last_name)
        .join(PipelineStage, PipelineStage.id == Deal.stage_id)
        .outerjoin(Company, Company.id == Deal.company_id)
        .outerjoin(Contact, Contact.id == Deal.contact_id)
        .where(_deals(c))
    )
    if status in ("OPEN", "WON", "LOST"):
        q = q.where(Deal.status == DealStatus(status))
    if stage:
        q = q.where(PipelineStage.name.ilike(_like(stage)))
    if text:
        q = q.where(or_(Deal.name.ilike(_like(text)), Company.name.ilike(_like(text))))
    total = (
        await c.db.execute(select(func.count()).select_from(q.with_only_columns(Deal.id).subquery()))
    ).scalar_one()
    order = {
        "least_recently_updated": Deal.updated_at.asc(),
        "newest": Deal.created_at.desc(),
    }.get(sort, Deal.amount.desc())
    rows = await c.db.execute(q.order_by(order, Deal.id).limit(LIMIT))
    c.source("Deals", "/deals")
    now = datetime.now(UTC)
    return {
        "total": total,
        "deals": [
            {
                "name": d.name,
                "amount": float(d.amount),
                "stage": stage_name,
                "status": d.status.value,
                "company": company,
                "contact": f"{first} {last}".strip() if first else None,
                "created": _day(d.created_at, c.tz),
                "days_since_last_change": (now - d.updated_at).days,
                "lost_reason": d.lost_reason,
            }
            for d, stage_name, company, first, last in rows
        ],
    }


async def find_leads(
    c: Ctx, text: str = "", status: str = "", min_score: int = 0, who: str = ""
) -> dict[str, Any]:
    people = await _people(c.db, c.p)
    q = select(Lead).where(Lead.workspace_id == c.p.workspace_id, Lead.score >= int(min_score))
    if status in LeadStatus.__members__:
        q = q.where(Lead.status == LeadStatus(status))
    if who.strip().lower() == "unassigned":
        q = q.where(Lead.owner_id.is_(None))
    elif who:
        q = q.where(Lead.owner_id == _find(people, who, c.p.user_id).id)
    if text:
        q = q.where(
            or_(
                (Lead.first_name + " " + Lead.last_name).ilike(_like(text)),
                Lead.company_name.ilike(_like(text)),
                Lead.source.ilike(_like(text)),
            )
        )
    total = (await c.db.execute(select(func.count()).select_from(q.subquery()))).scalar_one()
    rows = (
        await c.db.execute(q.order_by(Lead.score.desc(), Lead.created_at.desc()).limit(LIMIT))
    ).scalars()
    c.source("Leads", "/leads")
    return {
        "total": total,
        "leads": [
            {
                "name": f"{x.first_name} {x.last_name}".strip(),
                "company": x.company_name,
                "status": x.status.value,
                "score": x.score,
                "source": x.source,
                "owner": _name(people.get(x.owner_id)) if x.owner_id else "unassigned",
                "email": x.email,
                "added": _day(x.created_at, c.tz),
            }
            for x in rows
        ],
    }


async def find_contacts(c: Ctx, text: str = "") -> dict[str, Any]:
    q = (
        select(Contact, Company.name)
        .outerjoin(Company, Company.id == Contact.company_id)
        .where(Contact.workspace_id == c.p.workspace_id)
    )
    if text:
        q = q.where(
            or_(
                (Contact.first_name + " " + Contact.last_name).ilike(_like(text)),
                Contact.email.ilike(_like(text)),
                Company.name.ilike(_like(text)),
            )
        )
    rows = await c.db.execute(q.order_by(Contact.first_name, Contact.last_name).limit(LIMIT))
    c.source("Contacts", "/contacts")
    return {
        "contacts": [
            {
                "name": f"{x.first_name} {x.last_name}".strip(),
                "title": x.title,
                "company": company,
                "email": x.email,
                "phone": x.phone,
            }
            for x, company in rows
        ]
    }


# ── drafts ────────────────────────────────────────────────────────────────
async def draft_task(
    c: Ctx,
    title: str,
    description: str = "",
    assignee: str = "",
    due: str = "",
    priority: str = "medium",
    kind: str = "task",
) -> dict[str, Any]:
    if len(c.drafts) >= 5:
        raise LookupError_("At most 5 task drafts in one answer")
    people = await _people(c.db, c.p)
    person = _find(people, assignee, c.p.user_id) if assignee else None
    if person and not c.reach.may_assign(person.id):
        raise LookupError_(f"The person asking can't give work to {_name(person)}")
    try:
        when = date.fromisoformat(due).isoformat() if due else None
    except ValueError as exc:
        raise LookupError_("due must be a date like 2026-12-31") from exc
    draft = {
        "title": title.strip()[:200] or "Untitled task",
        "description": description.strip()[:5000] or None,
        "assigned_to": str(person.id) if person else None,
        "assignee": _name(person),
        "due_date": when,
        "priority": priority if priority in ("low", "medium", "high") else "medium",
        "kind": kind if kind in ("task", "bug") else "task",
    }
    c.drafts.append(draft)
    return {"drafted": draft["title"], "note": "Not created yet: the person must press Create."}


# ── GitHub ────────────────────────────────────────────────────────────────
def readable(conn: GithubConnection | None) -> list[str]:
    """Full names of the repositories an Admin opened to Nova."""
    if conn is None or conn.status != "connected":
        return []
    allowed = set(conn.readable or [])
    return [r["name"] for r in conn.available if r["id"] in allowed]


def _repo(c: Ctx, repo: str) -> tuple[int, str]:
    names = readable(c.github)
    want = repo.strip().lower()
    hit = [n for n in names if n.lower() == want] or [
        n for n in names if n.lower().rsplit("/", 1)[-1] == want
    ]
    if not hit and not want and len(names) == 1:
        hit = names
    if len(hit) != 1 or c.github is None:
        raise LookupError_("Nova can only read these repositories: " + ", ".join(names))
    return c.github.installation_id, hit[0]


async def github_activity(c: Ctx, repo: str = "", days: int = 7) -> dict[str, Any]:
    inst, name = _repo(c, repo)
    days = max(1, min(int(days), 90))
    got = await github.activity(inst, name, datetime.now(UTC) - timedelta(days=days))
    c.source(name, f"{github.web_url()}/{name}")
    return {"repository": name, "last_days": days, **got}


async def github_issues(
    c: Ctx, repo: str = "", state: str = "open", label: str = ""
) -> dict[str, Any]:
    inst, name = _repo(c, repo)
    rows = await github.issues(inst, name, state if state in ("open", "closed", "all") else "open", label)
    c.source(f"{name} issues", f"{github.web_url()}/{name}/issues")
    return {"repository": name, "shown": len(rows), "issues": rows}


async def github_search_code(c: Ctx, text: str, repo: str = "") -> dict[str, Any]:
    inst, name = _repo(c, repo)
    c.source(name, f"{github.web_url()}/{name}")
    return {"repository": name, "matches": await github.search_code(inst, name, text)}


async def github_read(c: Ctx, path: str = "", repo: str = "") -> dict[str, Any]:
    inst, name = _repo(c, repo)
    got = await github.read_path(inst, name, path)
    c.source(f"{name}/{path}".rstrip("/"), f"{github.web_url()}/{name}/blob/HEAD/{path}".rstrip("/"))
    return {"repository": name, **got}


async def github_board(c: Ctx) -> dict[str, Any]:
    """Boards chosen for repositories Nova may read."""
    if c.github is None:
        raise LookupError_("GitHub isn't connected")
    allowed = set(c.github.readable or [])
    boards = {
        r["board"]: r.get("board_title") or f"Board {r['board']}"
        for r in c.github.chosen
        if r.get("board") and r["id"] in allowed
    }
    if not boards:
        raise LookupError_("No project board is connected to a repository Nova may read")
    names = {n.lower() for n in readable(c.github)}
    out = []
    for number, title in list(boards.items())[:3]:
        rows = await github.board_items(
            c.github.installation_id, c.github.account, c.github.account_type, number
        )
        # A board can hold cards from repositories Nova may not read.
        out.append(
            {
                "board": title,
                "cards": [r for r in rows if not r["repository"] or r["repository"].lower() in names],
            }
        )
        c.source(title, f"{github.web_url()}/{github.board_page(c.github.account, c.github.account_type, number)}")
    return {"boards": out}


REPO = _s("Repository name. Leave out when there is only one.")
WHO = _s('A person\'s name, "me", or "unassigned". Leave out for everyone.')
DAYS = {"type": "integer"}

TOOLS: tuple[Tool, ...] = (
    Tool(
        "find_tasks", "Looking at tasks",
        "List tasks the person can see, soonest due first. Finished tasks are left out unless stage is done or any.",
        find_tasks,
        {
            "who": WHO,
            "stage": _s("Stage", ["todo", "in_progress", "review", "done", "any"]),
            "overdue": {"type": "boolean", "description": "Only tasks past their due date"},
            "due_within_days": {"type": "integer", "description": "Due from today to this many days ahead (0 = today)"},
            "priority": _s("Priority", ["low", "medium", "high"]),
            "kind": _s("Kind", ["task", "bug"]),
            "text": _s("Words in the title or description"),
        },
        needs=("tasks:read",),
    ),
    Tool(
        "team_workload", "Adding up everyone's work",
        "Open, overdue, waiting and high-priority task counts for each person. Use for who is busy, free or behind.",
        team_workload, {}, needs=("tasks:read",),
    ),
    Tool(
        "work_sessions", "Checking sessions",
        "Work sessions (planned periods of work) with live progress, late tasks and how they're going.",
        work_sessions, {}, needs=("tasks:read",),
    ),
    Tool(
        "performance", "Checking on-time figures",
        "How much finished early, on time or late. Managers and above get the people they may see; others only themselves.",
        performance, {"who": _s("A person's name, or leave out"), "days": {**DAYS, "description": "How far back, 7 to 365"}},
        needs=("tasks:read",),
    ),
    Tool(
        "calendar", "Looking at the calendar", "Meetings and other calendar events.", calendar,
        {"start": _s("First day, YYYY-MM-DD. Default today."), "days": {**DAYS, "description": "How many days, default 7"}},
        needs=("tasks:read",),
    ),
    Tool(
        "sales_summary", "Adding up sales",
        "Totals: open deals by stage, won and lost in the last 30 days, leads by status and by source.",
        sales_summary, {}, needs=("deals:read", "leads:read"),
    ),
    Tool(
        "find_deals", "Looking at deals",
        "List deals. Sort by least_recently_updated to find deals going quiet.", find_deals,
        {
            "text": _s("Deal or company name"),
            "status": _s("Default OPEN", ["OPEN", "WON", "LOST", "ANY"]),
            "stage": _s("Pipeline stage name"),
            "sort": _s("Order", ["amount", "least_recently_updated", "newest"]),
        },
        needs=("deals:read",),
    ),
    Tool(
        "find_leads", "Looking at leads", "List leads, highest score first.", find_leads,
        {
            "text": _s("Name, company or source"),
            "status": _s("Status", ["NEW", "CONTACTED", "QUALIFIED", "DISQUALIFIED", "CONVERTED"]),
            "min_score": {"type": "integer", "description": "0 to 100"},
            "who": WHO,
        },
        needs=("leads:read",),
    ),
    Tool(
        "find_contacts", "Looking at contacts", "Find contacts by name, email or company.", find_contacts,
        {"text": _s("Name, email or company")}, needs=("contacts:read", "companies:read"),
    ),
    Tool(
        "draft_task", "Preparing a task",
        "Fill in a new task for the person to check and create with one click. Use when they ask to create, assign or follow up on something. Never say it was created.",
        draft_task,
        {
            "title": _s("Short and specific"), "description": _s("What to do and why"),
            "assignee": _s('A person\'s name or "me"'), "due": _s("YYYY-MM-DD"),
            "priority": _s("Priority", ["low", "medium", "high"]), "kind": _s("Kind", ["task", "bug"]),
        },
        required=("title",), needs=("tasks:write",),
    ),
    Tool(
        "github_activity", "Reading recent GitHub activity",
        "Recent commits and pull requests in a connected repository. Use for what changed, progress, or release notes.",
        github_activity, {"repo": REPO, "days": {**DAYS, "description": "1 to 90, default 7"}}, github=True,
    ),
    Tool(
        "github_issues", "Reading GitHub issues", "Issues in a connected repository.", github_issues,
        {"repo": REPO, "state": _s("Default open", ["open", "closed", "all"]), "label": _s("Only this label")},
        github=True,
    ),
    Tool(
        "github_board", "Reading the project board", "Cards on the connected GitHub project board, with their status.",
        github_board, {}, github=True,
    ),
    Tool(
        "github_search_code", "Searching the code", "Find where something is in a repository's code. Returns files and snippets.",
        github_search_code, {"text": _s("Exact words or names to look for"), "repo": REPO}, required=("text",), github=True,
    ),
    Tool(
        "github_read", "Reading files on GitHub", "Read one file, or list a folder (empty path = top folder).", github_read,
        {"path": _s("Path, such as src/app.py"), "repo": REPO}, github=True,
    ),
)  # fmt: skip
BY_NAME = {t.name: t for t in TOOLS}


def offered(p: Principal, conn: GithubConnection | None) -> list[Tool]:
    """The lookups this person may use. The model never hears of the others."""
    has_github = bool(readable(conn))
    return [
        t
        for t in TOOLS
        if p.level >= t.level and all(n in p.permissions for n in t.needs) and (has_github or not t.github)
    ]


async def context(db: AsyncSession, p: Principal, conn: GithubConnection | None) -> Ctx:
    return Ctx(
        db=db,
        p=p,
        reach=await reach_of(db, p),
        github=conn,
        tz=await zone_of(db, p.workspace_id, p.user_id),
    )


__all__ = ["BY_NAME", "TOOLS", "Ctx", "LookupError_", "Tool", "context", "offered", "readable"]
