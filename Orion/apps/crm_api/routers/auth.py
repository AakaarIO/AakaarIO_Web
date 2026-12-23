"""Auth routes: register, login, refresh, me.

global_rule 1 in practice: this router resolves a workspace, constructs the
service, and returns. It builds no queries and makes no authorisation
decisions of its own.
"""

from __future__ import annotations

import secrets
import time
import uuid
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel, EmailStr, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.lead import Lead
from apps.crm_api.models.task import Task, TaskStatus
from apps.crm_api.services.vault import has_access
from apps.crm_api.services.work import today
from shared.audit.service import AuditService
from shared.auth_rbac import aakaario_sso, invites, levels, login_codes
from shared.auth_rbac.dependencies import CurrentPrincipal
from shared.auth_rbac.password import BCRYPT_MAX_BYTES, hash_password, verify_password
from shared.auth_rbac.password_policy import PasswordPolicyError, check_new_password
from shared.auth_rbac.plans import PlanLimitError, is_expired
from shared.auth_rbac.rate_limit import shared_limiter
from shared.auth_rbac.schemas import (
    LoginRequest,
    PrincipalRead,
    RefreshRequest,
    RegisterRequest,
    TokenPairResponse,
    UserRead,
)
from shared.auth_rbac.service import (
    AmbiguousWorkspaceError,
    AuthenticationError,
    AuthService,
    DuplicateUserError,
    Principal,
    find_workspace,
)
from shared.auth_rbac.tokens import TokenError, decode_refresh_token
from shared.config.settings import get_settings
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.db.session import get_session
from shared.notifications import account_mail, templates
from shared.timezones import is_valid as valid_timezone
from shared.timezones import zone_for

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])

# Pre-auth there is no token to read tenancy from, so the workspace is named
# explicitly. Every authenticated request derives it from the token instead.
WorkspaceHeader = Annotated[uuid.UUID, Header(alias="X-Workspace-Id")]
# Sign-in may leave it out: the credentials then say which workspace it is.
OptionalWorkspaceHeader = Annotated[uuid.UUID | None, Header(alias="X-Workspace-Id")]

_INVALID_CREDENTIALS = HTTPException(
    status_code=status.HTTP_401_UNAUTHORIZED,
    detail="Invalid credentials",
    headers={"WWW-Authenticate": "Bearer"},
)
_TOO_MANY = HTTPException(
    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
    detail="Too many sign-in attempts. Try again in a few minutes.",
    headers={"Retry-After": "60"},
)


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


@router.post(
    "/register",
    response_model=UserRead,
    status_code=status.HTTP_201_CREATED,
    summary="Create a user in a workspace",
)
async def register(
    payload: RegisterRequest,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    workspace_id: WorkspaceHeader,
) -> UserRead:
    # Anyone who knew (or guessed) a workspace id could join that tenant.
    # Accounts now come from AakaarIO SSO or an admin; open registration is
    # a local/test convenience only (ORION_ALLOW_OPEN_REGISTRATION).
    if not get_settings().open_registration:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Sign in with your AakaarIO account; accounts are not self-registered here",
        )
    service = AuthService(session, workspace_id)
    try:
        user = await service.register_user(
            email=payload.email,
            full_name=payload.full_name,
            password=payload.password,
        )
    except DuplicateUserError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A user with that email already exists in this workspace",
        ) from exc
    except PlanLimitError as exc:
        raise HTTPException(status_code=status.HTTP_402_PAYMENT_REQUIRED, detail=str(exc)) from exc
    return UserRead.model_validate(user)


