"""Company page: everything about your own company in one place, live.

GET    /api/v1/company/overview      plan, seats, usage, headline numbers, latest events
GET    /api/v1/company/people        levels, departments, teams, people and who is active
GET    /api/v1/company/work          tasks by person and team, sessions and their progress
GET    /api/v1/company/connectors    integrations, GitHub, API keys, webhooks, AakaarIO events
GET    /api/v1/company/documents     Vault folders and recent files (Owner-only folders as counts)
GET    /api/v1/company/ai            AI calls, tokens and estimated cost by month, model and job
GET    /api/v1/company/spend         monthly spend: expenses + plan + AI, by category
POST   /api/v1/company/expenses      add an expense
PATCH  /api/v1/company/expenses/{id} change one
DELETE /api/v1/company/expenses/{id} remove one

Owners and Admins only: it shows spending and everyone's work. Every number is
computed from the live tables on each request; nothing here is cached or made up.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import uuid
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Annotated, Any
from urllib.parse import quote, urlsplit

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import and_, false, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.automation import AutomationRun
from apps.crm_api.models.github import GithubConnection
from apps.crm_api.models.nova import NovaModelUsage, NovaUsage
from apps.crm_api.models.task import Task, TaskStatus
from apps.crm_api.models.team import Team, TeamMember
from apps.crm_api.models.vault import VaultFile, VaultFolder
from apps.crm_api.models.work_session import SessionReport, WorkSession
from apps.crm_api.services.work import current_zone, today
from shared.audit.service import AuditService
from shared.auth_rbac import levels, step_up
from shared.auth_rbac.service import Principal
from shared.config.settings import get_settings
from shared.db.models.aegis import Department
from shared.db.models.api_key import ApiKey
from shared.db.models.audit import AuditLog
from shared.db.models.company_document import CompanyDocument, CompanyDocumentBlob
from shared.db.models.company_expense import CompanyExpense
from shared.db.models.ingested_event import IngestedEvent
from shared.db.models.integration_connection import IntegrationConnection
from shared.db.models.invite import WorkspaceInvite
from shared.db.models.user import User
from shared.db.models.webhook import WebhookSubscription
from shared.db.models.workspace import Workspace
from shared.db.models.workspace_setting import WorkspaceSetting
from shared.db.session import get_session
from shared.security.vault import VaultError, open_file, seal_file

router = APIRouter(prefix="/api/v1/company", tags=["company"])

Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
AdminUp = Annotated[Principal, Depends(levels.require_level(levels.ADMIN))]

PLAN_LABEL = {"orion_basic": "ORION Basic", "orion_pro": "ORION Pro", "orion_trial": "Trial"}
# ₹ a month, GST included (the ORION price book).
PLAN_MONTHLY_INR = {"orion_basic": 800, "orion_pro": 1800}
PLAN_YEARLY_INR = {"orion_basic": 8000, "orion_pro": 18000}
CATEGORIES = (
    "Software",
    "Infrastructure",
    "AI & APIs",
    "Marketing",
    "Salaries",
    "Office",
    "Travel",
    "Other",
)
SIGN_INS = ("user.authenticated", "user.sso_signed_in")
# Too frequent to be news on the Company page.
QUIET = ("user.login_code_sent",)


# ── helpers ───────────────────────────────────────────────────────────────
def _month(d: date) -> date:
    return d.replace(day=1)


def _months_back(n: int, end: date | None = None) -> list[date]:
    m = _month(end or today())
    out = []
    for _ in range(n):
        out.append(m)
        m = _month(m - timedelta(days=1))
    return list(reversed(out))


def _price(model: str) -> tuple[float, float]:
    """US$ per 1M tokens (in, out) for a model, matched by the longest prefix."""
    prices = get_settings().ai_prices
    best = max((k for k in prices if model.startswith(k)), key=len, default=None)
    return prices[best] if best else (0.30, 2.50)


def _ai_usd(model: str, tokens_in: int, tokens_out: int) -> float:
    p_in, p_out = _price(model)
    return (tokens_in * p_in + tokens_out * p_out) / 1_000_000


def _inr(amount: float | Decimal, currency: str) -> float:
    value = float(amount)
    return value * get_settings().usd_to_inr if currency == "USD" else value


def _plan_monthly_inr(ws: Workspace) -> float:
    if not ws.plan:
        return 0.0
    ent = ws.entitlements or {}
    if str(ent.get("period") or ent.get("billing") or "").startswith("year"):
        return PLAN_YEARLY_INR.get(ws.plan, 0) / 12
    return float(PLAN_MONTHLY_INR.get(ws.plan, 0))


async def _workspace(db: AsyncSession, p: Principal) -> Workspace:
    ws = await db.get(Workspace, p.workspace_id)
    if ws is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Workspace not found")
    return ws


async def _names(db: AsyncSession, p: Principal) -> dict[uuid.UUID, str]:
    rows = await db.execute(
        select(User.id, User.full_name, User.email).where(User.workspace_id == p.workspace_id)
    )
    return {r.id: (r.full_name or r.email) for r in rows}


async def _ai_by_month(db: AsyncSession, p: Principal, since: date) -> dict[date, float]:
    rows = await db.execute(
        select(
            NovaModelUsage.month,
            NovaModelUsage.model,
            func.sum(NovaModelUsage.tokens_in),
            func.sum(NovaModelUsage.tokens_out),
        )
        .where(NovaModelUsage.workspace_id == p.workspace_id, NovaModelUsage.month >= since)
        .group_by(NovaModelUsage.month, NovaModelUsage.model)
    )
    usd: dict[date, float] = defaultdict(float)
    for month, model, t_in, t_out in rows:
        usd[_month(month)] += _ai_usd(model, int(t_in or 0), int(t_out or 0))
    return usd


async def _expenses_by_month(db: AsyncSession, p: Principal, since: date) -> dict[date, float]:
    rows = await db.execute(
        select(CompanyExpense.spent_on, CompanyExpense.amount, CompanyExpense.currency).where(
            CompanyExpense.workspace_id == p.workspace_id, CompanyExpense.spent_on >= since
        )
    )
    total: dict[date, float] = defaultdict(float)
    for spent_on, amount, currency in rows:
        total[_month(spent_on)] += _inr(amount, currency)
    return total


async def _count(db: AsyncSession, stmt: Any) -> int:
    return int((await db.execute(stmt)).scalar_one() or 0)


def _start(d: date) -> datetime:
    """Midnight in India: "today" and "this month" follow the company's clock."""
    return datetime.combine(d, datetime.min.time(), tzinfo=current_zone())


