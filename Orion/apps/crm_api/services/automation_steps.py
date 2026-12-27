"""The steps an automation can really do, and the ones it can't yet.

Each step renders its settings with the run's data ("{{lead.first_name}}"), then
either does the thing (live) or says what it would do (test). A step that only
touches ORION's database commits together with the run's progress, so it can't
happen twice. One that reaches outside (`external`) is marked as started first:
if the process dies midway ORION stops rather than send it again.
"""

from __future__ import annotations

import asyncio
import json
import re
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.automation import AutomationCard
from apps.crm_api.models.calendar_event import CalendarEvent
from apps.crm_api.models.company import Company
from apps.crm_api.models.contact import Contact
from apps.crm_api.models.deal import Deal
from apps.crm_api.models.github import GithubCommit, GithubIssueRow, GithubPull
from apps.crm_api.models.lead import Lead, LeadStatus
from apps.crm_api.models.mail import MailMessage
from apps.crm_api.models.pipeline_stage import PipelineStage
from apps.crm_api.models.task import Task
from apps.crm_api.services import automation_secrets as secrets
from apps.crm_api.services.work import IST, today, zone_of
from shared.auth_rbac import levels
from shared.auth_rbac.service import AuthService
from shared.db.models.user import User
from shared.integrations import gemini
from shared.net.egress import EgressError, guarded_request
from shared.notifications import email as mail

TRIGGERS = {
    "Lead Created": "lead", "Lead Updated": "lead", "Lead Status Changed": "lead",
    "Deal Created": "deal", "Deal Stage Changed": "deal", "Deal Won": "deal", "Deal Lost": "deal",
    "Contact Created": "contact", "Contact Updated": "contact",
    "Task Created": "task", "Task Completed": "task",
    # From GitHub, as it happens (its webhooks), in the repositories an Admin chose.
    "Pull Request Opened": "pull", "Pull Request Merged": "pull",
    "GitHub Issue Opened": "issue", "Commits Pushed": "commit",
    # From the company inbox, as ORION reads each new email.
    "Email Received": "email",
    "Scheduled Trigger": "", "MCP Server Trigger": "",
}  # fmt: skip
LOGIC = {"Condition", "Filter", "Wait / Delay", "Wait for Approval", "Stop Workflow"}
#: Ready-made choices. Any schedule `schedule_slot` understands works, such as
#: "Every 2 hours", "Every weekday at 18:30" or "Every Mon, Thu at 9:00 AM".
SCHEDULES = (
    "Every hour", "Every 4 hours", "Every day at 9:00 AM", "Every weekday at 9:00 AM",
    "Every Monday at 9:00 AM", "Every Friday at 5:00 PM", "First day of every month at 9:00 AM",
)  # fmt: skip
#: Who sees a "Post to dashboard" card: the lowest access level that does.
AUDIENCES = {
    "Owners and Admins": levels.ADMIN, "Managers and above": levels.MANAGER,
    "Team Leads and above": levels.TEAM_LEAD, "Everyone": levels.EMPLOYEE,
}  # fmt: skip
CARDS_KEPT = 20  # per automation
RECORDS: dict[str, Any] = {
    "lead": Lead, "deal": Deal, "contact": Contact, "task": Task,
    "pull": GithubPull, "issue": GithubIssueRow, "commit": GithubCommit,
    "email": MailMessage,
}  # fmt: skip
PLACES = {"lead": "/leads", "deal": "/deals", "contact": "/contacts", "task": "/tasks", "email": "/inbox"}
_VAR = re.compile(r"\{\{\s*([\w. ]+?)\s*\}\}")


class StepError(Exception):
    """Said to the person in the run's results. `retry`: trying later may work."""

    def __init__(self, message: str, *, retry: bool = False) -> None:
        super().__init__(message)
        self.retry = retry


@dataclass
class Done:
    said: str
    href: str | None = None
    output: str | None = None
    data: dict[str, Any] | None = None


# ── data ──────────────────────────────────────────────────────────────────
def key_of(field: str) -> str:
    """"Lead Score" and "lead.score" are the same field."""
    k = re.sub(r"[\s_]+", "_", field.strip().lower())
    head, _, rest = k.partition("_")
    return f"{head}.{rest}" if "." not in k and rest and head in {*RECORDS, "owner", "nova", "github"} else k


def render(text: str | None, data: dict[str, Any]) -> str:
    def fill(m: re.Match[str]) -> str:
        value = data.get(key_of(m[1]))
        return "" if value is None else str(value)

    return _VAR.sub(fill, text or "").strip()


# ── schedules ─────────────────────────────────────────────────────────────
_DAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
_CLOCK = re.compile(r"(\d{1,2}):(\d{2})(?:\s*([ap])\.?m\.?)?", re.I)


def _clock(text: str) -> tuple[int, int] | None:
    m = _CLOCK.fullmatch(text.strip())
    if not m:
        return None
    hour, minute = int(m[1]), int(m[2])
    if m[3]:
        if not 1 <= hour <= 12:
            return None
        hour = hour % 12 + (12 if m[3].lower() == "p" else 0)
    return (hour, minute) if hour < 24 and minute < 60 else None


