"""The access panel: people, levels, reporting lines and invitations.

    GET    /api/v1/access/overview                what this caller's panel shows     any level
    GET    /api/v1/access/people                  people within the caller's reach   Manager+
    PATCH  /api/v1/access/people/{id}             change level / reports-to          Admin+, above them
    POST   /api/v1/access/people/{id}/deactivate  sign out and block                 Admin+, above them
    POST   /api/v1/access/people/{id}/reactivate                                     Admin+, above them
    DELETE /api/v1/access/people/{id}             remove for good                    Admin+, above them
    GET    /api/v1/access/invites                 open invitations                   Manager+ (own only)
    POST   /api/v1/access/invites                 invite; the link is returned once  Manager+
    POST   /api/v1/access/invites/{id}/renew      new link, 7 more days              as above
    DELETE /api/v1/access/invites/{id}            revoke                             as above
    GET    /api/v1/access/audit                   who did what                       Admin+
    POST   /api/v1/access/invites/preview         what a link is for                 public, rate-limited

Level and reach are decided here, on the server; the panel only draws what
these return.
"""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, timedelta, tzinfo
from typing import Annotated, Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import and_, case, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.task import Task, TaskStatus
from apps.crm_api.models.team import Team, TeamMember
from apps.crm_api.routers.company import redact_document_audit
from apps.crm_api.services.work import zone_of
from shared.audit.service import AuditService
from shared.auth_rbac import invite_signup, invites, levels, login_codes
from shared.auth_rbac.dependencies import get_current_principal
from shared.auth_rbac.plans import PlanLimitError, enforce_seat
from shared.auth_rbac.rate_limit import shared_limiter
from shared.auth_rbac.service import Principal
from shared.config.settings import get_settings
from shared.db.models.audit import AuditLog
from shared.db.models.invite import WorkspaceInvite
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.db.session import get_session
from shared.notifications import account_mail

router = APIRouter(prefix="/api/v1/access", tags=["access"])
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
Anyone = Annotated[Principal, Depends(get_current_principal)]
ManagerUp = Annotated[Principal, Depends(levels.require_level(levels.MANAGER))]
AdminUp = Annotated[Principal, Depends(levels.require_level(levels.ADMIN))]



class PersonPatch(BaseModel):
    level: int | None = Field(default=None, ge=1, le=5)
    manager_id: uuid.UUID | None = None


class InviteIn(BaseModel):
    email: EmailStr
    level: int = Field(ge=1, le=5)
    manager_id: uuid.UUID | None = None
    # Where ORION is open in the sender's browser (origin + base path), for
    # the link in the email. Used only if it is one of this deployment's hosts.
    link_base: str | None = Field(default=None, max_length=300)


class RenewIn(BaseModel):
    link_base: str | None = Field(default=None, max_length=300)


class PreviewIn(BaseModel):
    token: str = Field(min_length=20, max_length=200)