def _when(at: datetime | date | None) -> str | None:
    return at.isoformat() if at else None


# ── company logo ──────────────────────────────────────────────────────────
LOGO_KEY = "company_logo"
LOGO_MAX_BYTES = 300_000
# The file's first bytes must match what it claims to be.
LOGO_MAGIC = {
    "image/png": (b"\x89PNG\r\n\x1a\n",),
    "image/jpeg": (b"\xff\xd8\xff",),
    "image/webp": (b"RIFF",),
}


async def _logo(db: AsyncSession, workspace_id: uuid.UUID) -> str | None:
    row = (
        await db.execute(
            select(WorkspaceSetting).where(
                WorkspaceSetting.workspace_id == workspace_id, WorkspaceSetting.key == LOGO_KEY
            )
        )
    ).scalar_one_or_none()
    value = row.value if row else None
    return value.get("data") if isinstance(value, dict) else None


class LogoIn(BaseModel):
    data_url: str = Field(min_length=30, max_length=420_000)

    @field_validator("data_url")
    @classmethod
    def _image(cls, value: str) -> str:
        head, _, body = value.partition(",")
        kind = head.removeprefix("data:").removesuffix(";base64")
        if not head.startswith("data:") or not head.endswith(";base64") or kind not in LOGO_MAGIC:
            raise ValueError("Use a PNG, JPEG or WebP image")
        try:
            raw = base64.b64decode(body, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValueError("That image couldn't be read") from exc
        if len(raw) > LOGO_MAX_BYTES:
            raise ValueError("Use an image under 300 KB")
        if not raw.startswith(LOGO_MAGIC[kind]) or (kind == "image/webp" and raw[8:12] != b"WEBP"):
            raise ValueError("That file isn't the image type it says it is")
        return value


@router.put("/logo")
async def set_logo(payload: LogoIn, db: Db, p: AdminUp) -> dict[str, str | None]:
    row = (
        await db.execute(
            select(WorkspaceSetting).where(
                WorkspaceSetting.workspace_id == p.workspace_id, WorkspaceSetting.key == LOGO_KEY
            )
        )
    ).scalar_one_or_none()
    value = {"data": payload.data_url, "updated_at": datetime.now(UTC).isoformat()}
    if row is None:
        db.add(WorkspaceSetting(workspace_id=p.workspace_id, key=LOGO_KEY, value=value))
    else:
        row.value = value
    await db.flush()
    await AuditService(db, p.workspace_id).record(
        action="company.logo_changed",
        entity_type="workspace",
        entity_id=p.workspace_id,
        actor_id=p.user_id,
    )
    return {"logo": payload.data_url}


@router.delete("/logo", status_code=status.HTTP_204_NO_CONTENT)
async def remove_logo(db: Db, p: AdminUp) -> None:
    row = (
        await db.execute(
            select(WorkspaceSetting).where(
                WorkspaceSetting.workspace_id == p.workspace_id, WorkspaceSetting.key == LOGO_KEY
            )
        )
    ).scalar_one_or_none()
    if row is not None:
        await db.delete(row)
        await AuditService(db, p.workspace_id).record(
            action="company.logo_removed",
            entity_type="workspace",
            entity_id=p.workspace_id,
            actor_id=p.user_id,
        )


# ── overview ──────────────────────────────────────────────────────────────
EVENT_LABEL = {
    "user.authenticated": "signed in",
    "user.sso_signed_in": "signed in through AakaarIO",
    "user.registered": "joined",
    "access.invited": "invited someone",
    "access.invite_accepted": "accepted an invitation",
    "user.password_changed": "changed their password",
    "user.email_changed": "changed their email",
    "user.name_changed": "changed their name",
    "company.expense_added": "added an expense",
    "company.expense_changed": "changed an expense",
    "company.expense_removed": "removed an expense",
    "company.logo_changed": "changed the company logo",
    "company.logo_removed": "removed the company logo",
    "company.document_added": "added a document",
    "company.document_opened": "opened a document",
    "company.document_access_changed": "changed who can see a document",
    "company.document_removed": "removed a document",
}


@router.get("/overview")
async def overview(db: Db, p: AdminUp) -> dict[str, Any]:
    ws = await _workspace(db, p)
    ent = ws.entitlements or {}
    day = today()
    month = _month(day)
    now = datetime.now(UTC)
    wid = p.workspace_id

    people_total = await _count(
        db,
        select(func.count())
        .select_from(User)
        .where(User.workspace_id == wid, User.is_active.is_(True)),
    )
    active_today = await _count(
        db,
        select(func.count(func.distinct(AuditLog.actor_id))).where(
            AuditLog.workspace_id == wid,
            AuditLog.action.in_(SIGN_INS),
            AuditLog.created_at >= _start(day),
        ),
    )
    task_counts = (
        await db.execute(
            select(
                func.count().filter(Task.status == TaskStatus.OPEN),
                func.count().filter(and_(Task.status == TaskStatus.OPEN, Task.due_date < day)),
                func.count().filter(
                    and_(
                        Task.status == TaskStatus.COMPLETED,
                        Task.completed_at >= _start(month),
                    )
                ),
            ).where(Task.workspace_id == wid)
        )
    ).one()
    active_sessions = await _count(
        db,
        select(func.count())
        .select_from(WorkSession)
        .where(
            WorkSession.workspace_id == wid,
            WorkSession.closed_at.is_(None),
            WorkSession.starts_on <= day,
            WorkSession.ends_on >= day,
        ),
    )
    connections = (
        await db.execute(
            select(
                func.count(),
                func.count().filter(
                    and_(
                        IntegrationConnection.status == "connected",
                        or_(
                            IntegrationConnection.last_check_ok.is_(None),
                            IntegrationConnection.last_check_ok.is_(True),
                        ),
                    )
                ),
            ).where(IntegrationConnection.workspace_id == wid)
        )
    ).one()
    github = (
        await db.execute(
            select(func.count(), func.count().filter(GithubConnection.status == "active")).where(
                GithubConnection.workspace_id == wid
            )
        )
    ).one()
    documents = await _count(
        db,
        select(func.count())
        .select_from(VaultFile)
        .where(VaultFile.workspace_id == wid, VaultFile.deleted_at.is_(None)),
    ) + await _count(
        db,
        select(func.count())
        .select_from(CompanyDocument)
        .where(CompanyDocument.workspace_id == wid),
    )
    teams = await _count(db, select(func.count()).select_from(Team).where(Team.workspace_id == wid))
    nova_used = await _count(
        db,
        select(func.coalesce(func.sum(NovaUsage.questions), 0)).where(
            NovaUsage.workspace_id == wid, NovaUsage.month == month
        ),
    )
    runs_used = await _count(
        db,
        select(func.count())
        .select_from(AutomationRun)
        .where(
            AutomationRun.workspace_id == wid,
            AutomationRun.created_at >= _start(month),
        ),
    )
    ai_inr = (await _ai_by_month(db, p, month)).get(month, 0.0) * get_settings().usd_to_inr
    expenses_inr = (await _expenses_by_month(db, p, month)).get(month, 0.0)
    plan_inr = _plan_monthly_inr(ws)

    names = await _names(db, p)
    recent_rows = (
        (
            await db.execute(
                select(AuditLog)
                .where(AuditLog.workspace_id == wid, AuditLog.action.not_in(QUIET))
                .order_by(AuditLog.created_at.desc())
                .limit(12)
            )
        )
        .scalars()
        .all()
    )
    recent = [
        {
            "at": _when(r.created_at),
            "who": names.get(r.actor_id, "ORION") if r.actor_id else "ORION",
            "what": EVENT_LABEL.get(r.action, r.action.replace("_", " ").replace(".", ": ")),
        }
        for r in recent_rows
    ]
    expires = ws.plan_expires_at
    return {
        "workspace": {
            "id": str(ws.id),
            "name": ws.name,
            "plan": ws.plan,
            "plan_label": PLAN_LABEL.get(ws.plan or "", ws.plan or "No plan"),
            "expires_at": _when(expires),
            "days_left": (expires - now).days if expires else None,
            "plan_monthly_inr": round(plan_inr, 2),
            "logo": await _logo(db, wid),
        },
        "seats": {"used": people_total, "limit": ent.get("max_users")},
        "usage": {
            "nova_questions": {"used": nova_used, "limit": ent.get("nova_queries")},
            "automation_runs": {"used": runs_used, "limit": ent.get("automation_runs")},
        },
        "kpis": {
            "spend_month_inr": round(expenses_inr + plan_inr + ai_inr, 2),
            "ai_cost_month_inr": round(ai_inr, 2),
            "open_tasks": int(task_counts[0]),
            "overdue_tasks": int(task_counts[1]),
            "done_this_month": int(task_counts[2]),
            "active_sessions": active_sessions,
            "people_total": people_total,
            "people_active_today": active_today,
            "connectors_total": int(connections[0]) + int(github[0]),
            "connectors_ok": int(connections[1]) + int(github[1]),
            "documents": documents,
            "teams": teams,
        },
        "recent": recent,
        "updated_at": now.isoformat(),
    }


# ── people ────────────────────────────────────────────────────────────────
@router.get("/people")
async def people(db: Db, p: AdminUp) -> dict[str, Any]:
    wid = p.workspace_id
    day = today()
    month_start = _start(_month(day))
    users = (
        (
            await db.execute(
                select(User)
                .where(User.workspace_id == wid)
                .order_by(User.level.desc(), User.full_name)
            )
        )
        .scalars()
        .all()
    )
    seen_rows = await db.execute(
        select(AuditLog.actor_id, func.max(AuditLog.created_at))
        .where(AuditLog.workspace_id == wid, AuditLog.action.in_(SIGN_INS))
        .group_by(AuditLog.actor_id)
    )
    last_seen: dict[uuid.UUID | None, datetime] = {row[0]: row[1] for row in seen_rows}
    work = {
        r.assigned_to: r
        for r in await db.execute(
            select(
                Task.assigned_to,
                func.count().filter(Task.status == TaskStatus.OPEN).label("open"),
                func.count()
                .filter(and_(Task.status == TaskStatus.OPEN, Task.due_date < day))
                .label("overdue"),
                func.count()
                .filter(and_(Task.status == TaskStatus.COMPLETED, Task.completed_at >= month_start))
                .label("done"),
            )
            .where(Task.workspace_id == wid, Task.assigned_to.is_not(None))
            .group_by(Task.assigned_to)
        )
    }
    by_level: dict[int, int] = defaultdict(int)
    rows = []
    for u in users:
        if u.is_active:
            by_level[u.level] += 1
        seen = last_seen.get(u.id)
        w = work.get(u.id)
        rows.append(
            {
                "id": str(u.id),
                "name": u.full_name or u.email,
                "email": u.email,
                "level": u.level,
                "level_name": levels.LEVEL_NAMES[u.level],
                "active": u.is_active,
                "last_seen": _when(seen),
                "active_today": bool(seen and seen >= _start(day)),
                "open_tasks": int(w.open) if w else 0,
                "overdue_tasks": int(w.overdue) if w else 0,
                "done_this_month": int(w.done) if w else 0,
            }
        )
    names = {u.id: (u.full_name or u.email) for u in users}
    team_rows = (
        (await db.execute(select(Team).where(Team.workspace_id == wid).order_by(Team.name)))
        .scalars()
        .all()
    )
    members: dict[uuid.UUID, list[dict[str, str]]] = defaultdict(list)
    for m in (await db.execute(select(TeamMember).where(TeamMember.workspace_id == wid))).scalars():
        members[m.team_id].append({"name": names.get(m.user_id, "—"), "role": m.role})
    departments = await db.execute(
        select(Department.id, Department.name, func.count(Team.id))
        .outerjoin(Team, Team.department_id == Department.id)
        .where(Department.workspace_id == wid)
        .group_by(Department.id, Department.name)
        .order_by(Department.name)
    )
    invites = await _count(
        db,
        select(func.count())
        .select_from(WorkspaceInvite)
        .where(WorkspaceInvite.workspace_id == wid, WorkspaceInvite.status == "pending"),
    )
    return {
        "by_level": [
            {"level": lv, "name": levels.LEVEL_NAMES[lv], "count": by_level.get(lv, 0)}
            for lv in sorted(levels.LEVEL_NAMES, reverse=True)
        ],
        "departments": [{"id": str(d), "name": n, "teams": int(c)} for d, n, c in departments],
        "teams": [
            {
                "id": str(t.id),
                "name": t.name,
                "description": t.description,
                "members": members.get(t.id, []),
            }
            for t in team_rows
        ],
        "invites_pending": invites,
        "people": rows,
    }


# ── work ──────────────────────────────────────────────────────────────────
@router.get("/work")
async def work(db: Db, p: AdminUp) -> dict[str, Any]:
    wid = p.workspace_id
    day = today()
    names = await _names(db, p)
    team_of: dict[uuid.UUID, str] = {}
    teams = {
        t.id: t.name
        for t in (await db.execute(select(Team).where(Team.workspace_id == wid))).scalars()
    }
    for m in (await db.execute(select(TeamMember).where(TeamMember.workspace_id == wid))).scalars():
        team_of.setdefault(m.user_id, teams.get(m.team_id, ""))

    by_team: dict[str, dict[str, int]] = defaultdict(lambda: {"open": 0, "overdue": 0})
    for assignee, n_open, n_late in await db.execute(
        select(
            Task.assigned_to,
            func.count(),
            func.count().filter(Task.due_date < day),
        )
        .where(Task.workspace_id == wid, Task.status == TaskStatus.OPEN)
        .group_by(Task.assigned_to)
    ):
        team = team_of.get(assignee, "No team") if assignee else "Unassigned"
        by_team[team]["open"] += int(n_open)
        by_team[team]["overdue"] += int(n_late)

    overdue = (
        (
            await db.execute(
                select(Task)
                .where(
                    Task.workspace_id == wid, Task.status == TaskStatus.OPEN, Task.due_date < day
                )
                .order_by(Task.due_date)
                .limit(10)
            )
        )
        .scalars()
        .all()
    )
    progress = {
        sid: (int(total), int(done))
        for sid, total, done in await db.execute(
            select(
                Task.session_id,
                func.count(),
                func.count().filter(Task.status == TaskStatus.COMPLETED),
            )
            .where(Task.workspace_id == wid, Task.session_id.is_not(None))
            .group_by(Task.session_id)
        )
    }
    sessions = (
        (
            await db.execute(
                select(WorkSession)
                .where(WorkSession.workspace_id == wid)
                .order_by(WorkSession.closed_at.is_not(None), WorkSession.ends_on.desc())
                .limit(12)
            )
        )
        .scalars()
        .all()
    )
    session_names = {s.id: s.name for s in sessions}
    reports = (
        (
            await db.execute(
                select(SessionReport)
                .where(SessionReport.workspace_id == wid)
                .order_by(SessionReport.as_of.desc())
                .limit(8)
            )
        )
        .scalars()
        .all()
    )
    return {
        "by_team": [
            {"team": k, **v} for k, v in sorted(by_team.items(), key=lambda kv: -kv[1]["open"])
        ],
        "overdue": [
            {
                "id": str(t.id),
                "title": t.title,
                "due": _when(t.due_date),
                "days_late": (day - t.due_date).days if t.due_date else 0,
                "who": names.get(t.assigned_to, "Unassigned") if t.assigned_to else "Unassigned",
            }
            for t in overdue
        ],
        "sessions": [
            {
                "id": str(s.id),
                "name": s.name,
                "team": teams.get(s.team_id, "") if s.team_id else "",
                "starts_on": _when(s.starts_on),
                "ends_on": _when(s.ends_on),
                "state": "closed"
                if s.closed_at
                else (
                    "active"
                    if s.starts_on <= day <= s.ends_on
                    else ("upcoming" if s.starts_on > day else "overdue")
                ),
                "tasks": progress.get(s.id, (0, 0))[0],
                "done": progress.get(s.id, (0, 0))[1],
            }
            for s in sessions
        ],
        "reports": [
            {
                "session": session_names.get(r.session_id, "Session"),
                "kind": r.kind,
                "week": r.week,
                "as_of": _when(r.as_of),
            }
            for r in reports
        ],
    }


# ── connectors ────────────────────────────────────────────────────────────
@router.get("/connectors")
async def connectors(db: Db, p: AdminUp) -> dict[str, Any]:
    wid = p.workspace_id
    since = datetime.now(UTC) - timedelta(days=30)
    integrations = (
        (
            await db.execute(
                select(IntegrationConnection)
                .where(IntegrationConnection.workspace_id == wid)
                .order_by(IntegrationConnection.provider)
            )
        )
        .scalars()
        .all()
    )
    github = (
        (await db.execute(select(GithubConnection).where(GithubConnection.workspace_id == wid)))
        .scalars()
        .all()
    )
    keys = (
        (
            await db.execute(
                select(ApiKey).where(ApiKey.workspace_id == wid).order_by(ApiKey.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    hooks = (
        (
            await db.execute(
                select(WebhookSubscription).where(WebhookSubscription.workspace_id == wid)
            )
        )
        .scalars()
        .all()
    )
    ingest = (
        await db.execute(
            select(
                func.count(),
                func.count().filter(IngestedEvent.status == "failed"),
                func.max(IngestedEvent.occurred_at),
            ).where(IngestedEvent.workspace_id == wid, IngestedEvent.occurred_at >= since)
        )
    ).one()
    return {
        "integrations": [
            {
                "provider": c.provider,
                "status": c.status,
                "account": c.external_account,
                "connected_at": _when(c.connected_at),
                "last_check_at": _when(c.last_check_at),
                "healthy": c.status == "connected" and c.last_check_ok is not False,
                "error": c.last_error if c.last_check_ok is False else None,
            }
            for c in integrations
        ],
        "github": [
            {
                "account": g.account,
                "status": g.status,
                "repos": [r.get("full_name") or r.get("name") for r in (g.chosen or [])][:20],
            }
            for g in github
        ],
        "api_keys": [
            {
                "name": k.name,
                "prefix": k.key_prefix,
                "scope": k.scope.value if hasattr(k.scope, "value") else str(k.scope),
                "active": k.is_active,
                "last_used_at": _when(k.last_used_at),
            }
            for k in keys
        ],
        "webhooks": [
            {
                "host": urlsplit(h.url).hostname or "",
                "events": list(h.event_types or []),
                "active": h.is_active,
            }
            for h in hooks
        ],
        "aakaario_events": {
            "last_30_days": int(ingest[0]),
            "failed": int(ingest[1]),
            "last_at": _when(ingest[2]),
        },
    }


# ── documents ─────────────────────────────────────────────────────────────
@router.get("/documents")
async def documents(db: Db, p: AdminUp) -> dict[str, Any]:
    wid = p.workspace_id
    owner = p.level >= levels.OWNER
    stats = {
        fid: (int(n), int(size or 0))
        for fid, n, size in await db.execute(
            select(VaultFile.folder_id, func.count(), func.sum(VaultFile.size))
            .where(VaultFile.workspace_id == wid, VaultFile.deleted_at.is_(None))
            .group_by(VaultFile.folder_id)
        )
    }
    folders = (
        (
            await db.execute(
                select(VaultFolder)
                .where(VaultFolder.workspace_id == wid)
                .order_by(VaultFolder.name)
            )
        )
        .scalars()
        .all()
    )
    visible = {f.id for f in folders if owner or not f.owner_only}
    folder_name = {f.id: f.name for f in folders}
    recent = (
        (
            await db.execute(
                select(VaultFile)
                .where(
                    VaultFile.workspace_id == wid,
                    VaultFile.deleted_at.is_(None),
                    VaultFile.folder_id.in_(visible) if visible else false(),
                )
                .order_by(VaultFile.created_at.desc())
                .limit(10)
            )
        )
        .scalars()
        .all()
    )
    names = await _names(db, p)
    return {
        "folders": [
            {
                "id": str(f.id),
                "name": f.name if f.id in visible else "Owner-only folder",
                "private": f.id not in visible,
                "files": stats.get(f.id, (0, 0))[0],
                "size": stats.get(f.id, (0, 0))[1],
            }
            for f in folders
        ],
        "total_files": sum(n for n, _ in stats.values()),
        "total_size": sum(s for _, s in stats.values()),
        "recent": [
            {
                "name": f.name,
                "size": f.size,
                "folder": folder_name.get(f.folder_id, ""),
                "by": names.get(f.created_by, "") if f.created_by else "",
                "at": _when(f.created_at),
            }
            for f in recent
        ],
    }


# ── AI & API cost ─────────────────────────────────────────────────────────
@router.get("/ai")
async def ai(db: Db, p: AdminUp, months: Annotated[int, Query(ge=1, le=12)] = 6) -> dict[str, Any]:
    wid = p.workspace_id
    rate = get_settings().usd_to_inr
    window = _months_back(months)
    rows = (
        await db.execute(
            select(
                NovaModelUsage.month,
                NovaModelUsage.model,
                NovaModelUsage.job,
                func.sum(NovaModelUsage.calls),
                func.sum(NovaModelUsage.failed),
                func.sum(NovaModelUsage.tokens_in),
                func.sum(NovaModelUsage.tokens_out),
                func.sum(NovaModelUsage.ms),
            )
            .where(NovaModelUsage.workspace_id == wid, NovaModelUsage.month >= window[0])
            .group_by(NovaModelUsage.month, NovaModelUsage.model, NovaModelUsage.job)
        )
    ).all()
    by_month: dict[date, dict[str, float]] = {
        m: {"calls": 0, "tokens": 0, "usd": 0.0} for m in window
    }
    current = window[-1]
    by_model: dict[str, dict[str, float]] = defaultdict(
        lambda: {"calls": 0, "tokens": 0, "usd": 0.0, "failed": 0}
    )
    by_job: dict[str, dict[str, float]] = defaultdict(lambda: {"calls": 0, "usd": 0.0, "ms": 0})
    for month, model, job, calls, failed, t_in, t_out, ms in rows:
        m = _month(month)
        usd = _ai_usd(model, int(t_in or 0), int(t_out or 0))
        tokens = int(t_in or 0) + int(t_out or 0)
        if m in by_month:
            by_month[m]["calls"] += int(calls or 0)
            by_month[m]["tokens"] += tokens
            by_month[m]["usd"] += usd
        if m == current:
            by_model[model]["calls"] += int(calls or 0)
            by_model[model]["failed"] += int(failed or 0)
            by_model[model]["tokens"] += tokens
            by_model[model]["usd"] += usd
            by_job[job]["calls"] += int(calls or 0)
            by_job[job]["usd"] += usd
            by_job[job]["ms"] += int(ms or 0)
    questions = await _count(
        db,
        select(func.coalesce(func.sum(NovaUsage.questions), 0)).where(
            NovaUsage.workspace_id == wid, NovaUsage.month == current
        ),
    )
    month_usd = by_month[current]["usd"]
    return {
        "rate_usd_inr": rate,
        "estimate": True,
        "months": [
            {
                "month": _when(m),
                "calls": int(v["calls"]),
                "tokens": int(v["tokens"]),
                "cost_usd": round(v["usd"], 4),
                "cost_inr": round(v["usd"] * rate, 2),
            }
            for m, v in by_month.items()
        ],
        "by_model": sorted(
            (
                {
                    "model": k,
                    "calls": int(v["calls"]),
                    "failed": int(v["failed"]),
                    "tokens": int(v["tokens"]),
                    "cost_inr": round(v["usd"] * rate, 2),
                    "price_per_million_usd": list(_price(k)),
                }
                for k, v in by_model.items()
            ),
            key=lambda r: -r["cost_inr"],
        ),
        "by_job": sorted(
            (
                {
                    "job": k,
                    "calls": int(v["calls"]),
                    "cost_inr": round(v["usd"] * rate, 2),
                    "avg_ms": int(v["ms"] / v["calls"]) if v["calls"] else 0,
                }
                for k, v in by_job.items()
            ),
            key=lambda r: -r["calls"],
        ),
        "questions_this_month": questions,
        "cost_per_question_inr": round(month_usd * rate / questions, 2) if questions else None,
    }


# ── spend & expenses ──────────────────────────────────────────────────────
class ExpenseIn(BaseModel):
    spent_on: date
    category: str = Field(max_length=40)
    vendor: str = Field(min_length=1, max_length=120)
    amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    currency: str = Field(default="INR", pattern=r"^(INR|USD)$")
    note: str | None = Field(default=None, max_length=1000)

    @field_validator("category")
    @classmethod
    def _known(cls, value: str) -> str:
        if value not in CATEGORIES:
            raise ValueError(f"Choose one of: {', '.join(CATEGORIES)}")
        return value

    @field_validator("vendor")
    @classmethod
    def _tidy(cls, value: str) -> str:
        value = " ".join(value.split())
        if not value:
            raise ValueError("Enter who it was paid to")
        return value

    @field_validator("spent_on")
    @classmethod
    def _not_future(cls, value: date) -> date:
        if value > today() + timedelta(days=1):
            raise ValueError("The date can't be in the future")
        return value


def _expense_out(e: CompanyExpense, names: dict[uuid.UUID, str]) -> dict[str, Any]:
    return {
        "id": str(e.id),
        "spent_on": _when(e.spent_on),
        "category": e.category,
        "vendor": e.vendor,
        "amount": float(e.amount),
        "currency": e.currency,
        "amount_inr": round(_inr(e.amount, e.currency), 2),
        "note": e.note,
        "added_by": names.get(e.created_by, "") if e.created_by else "",
    }


@router.get("/spend")
async def spend(
    db: Db, p: AdminUp, months: Annotated[int, Query(ge=1, le=12)] = 6
) -> dict[str, Any]:
    ws = await _workspace(db, p)
    window = _months_back(months)
    rate = get_settings().usd_to_inr
    ai_usd = await _ai_by_month(db, p, window[0])
    manual = await _expenses_by_month(db, p, window[0])
    plan_inr = _plan_monthly_inr(ws)
    current = window[-1]
    cat_rows = await db.execute(
        select(CompanyExpense.category, CompanyExpense.amount, CompanyExpense.currency).where(
            CompanyExpense.workspace_id == p.workspace_id, CompanyExpense.spent_on >= current
        )
    )
    by_category: dict[str, float] = defaultdict(float)
    for cat, amount, currency in cat_rows:
        by_category[cat] += _inr(amount, currency)
    if plan_inr:
        by_category["ORION plan"] += plan_inr
    if ai_usd.get(current):
        by_category["AI (estimated)"] += ai_usd[current] * rate
    names = await _names(db, p)
    expenses = (
        (
            await db.execute(
                select(CompanyExpense)
                .where(CompanyExpense.workspace_id == p.workspace_id)
                .order_by(CompanyExpense.spent_on.desc(), CompanyExpense.created_at.desc())
                .limit(100)
            )
        )
        .scalars()
        .all()
    )
    month_rows = []
    for m in window:
        ai_inr = ai_usd.get(m, 0.0) * rate
        month_rows.append(
            {
                "month": _when(m),
                "expenses_inr": round(manual.get(m, 0.0), 2),
                "plan_inr": round(plan_inr, 2),
                "ai_inr": round(ai_inr, 2),
                "total_inr": round(manual.get(m, 0.0) + plan_inr + ai_inr, 2),
            }
        )
    return {
        "categories": list(CATEGORIES),
        "rate_usd_inr": rate,
        "months": month_rows,
        "by_category": sorted(
            ({"category": k, "inr": round(v, 2)} for k, v in by_category.items()),
            key=lambda r: -r["inr"],
        ),
        "expenses": [_expense_out(e, names) for e in expenses],
    }


async def _own_expense(db: AsyncSession, p: Principal, expense_id: uuid.UUID) -> CompanyExpense:
    e = await db.get(CompanyExpense, expense_id)
    if e is None or e.workspace_id != p.workspace_id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Expense not found")
    return e


async def _record(db: AsyncSession, p: Principal, action: str, e: CompanyExpense) -> None:
    await AuditService(db, p.workspace_id).record(
        action=action,
        entity_type="company_expense",
        entity_id=e.id,
        actor_id=p.user_id,
        after={
            "vendor": e.vendor,
            "category": e.category,
            "amount": str(e.amount),
            "currency": e.currency,
            "spent_on": e.spent_on.isoformat(),
        },
    )


@router.post("/expenses", status_code=status.HTTP_201_CREATED)
async def add_expense(payload: ExpenseIn, db: Db, p: AdminUp) -> dict[str, Any]:
    e = CompanyExpense(workspace_id=p.workspace_id, created_by=p.user_id, **payload.model_dump())
    db.add(e)
    await db.flush()
    await _record(db, p, "company.expense_added", e)
    return _expense_out(e, await _names(db, p))


@router.patch("/expenses/{expense_id}")
async def change_expense(
    expense_id: uuid.UUID, payload: ExpenseIn, db: Db, p: AdminUp
) -> dict[str, Any]:
    e = await _own_expense(db, p, expense_id)
    for key, value in payload.model_dump().items():
        setattr(e, key, value)
    await db.flush()
    await _record(db, p, "company.expense_changed", e)
    return _expense_out(e, await _names(db, p))


@router.delete("/expenses/{expense_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_expense(expense_id: uuid.UUID, db: Db, p: AdminUp) -> None:
    e = await _own_expense(db, p, expense_id)
    await _record(db, p, "company.expense_removed", e)
    await db.delete(e)


# ── company documents ─────────────────────────────────────────────────────
DOC_MAX = 20 * 1024 * 1024
DOC_QUOTA = 500 * 1024 * 1024
VAULT_PURPOSE = "vault"  # the Secure Vault's 15-minute unlock (routers/vault.py)


def _can_see(p: Principal, d: CompanyDocument) -> bool:
    """Owner: everything. Otherwise every Admin, or only the chosen people."""
    return _may_see(p, d.created_by, d.visibility, d.allowed)


def _may_see(p: Principal, created_by: Any, visibility: Any, allowed: Any) -> bool:
    if p.level >= levels.OWNER or (created_by and str(created_by) == str(p.user_id)):
        return True
    if visibility == "admins":
        return p.level >= levels.ADMIN
    return str(p.user_id) in {str(x) for x in (allowed or [])}


async def redact_document_audit(
    db: AsyncSession, p: Principal, rows: list[AuditLog]
) -> set[uuid.UUID]:
    """Audit row ids whose document details this person may not read.

    A document that still exists is judged by its current access; a removed one
    by the access recorded with the event. Events too old to carry it are hidden
    from everyone but the Owner.
    """
    docs = [r for r in rows if r.entity_type == "company_document"]
    if not docs or p.level >= levels.OWNER:
        return set()
    live = {
        d.id: d
        for d in (
            await db.execute(
                select(CompanyDocument).where(
                    CompanyDocument.workspace_id == p.workspace_id,
                    CompanyDocument.id.in_({r.entity_id for r in docs if r.entity_id}),
                )
            )
        ).scalars()
    }
    hidden = set()
    for r in docs:
        d = live.get(r.entity_id) if r.entity_id else None
        if d is not None:
            ok = _can_see(p, d)
        else:
            snap = (r.after or {}).get("access") if isinstance(r.after, dict) else None
            ok = isinstance(snap, dict) and _may_see(
                p, snap.get("created_by"), snap.get("visibility"), snap.get("allowed")
            )
        if not ok:
            hidden.add(r.id)
    return hidden


def _can_manage(p: Principal, d: CompanyDocument) -> bool:
    return p.level >= levels.OWNER or d.created_by == p.user_id


async def _doc(db: AsyncSession, p: Principal, doc_id: uuid.UUID) -> CompanyDocument:
    d = await db.get(CompanyDocument, doc_id)
    if d is None or d.workspace_id != p.workspace_id or not _can_see(p, d):
        # Not yours to know about: the same answer as "doesn't exist".
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Document not found")
    return d


async def _admin_ids(db: AsyncSession, p: Principal, ids: list[str]) -> list[str]:
    """Only active Admins of this workspace can be chosen (Owners always see)."""
    wanted = set()
    for raw in ids:
        try:
            wanted.add(uuid.UUID(str(raw)))
        except ValueError as exc:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Unknown person") from exc
    if not wanted:
        return []
    found = (
        (
            await db.execute(
                select(User.id).where(
                    User.workspace_id == p.workspace_id,
                    User.id.in_(wanted),
                    User.is_active.is_(True),
                    User.level >= levels.ADMIN,
                )
            )
        )
        .scalars()
        .all()
    )
    if len(found) != len(wanted):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "Only active Admins of this company can be chosen"
        )
    return sorted(str(x) for x in found)


def _doc_out(d: CompanyDocument, names: dict[uuid.UUID, str], p: Principal) -> dict[str, Any]:
    allowed = [str(x) for x in (d.allowed or [])]
    return {
        "id": str(d.id),
        "name": d.name,
        "size": d.size,
        "storage": d.storage,
        "visibility": d.visibility,
        "allowed": allowed,
        "allowed_names": [names.get(uuid.UUID(x), "—") for x in allowed],
        "note": d.note,
        "by": names.get(d.created_by, "") if d.created_by else "",
        "at": _when(d.created_at),
        "can_manage": _can_manage(p, d),
    }


async def _vault_unlocked(db: AsyncSession, p: Principal, ticket: str | None) -> bool:
    return await step_up.holds(db, p, VAULT_PURPOSE, ticket)


@router.get("/documents/files")
async def list_documents(db: Db, p: AdminUp) -> dict[str, Any]:
    rows = (
        (
            await db.execute(
                select(CompanyDocument)
                .where(CompanyDocument.workspace_id == p.workspace_id)
                .order_by(CompanyDocument.created_at.desc())
            )
        )
        .scalars()
        .all()
    )
    names = await _names(db, p)
    admins = (
        await db.execute(
            select(User.id, User.full_name, User.email, User.level)
            .where(
                User.workspace_id == p.workspace_id,
                User.is_active.is_(True),
                User.level == levels.ADMIN,
            )
            .order_by(User.full_name)
        )
    ).all()
    used = sum(d.size for d in rows)
    return {
        "documents": [_doc_out(d, names, p) for d in rows if _can_see(p, d)],
        "admins": [{"id": str(a.id), "name": a.full_name or a.email} for a in admins],
        "is_owner": p.level >= levels.OWNER,
        "max_file": DOC_MAX,
        "used": used,
        "quota": DOC_QUOTA,
    }


async def _read_body(request: Request) -> bytes:
    too_big = HTTPException(
        status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, f"Files can be up to {DOC_MAX // 1024 // 1024} MB"
    )
    if int(request.headers.get("content-length") or 0) > DOC_MAX:
        raise too_big
    data = bytearray()
    async for chunk in request.stream():
        data += chunk
        if len(data) > DOC_MAX:
            raise too_big
    return bytes(data)


def _clean_name(raw: str) -> str:
    name = "".join(ch for ch in raw if ch >= " " and ch not in '\\/:*?"<>|').strip(" .")
    return name[:200]


@router.post("/documents/files", status_code=status.HTTP_201_CREATED)
async def upload_document(
    request: Request,
    db: Db,
    p: AdminUp,
    name: Annotated[str, Query(min_length=1, max_length=255)],
    storage: Annotated[str, Query(pattern=r"^(normal|vault)$")] = "normal",
    visibility: Annotated[str, Query(pattern=r"^(admins|people)$")] = "admins",
    allowed: Annotated[str, Query(max_length=4000)] = "",
    note: Annotated[str | None, Query(max_length=500)] = None,
) -> dict[str, Any]:
    if storage == "vault" and p.level < levels.OWNER:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Only the Owner can put documents in the Vault"
        )
    cleaned = _clean_name(name)
    if not cleaned:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "That file name can't be used")
    people = await _admin_ids(db, p, [x for x in allowed.split(",") if x.strip()])
    data = await _read_body(request)
    if not data:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "That file is empty")
    await db.execute(select(Workspace.id).where(Workspace.id == p.workspace_id).with_for_update())
    used = await _count(
        db,
        select(func.coalesce(func.sum(CompanyDocument.size), 0)).where(
            CompanyDocument.workspace_id == p.workspace_id
        ),
    )
    if used + len(data) > DOC_QUOTA:
        raise HTTPException(
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            f"Company documents are full ({DOC_QUOTA // 1024 // 1024} MB)",
        )
    doc_id = uuid.uuid4()
    wrapped, ciphertext = seal_file(data, context=f"{p.workspace_id}:doc:{doc_id}")
    d = CompanyDocument(
        id=doc_id,
        workspace_id=p.workspace_id,
        created_by=p.user_id,
        name=cleaned,
        size=len(data),
        sha256=hashlib.sha256(data).hexdigest(),
        storage=storage,
        visibility=visibility,
        allowed=people,
        note=(note or "").strip() or None,
        wrapped_key=wrapped,
    )
    db.add(d)
    await db.flush()
    db.add(CompanyDocumentBlob(document_id=doc_id, ciphertext=ciphertext))
    await db.flush()
    await _record_doc(db, p, "company.document_added", d)
    return _doc_out(d, await _names(db, p), p)


class DocumentAccessIn(BaseModel):
    visibility: str = Field(pattern=r"^(admins|people)$")
    allowed: list[str] = Field(default_factory=list, max_length=200)
    storage: str | None = Field(default=None, pattern=r"^(normal|vault)$")


@router.patch("/documents/files/{doc_id}")
async def change_document(
    doc_id: uuid.UUID, payload: DocumentAccessIn, db: Db, p: AdminUp
) -> dict[str, Any]:
    d = await _doc(db, p, doc_id)
    if not _can_manage(p, d):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Only the Owner or whoever added it can change its access"
        )
    if payload.storage and payload.storage != d.storage and p.level < levels.OWNER:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Only the Owner can move documents to or from the Vault"
        )
    d.visibility = payload.visibility
    d.allowed = await _admin_ids(db, p, payload.allowed)
    if payload.storage:
        d.storage = payload.storage
    await db.flush()
    await _record_doc(db, p, "company.document_access_changed", d)
    return _doc_out(d, await _names(db, p), p)