def _weekdays(text: str) -> set[int] | None:
    found: set[int] = set()
    for word in re.split(r"\s*(?:,|\band\b)\s*", text.strip().lower()):
        day = next((i for i, d in enumerate(_DAYS) if len(word) >= 3 and d.startswith(word)), None)
        if day is None:
            return None
        found.add(day)
    return found or None


def schedule_slot(schedule: str, now: datetime, tz: Any = IST) -> datetime | None:
    """The latest time, up to `now`, this schedule was due, on the clock of `tz`
    (the company's time zone; India time when it has none).
    None: not a schedule ORION understands."""
    s, now = " ".join(str(schedule or "").split()), now.astimezone(tz)
    if m := re.fullmatch(r"Every (15|30) minutes", s, re.I):
        n = int(m[1])
        return now.replace(minute=now.minute - now.minute % n, second=0, microsecond=0)
    if s.lower() == "every hour" or (m := re.fullmatch(r"Every (\d{1,2}) hours", s, re.I)):
        n = int(m[1]) if m else 1
        if not 1 <= n <= 12:
            return None
        t = now.replace(minute=0, second=0, microsecond=0)
        return t.replace(hour=t.hour - t.hour % n)
    head, sep, at = s.rpartition(" at ")
    clock = _clock(at) if sep else None
    if clock is None:
        return None
    low = head.lower()
    if low == "every day":
        ok: Callable[[datetime], bool] = lambda d: True  # noqa: E731
    elif low == "every weekday":
        ok = lambda d: d.weekday() < 5  # noqa: E731
    elif low == "first day of every month":
        ok = lambda d: d.day == 1  # noqa: E731
    elif m := re.fullmatch(r"every month on day (\d{1,2})", low):
        day = int(m[1])
        if not 1 <= day <= 28:
            return None
        ok = lambda d: d.day == day  # noqa: E731
    elif low.startswith("every ") and (days := _weekdays(low[6:])):
        ok = lambda d: d.weekday() in days  # noqa: E731
    else:
        return None
    t = now.replace(hour=clock[0], minute=clock[1], second=0, microsecond=0)
    for _ in range(62):
        if t <= now and ok(t):
            return t
        t -= timedelta(days=1)
    return None


async def load(
    db: AsyncSession, workspace_id: uuid.UUID, kind: str, record_id: uuid.UUID
) -> tuple[str, dict[str, Any]] | None:
    """The record as it is now: (its name, the values steps can use)."""
    model = RECORDS[kind]
    r = (
        await db.execute(select(model).where(model.id == record_id, model.workspace_id == workspace_id))
    ).scalar_one_or_none()
    if r is None:
        return None

    async def named(m: Any, ident: uuid.UUID | None) -> Any:
        return await db.get(m, ident) if ident else None

    d: dict[str, Any] = {"today": today().isoformat()}
    owner: User | None = None
    if kind in ("lead", "contact"):
        name = f"{r.first_name} {r.last_name}".strip()
        d |= {f"{kind}.first_name": r.first_name, f"{kind}.last_name": r.last_name,
              f"{kind}.name": name, f"{kind}.email": r.email, f"{kind}.phone": r.phone}  # fmt: skip
        if kind == "lead":
            owner = await named(User, r.owner_id)
            d |= {"lead.company": r.company_name, "lead.source": r.source, "lead.score": r.score,
                  "lead.status": r.status.value}  # fmt: skip
        else:
            company = await named(Company, r.company_id)
            d |= {"contact.title": r.title, "contact.company": company.name if company else None}
    elif kind == "deal":
        name = r.name
        stage, company, contact = (
            await named(PipelineStage, r.stage_id), await named(Company, r.company_id), await named(Contact, r.contact_id)
        )  # fmt: skip
        d |= {"deal.name": r.name, "deal.amount": float(r.amount), "deal.status": r.status.value,
              "deal.stage": stage.name if stage else None, "deal.company": company.name if company else None,
              "deal.contact": f"{contact.first_name} {contact.last_name}".strip() if contact else None,
              "deal.email": contact.email if contact else None}  # fmt: skip
        owner = await named(User, r.created_by)
    elif kind in ("pull", "issue", "commit"):
        d |= {"github.repo": r.repo, f"{kind}.url": r.url}
        if kind == "pull":
            name = f"#{r.number} {r.title}"
            d |= {"pull.number": r.number, "pull.title": r.title, "pull.author": r.author, "pull.state": r.state,
                  "pull.branch": r.head, "pull.base": r.base, "pull.merged": "yes" if r.merged_at else "no"}  # fmt: skip
        elif kind == "issue":
            name = f"#{r.number} {r.title}"
            d |= {"issue.number": r.number, "issue.title": r.title, "issue.author": r.author, "issue.state": r.state,
                  "issue.labels": ", ".join(r.labels or [])}  # fmt: skip
        else:
            name = r.title or r.sha[:7]
            d |= {"commit.title": r.title, "commit.message": r.message, "commit.sha": r.sha[:7],
                  "commit.author": r.author_name or r.author_login, "commit.branch": r.branch}  # fmt: skip
        linked = await named(Task, r.task_id)  # the ORION task it names, if any
        if linked is not None:
            owner = await named(User, linked.assigned_to)
            d |= {"task.title": linked.title, "task.id": str(linked.id)}
    elif kind == "email":
        name = r.subject or "(no subject)"
        d |= {"email.from": r.from_email, "email.name": r.from_name or r.from_email, "email.subject": r.subject,
              "email.body": r.body[:4000], "email.tag": r.tag, "email.domain": r.from_email.rpartition("@")[2],
              "email.words": len(r.body.split())}  # fmt: skip
    else:
        name = r.title
        owner = await named(User, r.assigned_to)
        d |= {"task.title": r.title, "task.priority": r.priority, "task.stage": r.stage,
              "task.kind": r.kind, "task.due": r.due_date.isoformat() if r.due_date else None}  # fmt: skip
    if owner:
        d |= {"owner.name": owner.full_name or owner.email, "owner.email": owner.email, "owner.id": str(owner.id)}
    return name[:300], d


