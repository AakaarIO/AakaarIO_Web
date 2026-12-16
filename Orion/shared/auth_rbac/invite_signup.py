"""Join a workspace from an invitation with your own password.

1. start: the invitation link + a name and password. Nothing is created yet;
   a 6-digit code goes to the invited address (only that address).
2. finish: the code. The account is created, the invitation used up, and
   the person is signed in.

The password is hashed at step 1 and kept only on the code row until step 2
(then cleared). Renewing or cancelling the invitation in between voids the
code, because step 2 re-checks the invitation under a row lock.
"""

from __future__ import annotations

from sqlalchemy.ext.asyncio import AsyncSession

from shared.audit.service import AuditService
from shared.auth_rbac import invites, login_codes
from shared.auth_rbac.password import hash_password
from shared.auth_rbac.plans import PlanLimitError
from shared.auth_rbac.repository import UserRepository
from shared.auth_rbac.service import AuthService, TokenPair
from shared.db.models.user import User
from shared.db.models.workspace import Workspace


async def start(
    db: AsyncSession, *, secret: str, name: str, password: str, ip: str | None
) -> login_codes.Started:
    """Raises InviteError, TooSoonError or EmailUnavailableError."""
    invite, workspace, _ = await invites.find_open(db, secret)
    if await UserRepository(db, workspace.id).get_by_email(invite.email) is not None:
        raise invites.InviteError("You already have an account in this workspace. Sign in instead.")
    return await login_codes.issue(
        db,
        email=invite.email,
        purpose="invite",
        accounts={},
        payload={
            "invite": invite.token_hash,
            "name": name.strip(),
            "password_hash": hash_password(password),
        },
        ip=ip,
        workspace=workspace.name,
    )


async def finish(
    db: AsyncSession, *, challenge: str, code: str
) -> tuple[User, Workspace, TokenPair]:
    """Raises login_codes.CodeError (wrong code, or the invitation stopped working)."""
    row = await login_codes.check(db, challenge=challenge, code=code, purpose="invite")
    payload = row.payload or {}
    try:
        user, workspace = await invites.accept(
            db,
            token_hash=payload.get("invite", ""),
            email=row.email,
            name=payload.get("name") or row.email.split("@")[0],
            external_ref=None,
            password=payload.get("password_hash", ""),
        )
    except (invites.InviteError, PlanLimitError) as exc:
        row.payload = None
        raise await login_codes.burn(db, row, str(exc)) from exc
    row.used_at = login_codes._now()
    row.payload = None  # the password hash now lives only on the account
    await AuditService(db, workspace.id).record(
        action="user.authenticated",
        entity_type="user",
        entity_id=user.id,
        actor_id=user.id,
        after={"email": user.email, "method": "invite+email_code"},
    )
    return user, workspace, AuthService.issue_tokens(user)


__all__ = ["finish", "start"]