@router.post(
    "/login",
    response_model=TokenPairResponse,
    summary="Exchange credentials for an access + refresh token pair",
)
async def login(
    payload: LoginRequest,
    request: Request,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    workspace_id: OptionalWorkspaceHeader = None,
) -> TokenPairResponse:
    settings = get_settings()
    if settings.email_code_required:
        # Password alone is not enough: /login/start + /login/verify instead.
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Sign in with the code ORION emails you")
    limiter = shared_limiter()
    # Per-IP throttle plus a per-account failure lockout, both in Redis so
    # they hold across every replica (a per-process limit multiplies by N).
    if not await limiter.hit(
        f"login-ip:{_client_ip(request)}", limit=settings.login_rate_limit_per_minute
    ):
        raise _TOO_MANY
    account = f"login-fail:{workspace_id or 'any'}:{payload.email.lower()}"
    if (
        await limiter.count(account, window_seconds=settings.login_lockout_seconds)
        >= settings.login_max_failures
    ):
        raise _TOO_MANY

    try:
        if workspace_id is None:
            workspace_id = await find_workspace(
                session, email=payload.email, password=payload.password
            )
        service = AuthService(session, workspace_id)
        _, tokens = await service.authenticate(email=payload.email, password=payload.password)
    except AmbiguousWorkspaceError as exc:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "This account is in more than one workspace. Enter the Workspace ID to choose one.",
        ) from exc
    except AuthenticationError as exc:
        await limiter.hit(account, limit=10**9, window_seconds=settings.login_lockout_seconds)
        raise _INVALID_CREDENTIALS from exc

    return TokenPairResponse(
        access_token=tokens.access_token,
        refresh_token=tokens.refresh_token,
        expires_in=get_settings().access_token_ttl_seconds,
    )


class LoginStartResponse(BaseModel):
    challenge: str
    email_hint: str
    expires_in: int
    resend_in: int


@router.post(
    "/login/start",
    response_model=LoginStartResponse,
    summary="Check email and password, then email a 6-digit sign-in code",
)
async def login_start(
    payload: LoginRequest,
    request: Request,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> LoginStartResponse:
    settings = get_settings()
    limiter = shared_limiter()
    ip = _client_ip(request)
    if not await limiter.hit(f"login-ip:{ip}", limit=settings.login_rate_limit_per_minute):
        raise _TOO_MANY
    account = f"login-fail:any:{payload.email.lower()}"
    if (
        await limiter.count(account, window_seconds=settings.login_lockout_seconds)
        >= settings.login_max_failures
    ):
        raise _TOO_MANY
    try:
        started = await login_codes.start(
            session, email=payload.email, password=payload.password, ip=ip
        )
    except AuthenticationError as exc:
        await limiter.hit(account, limit=10**9, window_seconds=settings.login_lockout_seconds)
        raise _INVALID_CREDENTIALS from exc
    except login_codes.TooSoonError as exc:
        wait = exc.retry_after
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            (
                f"A code was just sent. You can ask for another in {wait} seconds."
                if wait <= 120
                else "Too many codes asked for. Try again in a few minutes."
            ),
            headers={"Retry-After": str(wait)},
        ) from exc
    except login_codes.EmailUnavailableError as exc:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "ORION couldn't email your sign-in code right now. Try again shortly.",
        ) from exc
    return LoginStartResponse(
        challenge=started.challenge,
        email_hint=started.email_hint,
        expires_in=started.expires_in,
        resend_in=started.resend_in,
    )


class LoginVerifyRequest(BaseModel):
    challenge: str = Field(min_length=20, max_length=200)
    code: str = Field(pattern=r"^\d{6}$")
    workspace_id: uuid.UUID | None = None
    # Where ORION is open (origin + base path), for the link in the alert email.
    app_base: str | None = Field(default=None, max_length=300)


async def _glance(session: AsyncSession, user: User) -> templates.Glance | None:
    """The person's day at a glance for the sign-in email. Never fails a sign-in."""
    try:
        day = today()
        mine = (
            Task.workspace_id == user.workspace_id,
            Task.assigned_to == user.id,
            Task.status == TaskStatus.OPEN,
        )
        due_today = await session.scalar(
            select(func.count()).select_from(Task).where(*mine, Task.due_date == day)
        )
        overdue = await session.scalar(
            select(func.count()).select_from(Task).where(*mine, Task.due_date < day)
        )
        leads = (
            select(func.count())
            .select_from(Lead)
            .where(
                Lead.workspace_id == user.workspace_id,
                Lead.created_at >= datetime.now(UTC) - timedelta(days=7),
            )
        )
        if user.level < levels.ADMIN:
            leads = leads.where(Lead.owner_id == user.id)
        new_leads = await session.scalar(leads)
        return templates.Glance(
            due_today=int(due_today or 0), overdue=int(overdue or 0), new_leads=int(new_leads or 0)
        )
    except Exception:  # the numbers are a nicety; the email still goes out
        return None