def matches(rules: list[dict[str, Any]], data: dict[str, Any]) -> tuple[bool, str]:
    """Do the conditions hold? Also says what was compared."""
    result, said = True, []
    for i, rule in enumerate(rules):
        actual, want = data.get(key_of(str(rule.get("field", "")))), render(str(rule.get("value", "")), data)
        a, w, op = str("" if actual is None else actual).strip().lower(), want.lower(), rule.get("operator")
        if op in ("greater_than", "less_than"):
            try:
                x, y = float(a), float(w)
                hit = x > y if op == "greater_than" else x < y
            except ValueError:
                hit = False
        else:
            hit = {"equals": a == w, "not_equals": a != w, "contains": w in a}.get(str(op), False)
        result = hit if i == 0 else (result or hit) if rule.get("join") == "OR" else (result and hit)
        said.append(f"{rule.get('field')} is {actual if actual not in (None, '') else 'empty'}")
    return result, ", ".join(said) or "No conditions"


async def person(db: AsyncSession, ws: uuid.UUID, who: str, data: dict[str, Any]) -> User | None:
    """A teammate by name or email; "Record owner" is whoever owns the record."""
    who = render(who, data).strip()
    if not who or who.lower() == "unassigned":
        return None
    if who.lower() in ("record owner", "lead owner", "deal owner", "owner"):
        if not data.get("owner.id"):
            return None
        found = await db.get(User, uuid.UUID(data["owner.id"]))
        return found if found and found.is_active and found.workspace_id == ws else None
    rows = list(
        (
            await db.execute(
                select(User).where(
                    User.workspace_id == ws, User.is_active.is_(True),
                    (func.lower(User.full_name) == who.lower()) | (func.lower(User.email) == who.lower()),
                )
            )
        ).scalars()
    )  # fmt: skip
    if len(rows) != 1:
        raise StepError(f"{'Nobody' if not rows else 'More than one person'} here is called {who}")
    return rows[0]


# ── actions ───────────────────────────────────────────────────────────────
@dataclass
class Ctx:
    db: AsyncSession
    workspace_id: uuid.UUID
    data: dict[str, Any]
    record_type: str | None
    record_id: uuid.UUID | None
    live: bool
    automation_id: str = ""
    automation_name: str = ""
    #: Whose access "Ask your data" uses: the Admin who last saved the workflow.
    run_as: uuid.UUID | None = None
    run_id: uuid.UUID | None = None

    def text(self, value: Any) -> str:
        return render(str(value or ""), self.data)


async def _record(c: Ctx, kind: str) -> Any:
    if c.record_type != kind or c.record_id is None:
        raise StepError(f"This step needs a {kind}, but this automation started from {c.record_type or 'a schedule'}")
    r = await c.db.get(RECORDS[kind], c.record_id)
    if r is None or r.workspace_id != c.workspace_id:
        raise StepError(f"That {kind} was deleted")
    return r


async def create_task(c: Ctx, cfg: dict[str, Any]) -> Done:
    title = c.text(cfg.get("taskTitle"))[:200]
    if not title:
        raise StepError("The task has no title")
    who = await person(c.db, c.workspace_id, str(cfg.get("assignee") or ""), c.data)
    days = cfg.get("dueInDays")
    due = today() + timedelta(days=max(0, min(int(days), 365))) if days not in (None, "") else None
    to = f" for {who.full_name or who.email}" if who else ", not given to anyone"
    when = f", due {due:%d %b}" if due else ""
    if not c.live:
        return Done(f"Would create “{title}”{to}{when}")
    priority = str(cfg.get("priority") or "medium").lower()
    task = Task(
        workspace_id=c.workspace_id, title=title, description=c.text(cfg.get("message")) or None,
        assigned_to=who.id if who else None, due_date=due,
        priority=priority if priority in ("urgent", "high", "medium", "low") else "medium",
        lead_id=c.record_id if c.record_type == "lead" else None,
        deal_id=c.record_id if c.record_type == "deal" else None,
    )  # fmt: skip
    c.db.add(task)
    await c.db.flush()
    return Done(f"Created “{title}”{to}{when}", "/tasks")