@router.get("/documents/files/{doc_id}/content")
async def download_document(
    doc_id: uuid.UUID,
    db: Db,
    p: AdminUp,
    x_vault_ticket: Annotated[str | None, Header()] = None,
) -> Response:
    d = await _doc(db, p, doc_id)
    if d.storage == "vault" and not await _vault_unlocked(db, p, x_vault_ticket):
        raise HTTPException(status.HTTP_423_LOCKED, "Unlock the Vault to open this document")
    sealed = (
        await db.execute(
            select(CompanyDocumentBlob.ciphertext).where(CompanyDocumentBlob.document_id == d.id)
        )
    ).scalar_one()
    try:
        data = open_file(d.wrapped_key, sealed, context=f"{p.workspace_id}:doc:{d.id}")
    except VaultError as exc:
        raise HTTPException(
            status.HTTP_500_INTERNAL_SERVER_ERROR, "This document couldn't be opened"
        ) from exc
    await _record_doc(db, p, "company.document_opened", d)
    return Response(
        content=data,
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": f"attachment; filename*=UTF-8''{quote(d.name, safe='')}",
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "no-store",
            "Content-Security-Policy": "sandbox; default-src 'none'",
        },
    )


@router.delete("/documents/files/{doc_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_document(doc_id: uuid.UUID, db: Db, p: AdminUp) -> None:
    d = await _doc(db, p, doc_id)
    if not _can_manage(p, d):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "Only the Owner or whoever added it can delete it"
        )
    await _record_doc(db, p, "company.document_removed", d)
    await db.delete(d)


async def _record_doc(db: AsyncSession, p: Principal, action: str, d: CompanyDocument) -> None:
    await AuditService(db, p.workspace_id).record(
        action=action,
        entity_type="company_document",
        entity_id=d.id,
        actor_id=p.user_id,
        after={
            "name": d.name,
            "storage": d.storage,
            "visibility": d.visibility,
            # Kept so the event stays private after the document is deleted.
            "access": {
                "created_by": str(d.created_by) if d.created_by else None,
                "visibility": d.visibility,
                "allowed": [str(x) for x in (d.allowed or [])],
            },
        },
    )


__all__ = ["router"]