async def _alert(
    background: BackgroundTasks,
    request: Request,
    session: AsyncSession,
    user: User,
    workspace_name: str,
    method: str,
    app_base: str | None,
    *,
    every_time: bool = True,
) -> None:
    """Queue the welcome-back email; it never delays or fails the sign-in."""
    background.add_task(
        account_mail.send_signin_alert,
        to=user.email,
        user_id=str(user.id),
        name=user.full_name or user.email,
        workspace=workspace_name,
        ip=_client_ip(request),
        user_agent=request.headers.get("user-agent"),
        method=method,
        base=account_mail.app_base(app_base),
        glance=await _glance(session, user),
        every_time=every_time,
        timezone=str(zone_for(user, await session.get(Workspace, user.workspace_id))),
    )


class WorkspaceOption(BaseModel):
    id: uuid.UUID
    name: str
    level_name: str


class LoginVerifyResponse(BaseModel):
    """Tokens, or (when the password opens several workspaces) the list to
    pick from; send the same code again with the chosen workspace_id."""

    access_token: str | None = None
    refresh_token: str | None = None
    token_type: str = "bearer"
    expires_in: int | None = None
    choose: list[WorkspaceOption] = Field(default_factory=list)


@router.post(
    "/login/verify",
    response_model=LoginVerifyResponse,
    summary="Exchange the emailed sign-in code for a session",
)
async def login_verify(
    payload: LoginVerifyRequest,
    request: Request,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    background: BackgroundTasks,
) -> LoginVerifyResponse:
    if not await shared_limiter().hit(f"login-code-ip:{_client_ip(request)}", limit=30):
        raise _TOO_MANY
    try:
        result = await login_codes.verify(
            session,
            challenge=payload.challenge,
            code=payload.code,
            workspace_id=payload.workspace_id,
        )
    except login_codes.CodeError as exc:
        detail = str(exc)
        if exc.remaining is not None:
            detail += f" {exc.remaining} {'try' if exc.remaining == 1 else 'tries'} left."
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail) from exc
    if isinstance(result, list):
        return LoginVerifyResponse(
            choose=[
                WorkspaceOption(id=c.workspace_id, name=c.name, level_name=c.level_name)
                for c in result
            ]
        )
    user, tokens = result
    workspace = await session.get(Workspace, user.workspace_id)
    await _alert(
        background,
        request,
        session,
        user,
        workspace.name if workspace else "ORION",
        "Email, password and emailed code",
        payload.app_base,
    )
    return LoginVerifyResponse(
        access_token=tokens.access_token,
        refresh_token=tokens.refresh_token,
        expires_in=get_settings().access_token_ttl_seconds,
    )