async def github_issue(c: Ctx, cfg: dict[str, Any]) -> Done:
    """An ORION task with its GitHub issue, kept in step both ways (services/github_sync.py)."""
    from apps.crm_api.services import github_sync

    title = c.text(cfg.get("issueTitle"))[:200]
    if not title:
        raise StepError("The issue has no title")
    conn = await github_sync.connection_of(c.db, c.workspace_id)
    open_to = [github_sync.chosen_repo(conn, r["id"]) for r in conn.chosen] if conn else []
    repos = [r for r in open_to if r]
    if not repos:
        raise StepError("GitHub isn't connected, or no repository is open for issues. An Admin sets it up on the GitHub page")
    want = c.text(cfg.get("repo")).lower()
    repo = next((r for r in repos if r["name"].lower() == want), None) if want else repos[0] if len(repos) == 1 else None
    if repo is None:
        raise StepError(f"Choose a repository: {', '.join(r['name'] for r in repos[:5])}" if not want else f"{cfg.get('repo')} isn't open for issues")
    who = await person(c.db, c.workspace_id, str(cfg.get("assignee") or ""), c.data)
    kind = "bug" if str(cfg.get("issueType") or "").lower() == "bug" else "task"
    if not c.live:
        return Done(f"Would open the issue “{title}” in {repo['name']}" + (f" for {who.full_name or who.email}" if who else ""))
    priority = str(cfg.get("priority") or "medium").lower()
    task = Task(
        workspace_id=c.workspace_id, title=title, description=c.text(cfg.get("message")) or None,
        assigned_to=who.id if who else None, kind=kind,
        priority=priority if priority in ("urgent", "high", "medium", "low") else "medium",
    )  # fmt: skip
    c.db.add(task)
    await c.db.flush()
    link = await github_sync.link_task(c.db, task, int(repo["id"]), c.run_as)
    if link is None:
        raise StepError(f"{repo['name']} isn't open for issues")
    github_sync.send_after_commit(c.db, link.id)
    return Done(f"Opened the issue “{title}” in {repo['name']}", f"/tasks?task={task.id}", data={"task.title": title, "task.id": str(task.id)})


async def assign_lead(c: Ctx, cfg: dict[str, Any]) -> Done:
    who = await person(c.db, c.workspace_id, str(cfg.get("assignee") or ""), c.data)
    if who is None:
        raise StepError("Choose who to give the lead to")
    lead, name = await _record(c, "lead"), who.full_name or who.email
    if not c.live:
        return Done(f"Would give the lead to {name}")
    lead.owner_id = who.id
    return Done(f"Gave the lead to {name}", "/leads", data={"owner.name": name, "owner.email": who.email, "owner.id": str(who.id)})


async def update_lead(c: Ctx, cfg: dict[str, Any]) -> Done:
    want = str(cfg.get("status") or "").upper()
    if want not in ("NEW", "CONTACTED", "QUALIFIED", "DISQUALIFIED"):  # converting needs its own form
        raise StepError("Choose the new status: New, Contacted, Qualified or Disqualified")
    lead = await _record(c, "lead")
    if not c.live:
        return Done(f"Would change the lead’s status to {want.title()}")
    lead.status = LeadStatus(want)
    return Done(f"Changed the lead’s status to {want.title()}", "/leads", data={"lead.status": want})


async def change_stage(c: Ctx, cfg: dict[str, Any]) -> Done:
    from apps.crm_api.services.deal import DealService

    name = c.text(cfg.get("stage"))
    stage = (
        await c.db.execute(
            select(PipelineStage).where(
                PipelineStage.workspace_id == c.workspace_id, func.lower(PipelineStage.name) == name.lower()
            )
        )
    ).scalar_one_or_none()
    if stage is None:
        raise StepError(f"There is no deal stage called {name or '(empty)'}")
    if stage.is_lost:
        raise StepError("Moving a deal to lost needs a reason, so a person has to do it")
    deal = await _record(c, "deal")
    if not c.live:
        return Done(f"Would move the deal to {stage.name}")
    await DealService(c.db, c.workspace_id).transition_stage(
        deal.id, stage_id=stage.id, lost_reason=None, actor_id=None
    )
    return Done(f"Moved the deal to {stage.name}", "/deals", data={"deal.stage": stage.name})