class JoinStartIn(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    name: str = Field(min_length=1, max_length=200)
    password: str = Field(min_length=10, max_length=72)


class JoinVerifyIn(BaseModel):
    challenge: str = Field(min_length=20, max_length=200)
    code: str = Field(pattern=r"^\d{6}$")
    app_base: str | None = Field(default=None, max_length=300)


# ── helpers ───────────────────────────────────────────────────────────────
async def _zone(db: AsyncSession, p: Principal) -> tzinfo:
    return await zone_of(db, p.workspace_id, p.user_id)


def _week(tz: tzinfo) -> tuple[date, datetime, date]:
    """(today, Monday 00:00 as an instant, Sunday), in the reader's zone."""
    today = datetime.now(tz).date()
    monday = today - timedelta(days=today.weekday())
    return today, datetime.combine(monday, datetime.min.time(), tz), monday + timedelta(days=6)


async def _lock(db: AsyncSession, p: Principal) -> Workspace:
    """Access changes run one at a time per workspace, so two owners can't each
    remove the other. The caller is re-read under the lock: they may have just
    been demoted by the change that held it."""
    workspace = (
        await db.execute(select(Workspace).where(Workspace.id == p.workspace_id).with_for_update())
    ).scalar_one()
    me = (await db.execute(select(User.level, User.is_active).where(User.id == p.user_id))).one()
    if not me.is_active or me.level != p.level:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Your access changed. Reload and try again.")
    return workspace


async def _target(db: AsyncSession, p: Principal, user_id: uuid.UUID) -> User:
    user = (
        await db.execute(
            select(User)
            .where(User.id == user_id, User.workspace_id == p.workspace_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()
    if user is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Person not found")
    if not levels.can_manage(p, user):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "You can only change people below your own level"
        )
    return user


def _is_account_holder(w: Workspace, user: User) -> bool:
    """The AakaarIO account this workspace and its plan belong to."""
    return bool(w.external_ref) and user.external_ref == w.external_ref


async def _keep_an_owner(db: AsyncSession, w: Workspace, user: User) -> None:
    if _is_account_holder(w, user):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "This account holds the company's plan, so it stays an active Owner",
        )
    if user.level != levels.OWNER or not user.is_active:
        return
    others = (
        await db.execute(
            select(func.count())
            .select_from(User)
            .where(
                User.workspace_id == w.id,
                User.level == levels.OWNER,
                User.is_active.is_(True),
                User.id != user.id,
            )
        )
    ).scalar_one()
    if not others:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "This is the only Owner. Make someone else an Owner first"
        )


async def _boss(
    db: AsyncSession, p: Principal, manager_id: uuid.UUID, below: int, people: set[uuid.UUID] | None
) -> User:
    boss = await db.get(User, manager_id)
    if (
        boss is None
        or boss.workspace_id != p.workspace_id
        or not boss.is_active
        or (people is not None and boss.id not in people)
    ):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "Choose an active person to report to"
        )
    if boss.level <= below:  # strictly upwards, which also rules out cycles
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "People report to someone at a higher level than their own",
        )
    return boss


async def _task_counts(
    db: AsyncSession, p: Principal, people: set[uuid.UUID] | None
) -> dict[str, int]:
    today, monday, sunday = _week(await _zone(db, p))
    is_open = Task.status == TaskStatus.OPEN
    where = [Task.workspace_id == p.workspace_id]
    if people is not None:
        where.append(Task.assigned_to.in_(people))

    def n(cond: Any) -> Any:
        return func.coalesce(func.sum(case((cond, 1), else_=0)), 0)

    row = (
        await db.execute(
            select(
                n(is_open).label("open"),
                n(and_(is_open, Task.submitted_at.is_(None), Task.due_date < today)).label(
                    "overdue"
                ),
                n(Task.stage == "review").label("in_review"),
                n(and_(is_open, Task.due_date == today)).label("due_today"),
                n(and_(is_open, Task.due_date >= today, Task.due_date <= sunday)).label(
                    "due_this_week"
                ),
                n(and_(Task.status == TaskStatus.COMPLETED, Task.completed_at >= monday)).label(
                    "completed_this_week"
                ),
            ).where(*where)
        )
    ).one()
    return {k: int(v) for k, v in row._mapping.items()}


async def _audit_rows(db: AsyncSession, p: Principal, stmt: Any) -> list[dict[str, Any]]:
    rows = list((await db.execute(stmt)).scalars())
    # Company documents: details only for people who may see that document.
    hidden = await redact_document_audit(db, p, rows)
    ids = {r.actor_id for r in rows if r.actor_id} | {
        r.entity_id for r in rows if r.entity_type == "user" and r.entity_id
    }
    people = {
        u.id: u.full_name or u.email
        for u in (await db.execute(select(User).where(User.id.in_(ids)))).scalars()
    }
    return [
        {
            "id": str(r.id),
            "action": r.action,
            "actor": people.get(r.actor_id, "Former member") if r.actor_id else "System",
            "about": people.get(r.entity_id) if r.entity_type == "user" and r.entity_id else None,
            "before": None if r.id in hidden else r.before,
            "after": None if r.id in hidden else r.after,
            "at": r.created_at.isoformat(),
        }
        for r in rows
    ]


# ── the panel's home ──────────────────────────────────────────────────────
async def _team_rows(db: AsyncSession, p: Principal) -> list[dict[str, Any]]:
    today = _week(await _zone(db, p))[0]
    is_open = Task.status == TaskStatus.OPEN
    late = and_(is_open, Task.submitted_at.is_(None), Task.due_date < today)
    rows = await db.execute(
        select(
            Team.id,
            Team.name,
            func.count(func.distinct(TeamMember.user_id)).label("members"),
            func.count(func.distinct(case((is_open, Task.id)))).label("open"),
            func.count(func.distinct(case((late, Task.id)))).label("overdue"),
        )
        .outerjoin(TeamMember, TeamMember.team_id == Team.id)
        .outerjoin(
            Task,
            and_(Task.assigned_to == TeamMember.user_id, Task.workspace_id == Team.workspace_id),
        )
        .where(Team.workspace_id == p.workspace_id)
        .group_by(Team.id, Team.name)
        .order_by(Team.name)
    )
    return [{**r._mapping, "id": str(r.id)} for r in rows]