@router.post(
    "/refresh",
    response_model=TokenPairResponse,
    summary="Mint a new access token from a refresh token",
)
async def refresh(
    payload: RefreshRequest,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> TokenPairResponse:
    """Rotating refresh: every refresh token works exactly once.

    Presenting one a second time means it was copied, so every token for the
    account is revoked (token_version bump) and both parties must sign in
    again. Tenancy comes from the token itself, so no header is needed.
    """
    try:
        claims = decode_refresh_token(payload.refresh_token)
    except TokenError as exc:
        raise _INVALID_CREDENTIALS from exc

    service = AuthService(session, claims.workspace_id)
    ttl = max(1, int(claims.expires_at.timestamp() - time.time()) + 60)
    if not claims.jti or not await shared_limiter().once(f"refresh:{claims.jti}", ttl_seconds=ttl):
        await service.revoke_all_tokens(claims.user_id, reason="refresh_token_reuse")
        # get_session rolls back when the handler raises; the revocation must stick.
        await session.commit()
        raise _INVALID_CREDENTIALS

    # Re-check the user still exists, is active, and was not revoked since.
    principal = await service.load_principal(claims.user_id, token_version=claims.token_version)
    user = await service.get_user(claims.user_id) if principal else None
    if principal is None or user is None:
        raise _INVALID_CREDENTIALS

    tokens = AuthService.issue_tokens(user)
    return TokenPairResponse(
        access_token=tokens.access_token,
        refresh_token=tokens.refresh_token,
        expires_in=get_settings().access_token_ttl_seconds,
    )


@router.post(
    "/logout-all",
    status_code=status.HTTP_204_NO_CONTENT,
    response_model=None,
    summary="Revoke every token for the current user",
)
async def logout_all(
    principal: CurrentPrincipal,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> None:
    await AuthService(session, principal.workspace_id).revoke_all_tokens(
        principal.user_id, reason="logout_all"
    )


class ResetStart(BaseModel):
    email: EmailStr


class ResetFinish(BaseModel):
    challenge: str = Field(min_length=20, max_length=200)
    code: str = Field(pattern=r"^[0-9]{6}$")
    new_password: str = Field(min_length=1, max_length=BCRYPT_MAX_BYTES)
    workspace_id: uuid.UUID | None = None


@router.post("/password/reset/start")
async def reset_start(
    payload: ResetStart,
    request: Request,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> dict[str, str]:
    ip = _client_ip(request)
    email = payload.email.lower()
    if not await shared_limiter().hit(f"reset-ip:{ip}", limit=10):
        raise _TOO_MANY
    if not await shared_limiter().hit(f"reset-email:{email}", limit=3, window_seconds=600):
        raise _TOO_MANY
    users = await session.scalars(
        select(User).where(
            User.email == email,
            User.is_active.is_(True),
            User.hashed_password != aakaario_sso.SSO_ONLY_PASSWORD,
        )
    )
    accounts = {str(u.id): int(u.token_version or 0) for u in users}
    # Return the same response shape for absent, SSO-only and throttled accounts.
    challenge = secrets.token_urlsafe(32)
    if accounts:
        try:
            started = await login_codes.issue(
                session, email=email, purpose="reset", accounts=accounts, payload=None, ip=ip
            )
            challenge = started.challenge
        except login_codes.TooSoonError:
            pass
        except login_codes.EmailUnavailableError as exc:
            raise HTTPException(503, "Unable to send email. Try again later.") from exc
    return {"challenge": challenge}


@router.post("/password/reset/finish")
async def reset_finish(
    payload: ResetFinish,
    request: Request,
    background: BackgroundTasks,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> dict[str, list[dict[str, str]]]:
    if not await shared_limiter().hit(f"reset-check:{_client_ip(request)}", limit=30):
        raise _TOO_MANY
    try:
        row = await login_codes.check(
            session, challenge=payload.challenge, code=payload.code, purpose="reset"
        )
    except login_codes.CodeError as exc:
        raise HTTPException(400, str(exc)) from exc
    matches = await session.execute(
        select(User, Workspace)
        .join(Workspace, Workspace.id == User.workspace_id)
        .where(
            User.email == row.email,
            User.is_active.is_(True),
            User.hashed_password != aakaario_sso.SSO_ONLY_PASSWORD,
        )
        .order_by(User.id)
        .with_for_update(of=User)
    )
    eligible = [
        (u, w) for u, w in matches if row.accounts.get(str(u.id)) == int(u.token_version or 0)
    ]
    if payload.workspace_id is None and len(eligible) > 1:
        return {"choose": [{"id": str(w.id), "name": w.name} for _, w in eligible]}
    user = next((u for u, w in eligible if payload.workspace_id in (None, w.id)), None)
    if user is None:
        raise HTTPException(400, "Account changed. Request a new code.")
    _policy(payload.new_password, user)
    if verify_password(payload.new_password, user.hashed_password):
        raise HTTPException(422, "Choose a different password.")
    row.used_at = datetime.now(UTC)
    user.hashed_password = hash_password(payload.new_password)
    _changed(user, request, background, None)
    await session.flush()
    await AuditService(session, user.workspace_id).record(
        action="user.password_reset", entity_type="user", entity_id=user.id, actor_id=user.id
    )
    return {"choose": []}


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=200)
    # Characters, a cheap bound; the policy checks the real 72-byte limit.
    new_password: str = Field(min_length=1, max_length=BCRYPT_MAX_BYTES)
    app_base: str | None = Field(default=None, max_length=300)


_WRONG_MAX, _WRONG_WINDOW = 5, 900


def _policy(password: str, user: User) -> None:
    try:
        check_new_password(password, email=user.email or "", name=user.full_name or "")
    except PasswordPolicyError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc


def _changed(
    user: User, request: Request, background: BackgroundTasks, app_base: str | None
) -> None:
    """End every other session and tell the owner by email."""
    user.must_change_password = False
    user.token_version = (user.token_version or 0) + 1
    background.add_task(
        account_mail.send_password_changed,
        to=user.email,
        name=user.full_name or user.email,
        ip=_client_ip(request),
        user_agent=request.headers.get("user-agent"),
        base=account_mail.app_base(app_base),
    )


@router.post(
    "/change-password",
    response_model=TokenPairResponse,
    summary="Change your password; signs out every other session",
)
async def change_password(
    payload: ChangePasswordRequest,
    principal: CurrentPrincipal,
    request: Request,
    background: BackgroundTasks,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> TokenPairResponse:
    if not await shared_limiter().hit(f"pw-change:{principal.user_id}", limit=10):
        raise _TOO_MANY
    user = await session.get(User, principal.user_id)
    if user is None or user.workspace_id != principal.workspace_id:
        raise _INVALID_CREDENTIALS
    if user.hashed_password == aakaario_sso.SSO_ONLY_PASSWORD:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "You don't have a password yet. Set one instead."
        )
    # Wrong guesses lock the form for 15 minutes after 5, like sign-in does.
    wrong_key = f"pw-change-wrong:{principal.user_id}"
    if await shared_limiter().count(wrong_key, window_seconds=_WRONG_WINDOW) >= _WRONG_MAX:
        raise _TOO_MANY
    if not verify_password(payload.current_password, user.hashed_password):
        await shared_limiter().hit(wrong_key, limit=10**9, window_seconds=_WRONG_WINDOW)
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Your current password isn't right")
    if payload.new_password == payload.current_password:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, "Choose a password different from the current one"
        )
    _policy(payload.new_password, user)
    user.hashed_password = hash_password(payload.new_password)
    _changed(user, request, background, payload.app_base)  # other sessions end now
    await session.flush()
    await AuditService(session, principal.workspace_id).record(
        action="user.password_changed",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
    )
    tokens = AuthService.issue_tokens(user)
    return TokenPairResponse(
        access_token=tokens.access_token,
        refresh_token=tokens.refresh_token,
        expires_in=get_settings().access_token_ttl_seconds,
    )


class SSOExchangeRequest(BaseModel):
    token: str = Field(min_length=20, max_length=4096)
    # The secret from an invitation link, when joining someone's workspace.
    invite: str | None = Field(default=None, min_length=20, max_length=200)
    app_base: str | None = Field(default=None, max_length=300)


class SSOExchangeResponse(TokenPairResponse):
    workspace_id: uuid.UUID
    provisioned: bool


@router.post(
    "/sso/aakaario",
    response_model=SSOExchangeResponse,
    summary="Exchange an AakaarIO hand-off token for an Orion session",
)
async def sso_aakaario(
    payload: SSOExchangeRequest,
    request: Request,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    background: BackgroundTasks,
) -> SSOExchangeResponse:
    if not await shared_limiter().hit(f"sso-ip:{_client_ip(request)}", limit=30):
        raise _TOO_MANY
    try:
        result = await aakaario_sso.exchange(session, payload.token, payload.invite)
    except aakaario_sso.NotEntitledError as exc:
        raise HTTPException(status_code=status.HTTP_402_PAYMENT_REQUIRED, detail=str(exc)) from exc
    except aakaario_sso.InvitationError as exc:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail=str(exc)) from exc
    except aakaario_sso.SSOError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc
    await _alert(
        background,
        request,
        session,
        result.user,
        result.workspace.name,
        "AakaarIO",
        payload.app_base,
        every_time=False,  # AakaarIO hands people over often: once per device a day
    )
    return SSOExchangeResponse(
        access_token=result.tokens.access_token,
        refresh_token=result.tokens.refresh_token,
        expires_in=get_settings().access_token_ttl_seconds,
        workspace_id=result.workspace.id,
        provisioned=result.provisioned,
    )


@router.get("/me", response_model=PrincipalRead, summary="Describe the current caller")
async def me(
    principal: CurrentPrincipal,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> PrincipalRead:
    workspace = await session.get(Workspace, principal.workspace_id)
    user = await session.get(User, principal.user_id)
    return PrincipalRead(
        user_id=principal.user_id,
        workspace_id=principal.workspace_id,
        email=principal.email,
        full_name=(user.full_name if user and user.workspace_id == principal.workspace_id else "")
        or "",
        permissions=sorted(principal.permissions),
        level=principal.level,
        level_name=levels.LEVEL_NAMES[principal.level],
        workspace_name=workspace.name if workspace else "",
        vault=await has_access(session, principal),
        must_change_password=bool(user and user.must_change_password),
        has_password=bool(user and user.hashed_password != aakaario_sso.SSO_ONLY_PASSWORD),
        aakaario_linked=bool(user and user.external_ref),
        plan=workspace.plan if workspace else None,
        plan_expires_at=workspace.plan_expires_at if workspace else None,
        entitlements=(workspace.entitlements or {}) if workspace else {},
        timezone=user.timezone if user else None,
        workspace_timezone=workspace.timezone if workspace else None,
        effective_timezone=str(zone_for(user, workspace)),
    )


# ── your own account, edited in ORION ─────────────────────────────────────
class ProfileUpdate(BaseModel):
    """Send only what changes. A time zone is an IANA name ("Europe/London");
    an empty string clears it. `workspace_timezone` needs Admin or above."""

    full_name: str | None = Field(default=None, min_length=1, max_length=200)
    timezone: str | None = Field(default=None, max_length=64)
    workspace_timezone: str | None = Field(default=None, max_length=64)


def _zone_or_none(name: str) -> str | None:
    name = name.strip()
    if not name:
        return None
    if not valid_timezone(name):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Pick a time zone from the list")
    return name


@router.patch("/me", response_model=PrincipalRead, summary="Change your name or time zone")
async def update_me(
    payload: ProfileUpdate,
    principal: CurrentPrincipal,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> PrincipalRead:
    user = await session.get(User, principal.user_id)
    if user is None or user.workspace_id != principal.workspace_id:
        raise _INVALID_CREDENTIALS
    audit = AuditService(session, principal.workspace_id)
    if payload.full_name is not None:
        name = " ".join(payload.full_name.split())
        if not name or any(ord(ch) < 32 for ch in payload.full_name):
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Enter your name")
        before = user.full_name
        user.full_name = name
        await session.flush()
        await audit.record(
            action="user.name_changed",
            entity_type="user",
            entity_id=user.id,
            actor_id=user.id,
            before={"full_name": before},
            after={"full_name": name},
        )
    if payload.timezone is not None:
        tz = _zone_or_none(payload.timezone)
        if tz != user.timezone:
            before_tz, user.timezone = user.timezone, tz
            await session.flush()
            await audit.record(
                action="user.timezone_changed",
                entity_type="user",
                entity_id=user.id,
                actor_id=user.id,
                before={"timezone": before_tz},
                after={"timezone": tz},
            )
    if payload.workspace_timezone is not None:
        if principal.level < levels.ADMIN:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only an Admin or Owner can change this")
        tz = _zone_or_none(payload.workspace_timezone)
        workspace = await session.get(Workspace, principal.workspace_id)
        if workspace is not None and tz != workspace.timezone:
            before_tz, workspace.timezone = workspace.timezone, tz
            await session.flush()
            await audit.record(
                action="workspace.timezone_changed",
                entity_type="workspace",
                entity_id=workspace.id,
                actor_id=user.id,
                before={"timezone": before_tz},
                after={"timezone": tz},
            )
    return await me(principal, session)


class EmailChangeStart(BaseModel):
    new_email: EmailStr


class EmailChangeVerify(BaseModel):
    challenge: str = Field(min_length=20, max_length=200)
    code: str = Field(pattern=r"^\d{6}$")
    app_base: str | None = Field(default=None, max_length=300)


async def _email_taken(session: AsyncSession, workspace_id: uuid.UUID, email: str) -> bool:
    found = await session.scalar(
        select(func.count())
        .select_from(User)
        .where(User.workspace_id == workspace_id, User.email == email)
    )
    return bool(found)


@router.post(
    "/email/start",
    response_model=LoginStartResponse,
    summary="Email a code to a new address before it becomes your sign-in email",
)
async def email_change_start(
    payload: EmailChangeStart,
    principal: CurrentPrincipal,
    request: Request,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> LoginStartResponse:
    if not await shared_limiter().hit(f"email-change:{principal.user_id}", limit=5):
        raise _TOO_MANY
    new = str(payload.new_email).strip().lower()
    user = await session.get(User, principal.user_id)
    if user is None or user.workspace_id != principal.workspace_id:
        raise _INVALID_CREDENTIALS
    if new == user.email:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "That's already your email")
    if await _email_taken(session, principal.workspace_id, new):
        raise HTTPException(
            status.HTTP_409_CONFLICT, "Someone in this workspace already uses that email"
        )
    try:
        started = await login_codes.issue(
            session,
            email=new,
            purpose="email",
            accounts={str(user.id): int(user.token_version or 0)},
            payload={"user_id": str(user.id)},
            ip=_client_ip(request),
        )
    except login_codes.TooSoonError as exc:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            (
                f"A code was just sent. You can ask for another in {exc.retry_after} seconds."
                if exc.retry_after <= 120
                else "Too many codes asked for. Try again in a few minutes."
            ),
            headers={"Retry-After": str(exc.retry_after)},
        ) from exc
    except login_codes.EmailUnavailableError as exc:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "ORION couldn't email the code right now. Try again shortly.",
        ) from exc
    return LoginStartResponse(
        challenge=started.challenge,
        email_hint=started.email_hint,
        expires_in=started.expires_in,
        resend_in=started.resend_in,
    )


@router.post("/email/verify", response_model=PrincipalRead, summary="Confirm your new email")
async def email_change_verify(
    payload: EmailChangeVerify,
    principal: CurrentPrincipal,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    background: BackgroundTasks,
) -> PrincipalRead:
    try:
        row = await login_codes.check(
            session, challenge=payload.challenge, code=payload.code, purpose="email"
        )
    except login_codes.CodeError as exc:
        detail = str(exc)
        if exc.remaining is not None:
            detail += f" {exc.remaining} {'try' if exc.remaining == 1 else 'tries'} left."
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail) from exc
    user = await session.get(User, principal.user_id)
    # The code belongs to this person, and nothing was revoked since it was sent.
    if (
        user is None
        or (row.payload or {}).get("user_id") != str(user.id)
        or row.accounts.get(str(user.id)) != int(user.token_version or 0)
    ):
        err = await login_codes.burn(session, row, "This code is for a different request.")
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, str(err))
    if await _email_taken(session, principal.workspace_id, row.email):
        err = await login_codes.burn(
            session, row, "Someone in this workspace already uses that email."
        )
        raise HTTPException(status.HTTP_409_CONFLICT, str(err))
    old = user.email
    user.email = row.email
    row.used_at = login_codes._now()
    await session.flush()
    await AuditService(session, principal.workspace_id).record(
        action="user.email_changed",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        before={"email": old},
        after={"email": row.email},
    )
    background.add_task(
        account_mail.send_email_changed,
        old=old,
        new=row.email,
        name=user.full_name or old,
        base=account_mail.app_base(payload.app_base),
        timezone=str(zone_for(user, await session.get(Workspace, user.workspace_id))),
    )
    principal = Principal(
        user_id=principal.user_id,
        workspace_id=principal.workspace_id,
        email=row.email,
        permissions=principal.permissions,
        level=principal.level,
    )
    return await me(principal, session)