async def calendar_event(c: Ctx, cfg: dict[str, Any]) -> Done:
    title = c.text(cfg.get("subject"))[:200] or "Follow-up"
    days, hour = int(cfg.get("dueInDays") or 1), int(cfg.get("hour") or 10)
    tz = await zone_of(c.db, c.workspace_id)  # the workspace's zone (IST unless set)
    day = datetime.now(tz).date() + timedelta(days=max(0, min(days, 365)))
    start = datetime(day.year, day.month, day.day, max(0, min(hour, 23)), tzinfo=tz).astimezone(UTC)
    when = f"{start.astimezone(tz):%d %b at %H:%M %Z}"
    if not c.live:
        return Done(f"Would add “{title}” to the calendar on {when}")
    c.db.add(
        CalendarEvent(workspace_id=c.workspace_id, title=title, start_at=start,
                      end_at=start + timedelta(minutes=30), notes=c.text(cfg.get("message")) or None)
    )  # fmt: skip
    return Done(f"Added “{title}” to the calendar on {when}", "/calendar")


def email_ready() -> bool:
    return mail.email_ready()


def _smtp(to: str, subject: str, body: str) -> None:  # replaced in tests
    """Through AakaarIO's mail relay when it is set up, else ORION's own SMTP."""
    mail.send_email(to, subject, body)


async def _send_from_mailbox(c: Ctx, to: str, subject: str, body: str) -> Done:
    """From the company's connected mailbox (the Inbox page), so it comes from
    the company's own address and replies come back to that inbox."""
    from apps.crm_api.services import mail as inbox  # it starts automations, so it imports us
    from shared.integrations import mailbox as mb

    box = await inbox.company_box(c.db, c.workspace_id)
    if box is None:
        raise StepError("No company mailbox is connected. Connect one on the Inbox page, or send from ORION's address")
    try:
        await asyncio.to_thread(
            mb.send, inbox.server_of(box), from_address=box.address, from_name=box.display_name or "",
            to=to, subject=subject, body=body,
        )  # fmt: skip
    except mb.MailboxError as exc:
        raise StepError(str(exc), retry=exc.again) from exc
    return Done(f"Emailed {to} from {box.address}: “{subject}”", output=body[:2000])


async def send_email(c: Ctx, cfg: dict[str, Any]) -> Done:
    """To one address or person, or to several (separated by commas): each gets
    their own copy, and nobody sees who else it went to."""
    asked = [t.strip() for t in re.split(r"[,;\n]", c.text(cfg.get("to"))) if t.strip()]
    if len(asked) > MAX_RECIPIENTS:
        raise StepError(f"One step can email {MAX_RECIPIENTS} people at most")
    # Every address is worked out before anything is sent, so a wrong one stops it all.
    to_all: list[str] = []
    for one in asked or [""]:
        address = await _address(c, one)
        if address.lower() not in [a.lower() for a in to_all]:
            to_all.append(address)
    if len(to_all) == 1:
        return await _send_one(c, cfg, to_all[0])
    sent = 0
    for address in to_all:
        try:
            last = await _send_one(c, cfg, address)
        except StepError as exc:
            if not sent:
                raise
            # Not tried again: those who have it would get it twice.
            raise StepError(f"Sent to {sent} of {len(to_all)}, then stopped at {address}: {exc}") from exc
        sent += 1
    return Done(f"{'Emailed' if c.live else 'Would email'} {len(to_all)} people: {', '.join(to_all)}"[:400], output=last.output)


MAX_RECIPIENTS = 20


async def _address(c: Ctx, to: str) -> str:
    if to and "@" not in to:
        # A person here, by name ("Meera Iyer", "Record owner"): their address.
        who = await person(c.db, c.workspace_id, to, c.data)
        if who is None:
            raise StepError(f"{to} isn’t an email address, or the name of someone here, to send to")
        to = who.email
    if not re.fullmatch(r"[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+", to):
        raise StepError(f"{'There is no email address' if not to else to + ' isn’t an email address'} to send to")
    return to


async def _send_one(c: Ctx, cfg: dict[str, Any], to: str) -> Done:
    subject, body = " ".join(c.text(cfg.get("subject")).split())[:200], c.text(cfg.get("message"))
    own = str(cfg.get("sendFrom") or "").lower() == "mailbox"  # from the company's own address
    if not c.live:
        return Done(
            f"Would email {to}: “{subject}”" + (" from the company mailbox" if own else ""), output=body[:2000]
        )
    if own:
        return await _send_from_mailbox(c, to, subject, body)
    if not email_ready():
        # ORION has no mail service of its own here: the company's mailbox sends it, if there is one.
        from apps.crm_api.services import mail as inbox

        if await inbox.company_box(c.db, c.workspace_id) is not None:
            return await _send_from_mailbox(c, to, subject, body)
        raise StepError("Email isn't set up on this server yet, so nothing was sent")
    try:
        await asyncio.to_thread(_smtp, to, subject, body)
    except mail.MailRefused as exc:
        raise StepError("The mail server refused this email") from exc
    except (mail.MailUnavailable, OSError) as exc:
        raise StepError("The mail server couldn't be reached", retry=True) from exc
    return Done(f"Emailed {to}: “{subject}”", output=body[:2000])