@router.get("/overview")
async def overview(db: Db, p: Anyone) -> dict[str, Any]:
    w = await db.get(Workspace, p.workspace_id)
    assert w is not None
    scope = await levels.reach(db, p)
    if p.level == levels.TEAM_LEAD:  # their own work plus the teams they lead
        led = select(TeamMember.team_id).where(
            TeamMember.user_id == p.user_id, TeamMember.role == "lead"
        )
        members = select(TeamMember.user_id).where(
            TeamMember.workspace_id == p.workspace_id, TeamMember.team_id.in_(led)
        )
        scope = set((await db.execute(members)).scalars()) | {p.user_id}

    mine = (
        await db.execute(
            select(Task)
            .where(
                Task.workspace_id == p.workspace_id,
                Task.assigned_to == p.user_id,
                Task.status == TaskStatus.OPEN,
            )
            .order_by(Task.due_date.asc().nulls_last(), Task.created_at)
            .limit(6)
        )
    ).scalars()
    out: dict[str, Any] = {
        "level": p.level,
        "level_name": levels.LEVEL_NAMES[p.level],
        "workspace": w.name,
        "tasks": await _task_counts(db, p, scope),
        "my_tasks": [
            {
                "id": str(t.id),
                "title": t.title,
                "due_date": t.due_date.isoformat() if t.due_date else None,
            }
            for t in mine
        ],
        "grantable": levels.names(levels.grantable_levels(p)),
    }
    if p.level < levels.MANAGER:
        return out

    invite_where = [
        WorkspaceInvite.workspace_id == p.workspace_id,
        WorkspaceInvite.status == "pending",
        WorkspaceInvite.expires_at > datetime.now(UTC),
    ]
    people_where = [User.workspace_id == p.workspace_id, User.is_active.is_(True)]
    if scope is not None:
        invite_where.append(WorkspaceInvite.created_by == p.user_id)
        people_where.append(User.id.in_(scope))
    out["pending_invites"] = (
        await db.execute(select(func.count()).select_from(WorkspaceInvite).where(*invite_where))
    ).scalar_one()
    rows = await db.execute(
        select(User.level, func.count().label("n")).where(*people_where).group_by(User.level)
    )
    counts = {r.level: r.n for r in rows}
    out["by_level"] = [
        {"level": n, "name": name, "count": counts.get(n, 0)}
        for n, name in levels.LEVEL_NAMES.items()
        if scope is None or n <= p.level
    ]
    if p.level < levels.ADMIN:
        return out

    limit = (w.entitlements or {}).get("max_users") if w.plan else None
    out["seats"] = {"used": sum(counts.values()), "limit": int(limit) if limit else None}
    out["teams"] = await _team_rows(db, p)
    out["recent_changes"] = await _audit_rows(
        db,
        p,
        select(AuditLog)
        .where(AuditLog.workspace_id == p.workspace_id, AuditLog.action.startswith("access."))
        .order_by(AuditLog.created_at.desc())
        .limit(6),
    )
    return out