class SetPasswordRequest(BaseModel):
    new_password: str = Field(min_length=1, max_length=BCRYPT_MAX_BYTES)
    app_base: str | None = Field(default=None, max_length=300)


@router.post(
    "/password/set",
    response_model=TokenPairResponse,
    summary="Give an AakaarIO-only account a password; signs out every other session",
)
async def set_password(
    payload: SetPasswordRequest,
    principal: CurrentPrincipal,
    request: Request,
    background: BackgroundTasks,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> TokenPairResponse:
    if not await shared_limiter().hit(f"pw-change:{principal.user_id}", limit=10):
        raise _TOO_MANY
    user = await session.get(User, principal.user_id)
    if user is None or user.workspace_id != principal.workspace_id:
        raise _INVALID_CREDENTIALS
    if user.hashed_password != aakaario_sso.SSO_ONLY_PASSWORD:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "You already have a password. Change it instead."
        )
    _policy(payload.new_password, user)
    user.hashed_password = hash_password(payload.new_password)
    _changed(user, request, background, payload.app_base)
    await session.flush()
    await AuditService(session, principal.workspace_id).record(
        action="user.password_set",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
    )
    tokens = AuthService.issue_tokens(user)
    return TokenPairResponse(
        access_token=tokens.access_token,
        refresh_token=tokens.refresh_token,
        expires_in=get_settings().access_token_ttl_seconds,
    )