async def _post(method: str, url: str, headers: dict[str, str], body: bytes | None) -> tuple[int, str]:
    def go() -> tuple[int, str]:
        status, _, raw = guarded_request(
            method, url, headers=headers, content=body, timeout=15.0, max_bytes=200_000, follow_redirects=False
        )
        return status, raw.decode("utf-8", "replace")

    try:
        return await asyncio.to_thread(go)
    except EgressError as exc:
        raise StepError("That address couldn't be reached, or isn't a public one", retry=True) from exc


def _body(template: str, data: dict[str, Any]) -> str:
    """Fill a JSON body so a quote or line break in a name can't break or extend it."""
    try:
        parsed = json.loads(template)
    except ValueError:
        return render(template, data)

    def walk(x: Any) -> Any:
        if isinstance(x, str):
            return render(x, data)
        if isinstance(x, dict):
            return {k: walk(v) for k, v in x.items()}
        return [walk(v) for v in x] if isinstance(x, list) else x

    return json.dumps(walk(parsed), ensure_ascii=False)


async def http_request(c: Ctx, cfg: dict[str, Any]) -> Done:
    method, url = str(cfg.get("method") or "POST").upper(), c.text(cfg.get("url"))
    if method not in ("GET", "POST", "PUT", "PATCH", "DELETE") or not url.startswith("https://"):
        raise StepError("Use an address that starts with https://")
    host = url.split("/")[2]
    try:
        headers = {str(k): str(v) for k, v in json.loads(secrets.reveal(cfg.get("headers")) or "{}").items()}
    except (ValueError, AttributeError) as exc:
        raise StepError("The headers aren't valid JSON") from exc
    body = _body(str(cfg.get("body") or ""), c.data) if method != "GET" else ""
    if not c.live:
        return Done(f"Would send {method} to {host}", output=body[:2000] or None)
    status, text = await _post(method, url, {"Content-Type": "application/json", **headers}, body.encode() or None)
    if status >= 400:
        raise StepError(f"{host} answered {status}", retry=status >= 500 or status == 429)
    return Done(f"{host} answered {status}", output=text[:2000], data={"response.text": text[:4000]})


async def slack(c: Ctx, cfg: dict[str, Any]) -> Done:
    url, message = secrets.reveal(cfg.get("url")).strip(), c.text(cfg.get("message"))
    if not url.startswith("https://hooks.slack.com/"):
        raise StepError("Add the Slack channel's incoming webhook address (https://hooks.slack.com/…)")
    if not message:
        raise StepError("The message is empty")
    if not c.live:
        return Done("Would post to Slack", output=message[:2000])
    status, _ = await _post("POST", url, {"Content-Type": "application/json"}, json.dumps({"text": message}).encode())
    if status >= 400:
        raise StepError(f"Slack answered {status}", retry=status >= 500 or status == 429)
    return Done("Posted to Slack", output=message[:2000])


async def nova_writes(c: Ctx, cfg: dict[str, Any]) -> Done:
    ask = c.text(cfg.get("message"))
    if not ask:
        raise StepError("Tell Nova what to write")
    if not gemini.configured():
        raise StepError("Nova isn't set up on this server yet")
    if not c.live:
        return Done("Would ask Nova to write it. Use it in later steps as {{nova.text}}", output=ask[:2000])
    facts = "\n".join(f"{k}: {v}" for k, v in c.data.items() if v not in (None, "") and not k.endswith(".id"))
    from apps.crm_api.services import nova  # it builds on this module

    try:
        text = await nova.writes(c.workspace_id, ask, facts)
    except gemini.ModelError as exc:
        raise StepError(str(exc), retry="used up" not in str(exc)) from exc
    if not text:
        raise StepError("Nova didn't write anything", retry=True)
    return Done("Nova wrote the text", output=text[:4000], data={"nova.text": text[:4000]})


async def ask_data(c: Ctx, cfg: dict[str, Any]) -> Done:
    """Answer a question from the company's own data, with one person's access."""
    question = c.text(cfg.get("question"))
    if not question:
        raise StepError("Write the question to ask")
    if not gemini.configured():
        raise StepError("Nova isn't set up on this server yet")
    if c.run_as is None:
        raise StepError("Save this automation again so ORION knows whose access to use")
    p = await AuthService(c.db, c.workspace_id).load_principal(c.run_as)
    if p is None or p.workspace_id != c.workspace_id:
        raise StepError(
            "The person who set this up no longer has an account here. "
            "An Admin needs to save it again"
        )
    who = await c.db.get(User, p.user_id)
    name = (who.full_name or who.email) if who else "their"
    from apps.crm_api.services import nova  # it builds on this module

    try:
        answer = await nova.report(p, question)
    except gemini.ModelError as exc:
        raise StepError(str(exc), retry="used up" not in str(exc)) from exc
    if not answer:
        raise StepError("Nova couldn't find an answer", retry=True)
    answer = answer[:6000]
    return Done(
        f"Answered from the company's data, with {name}'s access. Use it as {{{{data.answer}}}}",
        output=answer[:4000],
        data={"data.answer": answer, "data.question": question[:500]},
    )


EMAIL_TAGS = {"spam": "spam", "dummy": "a dummy message", "inbox": "a real email"}