# ── people ────────────────────────────────────────────────────────────────
async def _people(
    db: AsyncSession, p: Principal, ids: set[uuid.UUID] | None
) -> list[dict[str, Any]]:
    w = await db.get(Workspace, p.workspace_id)
    assert w is not None
    stmt = select(User).where(User.workspace_id == p.workspace_id)
    if ids is not None:
        stmt = stmt.where(User.id.in_(ids))
    users = list(
        (await db.execute(stmt.order_by(User.level.desc(), User.full_name, User.email))).scalars()
    )
    bosses = {u.manager_id for u in users if u.manager_id}
    names = {
        u.id: u.full_name or u.email
        for u in (await db.execute(select(User).where(User.id.in_(bosses)))).scalars()
    }
    today = _week(await _zone(db, p))[0]
    late = func.coalesce(
        func.sum(case((and_(Task.submitted_at.is_(None), Task.due_date < today), 1), else_=0)), 0
    )
    rows = await db.execute(
        select(Task.assigned_to, func.count().label("open"), late.label("overdue"))
        .where(
            Task.workspace_id == p.workspace_id,
            Task.status == TaskStatus.OPEN,
            Task.assigned_to.in_({u.id for u in users}),
        )
        .group_by(Task.assigned_to)
    )
    tasks = {r.assigned_to: (int(r.open), int(r.overdue)) for r in rows}
    return [
        {
            "id": str(u.id),
            "name": u.full_name or u.email,
            "email": u.email,
            "level": u.level,
            "level_name": levels.LEVEL_NAMES[u.level],
            "manager_id": str(u.manager_id) if u.manager_id else None,
            "manager_name": names.get(u.manager_id) if u.manager_id else None,
            "is_active": u.is_active,
            "is_you": u.id == p.user_id,
            "account_holder": _is_account_holder(w, u),
            "can_manage": levels.can_manage(p, u),
            "open_tasks": tasks.get(u.id, (0, 0))[0],
            "overdue_tasks": tasks.get(u.id, (0, 0))[1],
            "joined": u.created_at.isoformat(),
        }
        for u in users
    ]


@router.get("/people")
async def people(db: Db, p: ManagerUp) -> list[dict[str, Any]]:
    return await _people(db, p, await levels.reach(db, p))


async def _change_level(
    db: AsyncSession, p: Principal, w: Workspace, user: User, level: int
) -> None:
    if level not in levels.grantable_levels(p):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, f"You can't make someone {levels.LEVEL_NAMES[level]}"
        )
    if level < levels.OWNER:
        await _keep_an_owner(db, w, user)
    await levels.apply_level(db, user, level)
    # Reporting lines always point upwards. Anyone now level with or above this
    # person moves to whoever this person reports to.
    boss = await db.get(User, user.manager_id) if user.manager_id else None
    reports = await db.execute(
        select(User).where(User.manager_id == user.id, User.level >= user.level)
    )
    for r in reports.scalars():
        r.manager_id = await _first_above(db, user, r.level)
    if boss is not None and boss.level <= user.level:
        # Their old boss is now level with or below them: they report to the
        # next person up that line instead of dropping out of it.
        user.manager_id = await _first_above(db, boss, user.level)


async def _first_above(db: AsyncSession, start: User, level: int) -> uuid.UUID | None:
    """The nearest person in `start`'s reporting line (from `start` up) above `level`."""
    seen: set[uuid.UUID] = set()
    current: User | None = start
    while current is not None and current.id not in seen:  # a cycle can't loop forever
        if current.level > level and current.is_active:
            return current.id
        seen.add(current.id)
        current = await db.get(User, current.manager_id) if current.manager_id else None
    return None


@router.patch("/people/{user_id}")
async def change_person(
    user_id: uuid.UUID, payload: PersonPatch, db: Db, p: AdminUp
) -> dict[str, Any]:
    w = await _lock(db, p)
    user = await _target(db, p, user_id)
    before = {"level": levels.LEVEL_NAMES[user.level], "reports_to": str(user.manager_id or "")}

    if payload.level is not None and payload.level != user.level:
        await _change_level(db, p, w, user, payload.level)
    if "manager_id" in payload.model_fields_set:
        user.manager_id = (
            (await _boss(db, p, payload.manager_id, user.level, None)).id
            if payload.manager_id
            else None
        )
    await db.flush()

    after = {"level": levels.LEVEL_NAMES[user.level], "reports_to": str(user.manager_id or "")}
    if after != before:
        await AuditService(db, p.workspace_id).record(
            action="access.person_changed",
            entity_type="user",
            entity_id=user.id,
            actor_id=p.user_id,
            before=before,
            after=after,
        )
    return (await _people(db, p, {user.id}))[0]


async def _set_active(
    db: AsyncSession, p: Principal, user_id: uuid.UUID, active: bool
) -> dict[str, Any]:
    w = await _lock(db, p)
    if user_id == p.user_id:
        raise HTTPException(status.HTTP_409_CONFLICT, "You can't deactivate yourself")
    user = await _target(db, p, user_id)
    if user.is_active != active:
        if active:
            try:
                await enforce_seat(db, p.workspace_id)
            except PlanLimitError as exc:
                raise HTTPException(status.HTTP_402_PAYMENT_REQUIRED, str(exc)) from exc
        else:
            await _keep_an_owner(db, w, user)
            user.token_version += 1  # sign them out everywhere, now
        user.is_active = active
        await db.flush()
        await AuditService(db, p.workspace_id).record(
            action="access.reactivated" if active else "access.deactivated",
            entity_type="user",
            entity_id=user.id,
            actor_id=p.user_id,
        )
    return (await _people(db, p, {user.id}))[0]