class WorkspaceChoice(BaseModel):
    id: uuid.UUID
    name: str
    level_name: str
    current: bool


class SwitchRequest(BaseModel):
    workspace_id: uuid.UUID


async def _my_workspaces(
    session: AsyncSession, principal: Principal
) -> list[tuple[User, Workspace]]:
    """Memberships of the same AakaarIO account. Only SSO sets `external_ref`,
    so sharing an email address is never enough to appear here."""
    user = await AuthService(session, principal.workspace_id).get_user(principal.user_id)
    if user is None or not user.external_ref:
        return []
    return await invites.memberships(session, user.external_ref)


@router.get("/workspaces", response_model=list[WorkspaceChoice], summary="Workspaces I belong to")
async def my_workspaces(
    principal: CurrentPrincipal,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> list[WorkspaceChoice]:
    return [
        WorkspaceChoice(
            id=w.id,
            name=w.name,
            level_name=levels.LEVEL_NAMES[u.level],
            current=w.id == principal.workspace_id,
        )
        for u, w in await _my_workspaces(session, principal)
    ]


@router.post("/switch", response_model=TokenPairResponse, summary="Open another of my workspaces")
async def switch_workspace(
    payload: SwitchRequest,
    principal: CurrentPrincipal,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> TokenPairResponse:
    for user, workspace in await _my_workspaces(session, principal):
        if workspace.id != payload.workspace_id:
            continue
        if is_expired(workspace):
            raise HTTPException(
                status.HTTP_402_PAYMENT_REQUIRED, "That workspace's ORION plan has ended"
            )
        tokens = AuthService.issue_tokens(user)
        return TokenPairResponse(
            access_token=tokens.access_token,
            refresh_token=tokens.refresh_token,
            expires_in=get_settings().access_token_ttl_seconds,
        )
    raise HTTPException(status.HTTP_404_NOT_FOUND, "Workspace not found")


__all__ = ["router"]