async def mark_email(c: Ctx, cfg: dict[str, Any]) -> Done:
    """ORION's own note on the email. The mailbox is not touched, and a person can undo it."""
    tag = str(cfg.get("tag") or "").strip().lower()
    if tag not in EMAIL_TAGS:
        raise StepError("Choose what to mark it as: Spam, Dummy or Inbox")
    if not c.live:
        return Done(f"Would mark the email as {EMAIL_TAGS[tag]}")
    m = await _record(c, "email")
    m.tag, m.tagged_by = tag, "automation"
    m.tag_reason = None if tag == "inbox" else f"Marked by the automation {c.automation_name or ''}".strip()[:300]
    return Done(f"Marked the email as {EMAIL_TAGS[tag]}", "/inbox", data={"email.tag": tag})


async def draft_reply(c: Ctx, cfg: dict[str, Any]) -> Done:
    """A reply that waits in the inbox for a person to read and send. With no
    text of its own, Nova writes it from the email."""
    from apps.crm_api.services import mail as inbox  # it starts automations, so it imports us

    text_, guidance = c.text(cfg.get("message")).strip(), c.text(cfg.get("guidance")).strip()
    if not text_ and not gemini.configured():
        raise StepError("Write the reply's text: Nova isn't set up on this server to write it")
    if not c.live:
        return Done(
            "Would draft a reply for a person to approve" + ("" if text_ else ", written by Nova"),
            output=text_[:2000] or None,
        )
    m = await _record(c, "email")
    if m.tag != "inbox":
        return Done(f"No reply drafted: the email is marked as {EMAIL_TAGS.get(m.tag, m.tag)}")
    by = "automation"
    if not text_:
        try:
            text_, by = await inbox.write_with_nova(m, guidance), "nova"
        except gemini.ModelError as exc:
            raise StepError(str(exc), retry="used up" not in str(exc)) from exc
        if not text_:
            raise StepError("Nova didn't write anything", retry=True)
    await inbox.draft(c.db, m, body=text_, written_by=by, automation_name=(c.automation_name or "Automation")[:120])
    return Done(
        f"Drafted a reply to {m.from_email}. It waits in the inbox for someone to send it",
        "/inbox?view=waiting", output=text_[:2000], data={"reply.text": text_[:4000]},
    )  # fmt: skip


async def post_card(c: Ctx, cfg: dict[str, Any]) -> Done:
    title = c.text(cfg.get("cardTitle")).strip()[:200]
    body = c.text(cfg.get("message")).strip()[:8000]
    if not title or not body:
        raise StepError("Give the card a title and text")
    who = str(cfg.get("audience") or "Owners and Admins")
    audience = AUDIENCES.get(who)
    if audience is None:
        raise StepError("Choose who sees the card")
    if not c.live:
        return Done(f"Would post “{title}” to the dashboard for {who.lower()}", output=body[:2000])
    c.db.add(
        AutomationCard(
            workspace_id=c.workspace_id, automation_id=c.automation_id[:64],
            automation_name=(c.automation_name or "Automation")[:120], title=title, body=body,
            audience=audience, run_id=c.run_id,
        )
    )  # fmt: skip
    await c.db.flush()
    mine = (
        AutomationCard.workspace_id == c.workspace_id,
        AutomationCard.automation_id == c.automation_id[:64],
    )
    keep = (
        select(AutomationCard.id)
        .where(*mine)
        .order_by(AutomationCard.created_at.desc(), AutomationCard.id.desc())
        .limit(CARDS_KEPT)
    )
    await c.db.execute(delete(AutomationCard).where(*mine, AutomationCard.id.not_in(keep)))
    said = f"Posted “{title}” to the dashboard for {who.lower()}"
    return Done(said, href="/dashboard", output=body[:2000])


Act = Callable[[Ctx, dict[str, Any]], Awaitable[Done]]


@dataclass(frozen=True)
class Action:
    run: Act
    needs: tuple[str, ...]  # settings it can't work without
    record: str = ""  # works only on this kind of record
    external: bool = False


ACTIONS: dict[str, Action] = {
    "Create Task": Action(create_task, ("taskTitle",)),
    "Assign Lead": Action(assign_lead, ("assignee",), "lead"),
    "Update Lead": Action(update_lead, ("status",), "lead"),
    "Change Deal Stage": Action(change_stage, ("stage",), "deal"),
    "Create Calendar Event": Action(calendar_event, ("subject",)),
    "Send Email": Action(send_email, ("to", "subject", "message"), external=True),
    "Send Slack Notification": Action(slack, ("url", "message"), external=True),
    "HTTP Request": Action(http_request, ("url",), external=True),
    "AI / Nova Action": Action(nova_writes, ("message",), external=True),
    "Ask Your Data": Action(ask_data, ("question",), external=True),
    "Post to Dashboard": Action(post_card, ("cardTitle", "message")),
    "Create GitHub Issue": Action(github_issue, ("issueTitle",), external=True),
    "Mark Email": Action(mark_email, ("tag",), "email"),
    "Draft Email Reply": Action(draft_reply, (), "email"),
}
#: Steps that change records or reach outside ORION. Someone who builds only
#: their own automations (automations:own) needs automations:act for these;
#: the rest (Ask Your Data, Nova writing, dashboard cards, conditions, waits)
#: only read or report.
CHANGES: frozenset[str] = frozenset({
    "Create Task", "Assign Lead", "Update Lead", "Change Deal Stage", "Create Calendar Event",
    "Send Email", "Send Slack Notification", "HTTP Request", "Create GitHub Issue", "Mark Email",
})  # fmt: skip