@router.post("/people/{user_id}/deactivate")
async def deactivate(user_id: uuid.UUID, db: Db, p: AdminUp) -> dict[str, Any]:
    return await _set_active(db, p, user_id, False)


@router.post("/people/{user_id}/reactivate")
async def reactivate(user_id: uuid.UUID, db: Db, p: AdminUp) -> dict[str, Any]:
    return await _set_active(db, p, user_id, True)


@router.delete("/people/{user_id}")
async def remove_person(
    user_id: uuid.UUID, db: Db, p: AdminUp, background: BackgroundTasks
) -> dict[str, Any]:
    """Take someone out of the company for good.

    Their account goes, and with it their team memberships, access, sessions
    and private things (Nova chats, habits, attendance). What they made for
    the company stays without their name on it, and their open tasks become
    unassigned. Deactivating is the reversible choice; this one is not.

    They get one last email: thanks, what closed, and good wishes.
    """
    w = await _lock(db, p)
    if user_id == p.user_id:
        raise HTTPException(status.HTTP_409_CONFLICT, "You can't remove yourself")
    user = await _target(db, p, user_id)
    await _keep_an_owner(db, w, user)

    # Whoever reported to them moves up the line instead of dropping out of it.
    reports = (await db.execute(select(User).where(User.manager_id == user.id))).scalars().all()
    for r in reports:
        r.manager_id = (
            await _first_above(db, await db.get(User, user.manager_id), r.level)
            if user.manager_id
            else None
        )
    unassigned = (
        await db.execute(
            select(func.count())
            .select_from(Task)
            .where(
                Task.workspace_id == p.workspace_id,
                Task.assigned_to == user.id,
                Task.status == TaskStatus.OPEN,
            )
        )
    ).scalar_one()
    zone = user.timezone or w.timezone
    gone = {
        "name": user.full_name or user.email,
        "email": user.email,
        "level": levels.LEVEL_NAMES[user.level],
    }
    await db.flush()
    await db.delete(user)
    await db.flush()
    await AuditService(db, p.workspace_id).record(
        action="access.removed",
        entity_type="user",
        entity_id=user_id,
        actor_id=p.user_id,
        before=gone,
    )
    # The goodbye goes out only once the removal is really saved.
    await db.commit()
    background.add_task(
        account_mail.send_farewell,
        to=gone["email"],
        name=gone["name"],
        workspace=w.name,
        closed_at=datetime.now(UTC),
        timezone=zone,
    )
    return {"removed": True, "name": gone["name"], "unassigned_tasks": unassigned}


# ── invitations ───────────────────────────────────────────────────────────
async def _invites_out(
    db: AsyncSession, p: Principal, rows: list[WorkspaceInvite]
) -> list[dict[str, Any]]:
    ids = {x for i in rows for x in (i.manager_id, i.created_by) if x}
    names = {
        u.id: u.full_name or u.email
        for u in (await db.execute(select(User).where(User.id.in_(ids)))).scalars()
    }
    allowed = levels.grantable_levels(p)
    return [
        {
            "id": str(i.id),
            "email": i.email,
            "level": i.level,
            "level_name": levels.LEVEL_NAMES[i.level],
            "manager_name": names.get(i.manager_id) if i.manager_id else None,
            "invited_by": names.get(i.created_by) if i.created_by else None,
            "expires_at": i.expires_at.isoformat(),
            "expired": i.expires_at <= datetime.now(UTC),
            "can_manage": i.level in allowed,
        }
        for i in rows
    ]


async def _email_invite(
    db: AsyncSession, p: Principal, i: WorkspaceInvite, secret: str, link_base: str | None
) -> bool:
    """Commit, then email the link. The link exists either way; the result
    says whether the email went out."""
    await db.commit()
    workspace = await db.get(Workspace, p.workspace_id)
    sender = await db.get(User, p.user_id)
    return await account_mail.send_invitation(
        to=i.email,
        workspace=workspace.name if workspace else "your team",
        inviter=(sender.full_name or sender.email) if sender else "Your team",
        role=levels.LEVEL_NAMES[i.level],
        url=f"{account_mail.app_base(link_base)}/join#invite={secret}",
        expires_at=i.expires_at,
        timezone=workspace.timezone if workspace else None,
    )