# ── checking a workflow ───────────────────────────────────────────────────
def problems(
    nodes: list[dict[str, Any]], edges: list[dict[str, Any]], mailbox: bool | None = None
) -> list[dict[str, str]]:
    """Why this workflow can't run, if it can't. Each names its step.
    `mailbox`: is the company's own mailbox connected (None: not known here)."""
    out: list[dict[str, str]] = []

    def bad(node: dict[str, Any] | None, message: str) -> None:
        out.append({"node": str(node["id"]) if node else "", "message": message})

    ids = {n["id"]: n for n in nodes}
    triggers = [n for n in nodes if n.get("category") == "trigger"]
    if len(triggers) != 1:
        bad(None, "Add one trigger" if not triggers else "Use only one trigger")
        return out
    start, outgoing = triggers[0], {i: [e for e in edges if e["source"] == i and e["target"] in ids] for i in ids}
    record = TRIGGERS.get(start["type"])
    if record is None:
        bad(start, f"“{start['type']}” isn't available yet")
    when = str((start.get("config") or {}).get("schedule") or "")
    if start["type"] == "Scheduled Trigger" and schedule_slot(when, datetime.now(UTC)) is None:
        bad(start, "Choose when it runs")
    if len(nodes) == 1:
        bad(start, "Add a step after the trigger")
    reached, todo = set(), [start["id"]]
    while todo:
        i = todo.pop()
        if i not in reached:
            reached.add(i)
            todo += [e["target"] for e in outgoing[i]]
    path: set[str] = set()
    clear: set[str] = set()

    def loops(i: str) -> bool:
        if i in path:
            return True
        if i in clear:
            return False
        path.add(i)
        found = any(loops(e["target"]) for e in outgoing[i])
        path.discard(i)
        clear.add(i)
        return found

    if loops(start["id"]):
        bad(None, "The steps go round in a circle")
    for n in nodes:
        kind, cfg, title = n["type"], n.get("config") or {}, n.get("title") or n["type"]
        if n is start:
            continue
        if n["id"] not in reached:
            bad(n, f"“{title}” isn't connected")
        if kind in ("Condition", "Filter"):
            rules = cfg.get("conditions") or []
            if not rules or any(not str(r.get("field") or "").strip() for r in rules):
                bad(n, f"“{title}” needs a condition")
            labels = {e.get("label") for e in outgoing[n["id"]]}
            if kind == "Condition" and "TRUE" not in labels and "FALSE" not in labels:
                bad(n, f"“{title}” needs a Yes or No path")
        elif kind == "Wait / Delay":
            if not cfg.get("delayValue") or cfg.get("delayUnit") not in ("minutes", "hours", "days"):
                bad(n, f"“{title}” needs a length of time")
        elif kind in LOGIC:
            pass
        elif action := ACTIONS.get(kind):
            missing = [x for x in action.needs if not str(cfg.get(x) or "").strip()]
            if missing:
                bad(n, f"“{title}” isn't filled in")
            if action.record and record is not None and action.record != record:
                bad(n, f"“{title}” works on a {action.record}, but this starts from {record or 'a schedule'}")
            own = str((n.get("config") or {}).get("sendFrom") or "").lower() == "mailbox"
            if kind == "Send Email" and own and mailbox is False:
                bad(n, "No company mailbox is connected. Connect one on the Inbox page, or send from ORION's address")
            # With ORION's own email not set up, a connected company mailbox sends it instead.
            if kind == "Send Email" and not own and not mailbox and not email_ready():
                bad(n, "Email isn't set up on this server yet. Connect the company mailbox on the Inbox page to send from it")
            if kind in ("AI / Nova Action", "Ask Your Data") and not gemini.configured():
                bad(n, "Nova isn't set up on this server yet")
            if kind == "Post to Dashboard" and cfg.get("audience") not in (None, "", *AUDIENCES):
                bad(n, f"“{title}” needs to say who sees the card")
        else:
            bad(n, f"“{kind}” isn't available yet")
        if kind != "Condition" and len(outgoing[n["id"]]) > 1:
            bad(n, f"“{title}” can lead to one step only. Use a Condition to split")
    return out


__all__ = [
    "ACTIONS", "AUDIENCES", "CHANGES", "LOGIC", "PLACES", "RECORDS", "SCHEDULES", "TRIGGERS", "Ctx", "Done",
    "StepError", "email_ready", "key_of", "load", "matches", "problems", "render", "schedule_slot",
]  # fmt: skip