async def _open_invite(db: AsyncSession, p: Principal, invite_id: uuid.UUID) -> WorkspaceInvite:
    i = (
        await db.execute(
            select(WorkspaceInvite)
            .where(
                WorkspaceInvite.id == invite_id,
                WorkspaceInvite.workspace_id == p.workspace_id,
                WorkspaceInvite.status == "pending",
            )
            .with_for_update()
        )
    ).scalar_one_or_none()
    if i is None or (p.level < levels.ADMIN and i.created_by != p.user_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Invitation not found")
    if i.level not in levels.grantable_levels(p):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "You can only change invitations below your own level"
        )
    return i


async def _record_invite(db: AsyncSession, p: Principal, action: str, i: WorkspaceInvite) -> None:
    await AuditService(db, p.workspace_id).record(
        action=action,
        entity_type="invite",
        entity_id=i.id,
        actor_id=p.user_id,
        after={"email": i.email, "level": levels.LEVEL_NAMES[i.level]},
    )


@router.get("/invites")
async def list_invites(db: Db, p: ManagerUp) -> list[dict[str, Any]]:
    stmt = select(WorkspaceInvite).where(
        WorkspaceInvite.workspace_id == p.workspace_id, WorkspaceInvite.status == "pending"
    )
    if p.level < levels.ADMIN:
        stmt = stmt.where(WorkspaceInvite.created_by == p.user_id)
    rows = (await db.execute(stmt.order_by(WorkspaceInvite.created_at.desc()))).scalars()
    return await _invites_out(db, p, list(rows))


@router.post("/invites", status_code=status.HTTP_201_CREATED)
async def create_invite(payload: InviteIn, db: Db, p: ManagerUp) -> dict[str, Any]:
    if payload.level not in levels.grantable_levels(p):
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            f"You can't invite someone as {levels.LEVEL_NAMES[payload.level]}",
        )
    await _lock(db, p)
    email = str(payload.email).lower()
    active = (
        await db.execute(
            select(User.is_active).where(User.workspace_id == p.workspace_id, User.email == email)
        )
    ).scalar_one_or_none()
    if active is not None:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "That person is already a member"
            if active
            else "That person was deactivated. Ask an Admin to reactivate them",
        )
    pending = (
        await db.execute(
            select(WorkspaceInvite.id).where(
                WorkspaceInvite.workspace_id == p.workspace_id,
                WorkspaceInvite.email == email,
                WorkspaceInvite.status == "pending",
            )
        )
    ).scalar_one_or_none()
    if pending is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "That person already has an open invitation")
    try:
        await enforce_seat(db, p.workspace_id)
    except PlanLimitError as exc:
        raise HTTPException(status.HTTP_402_PAYMENT_REQUIRED, str(exc)) from exc

    manager_id = payload.manager_id
    if manager_id is None and p.level == levels.MANAGER:
        manager_id = p.user_id  # a manager's hires join their own line
    if manager_id is not None:
        await _boss(db, p, manager_id, payload.level, await levels.reach(db, p))
    secret, hashed = invites.new_secret()
    i = WorkspaceInvite(
        workspace_id=p.workspace_id,
        created_by=p.user_id,
        email=email,
        level=payload.level,
        manager_id=manager_id,
        token_hash=hashed,
        status="pending",
        expires_at=datetime.now(UTC) + invites.TTL,
    )
    db.add(i)
    await db.flush()
    await _record_invite(db, p, "access.invited", i)
    out = (await _invites_out(db, p, [i]))[0]
    emailed = await _email_invite(db, p, i, secret, payload.link_base)
    return {**out, "token": secret, "emailed": emailed}


@router.post("/invites/{invite_id}/renew")
async def renew_invite(
    invite_id: uuid.UUID, db: Db, p: ManagerUp, payload: RenewIn | None = None
) -> dict[str, Any]:
    i = await _open_invite(db, p, invite_id)
    secret, i.token_hash = invites.new_secret()  # the old link stops working
    i.expires_at = datetime.now(UTC) + invites.TTL
    i.created_by = p.user_id  # whoever renews it vouches for it
    await db.flush()
    await _record_invite(db, p, "access.invite_renewed", i)
    out = (await _invites_out(db, p, [i]))[0]
    emailed = await _email_invite(db, p, i, secret, payload.link_base if payload else None)
    return {**out, "token": secret, "emailed": emailed}


@router.delete("/invites/{invite_id}", status_code=status.HTTP_204_NO_CONTENT)
async def revoke_invite(invite_id: uuid.UUID, db: Db, p: ManagerUp) -> None:
    i = await _open_invite(db, p, invite_id)
    i.status = "revoked"
    await db.flush()
    await _record_invite(db, p, "access.invite_revoked", i)


@router.post("/invites/preview")
async def preview_invite(payload: PreviewIn, request: Request, db: Db) -> dict[str, Any]:
    ip = request.client.host if request.client else "unknown"
    if not await shared_limiter().hit(f"invite-ip:{ip}", limit=30):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS, "Too many attempts. Try again in a minute."
        )
    try:
        i, w, sender = await invites.find_open(db, payload.token)
    except invites.InviteError as exc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(exc)) from exc
    return {
        "workspace": w.name,
        "email": i.email,
        "level_name": levels.LEVEL_NAMES[i.level],
        "invited_by": sender.full_name or sender.email,
        "expires_at": i.expires_at.isoformat(),
    }


def _ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


@router.post("/invites/join/start")
async def join_start(payload: JoinStartIn, request: Request, db: Db) -> dict[str, Any]:
    """Invitation link + name + password: email a code to the invited address."""
    if not await shared_limiter().hit(f"invite-ip:{_ip(request)}", limit=30):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS, "Too many attempts. Try again in a minute."
        )
    try:
        started = await invite_signup.start(
            db, secret=payload.token, name=payload.name, password=payload.password, ip=_ip(request)
        )
    except invites.InviteError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc
    except login_codes.TooSoonError as exc:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            f"A code was just sent. You can ask for another in {exc.retry_after} seconds."
            if exc.retry_after <= 120
            else "Too many codes asked for. Try again in a few minutes.",
            headers={"Retry-After": str(exc.retry_after)},
        ) from exc
    except login_codes.EmailUnavailableError as exc:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "ORION couldn't email your code right now. Try again shortly.",
        ) from exc
    return {
        "challenge": started.challenge,
        "email_hint": started.email_hint,
        "expires_in": started.expires_in,
        "resend_in": started.resend_in,
    }


@router.post("/invites/join/verify")
async def join_verify(
    payload: JoinVerifyIn, request: Request, db: Db, background: BackgroundTasks
) -> dict[str, Any]:
    """The emailed code: create the account, use up the invitation, sign in."""
    if not await shared_limiter().hit(f"login-code-ip:{_ip(request)}", limit=30):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS, "Too many attempts. Try again in a minute."
        )
    try:
        user, workspace, tokens = await invite_signup.finish(
            db, challenge=payload.challenge, code=payload.code
        )
    except login_codes.CodeError as exc:
        detail = str(exc)
        if exc.remaining is not None:
            detail += f" {exc.remaining} {'try' if exc.remaining == 1 else 'tries'} left."
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail) from exc
    background.add_task(
        account_mail.send_joined,
        to=user.email,
        name=user.full_name or user.email,
        workspace=workspace.name,
        role=levels.LEVEL_NAMES[user.level],
        base=account_mail.app_base(payload.app_base),
    )
    return {
        "access_token": tokens.access_token,
        "refresh_token": tokens.refresh_token,
        "token_type": "bearer",
        "expires_in": get_settings().access_token_ttl_seconds,
    }


# ── audit ─────────────────────────────────────────────────────────────────
@router.get("/audit")
async def audit(
    db: Db,
    p: AdminUp,
    access_only: bool = False,
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> dict[str, Any]:
    base = select(AuditLog).where(AuditLog.workspace_id == p.workspace_id)
    if access_only:
        base = base.where(
            or_(*(AuditLog.action.startswith(x) for x in ("access.", "member.", "user.")))
        )
    total = (await db.execute(select(func.count()).select_from(base.subquery()))).scalar_one()
    page = base.order_by(AuditLog.created_at.desc(), AuditLog.id).limit(limit).offset(offset)
    return {"total": total, "items": await _audit_rows(db, p, page)}


__all__ = ["router"]
