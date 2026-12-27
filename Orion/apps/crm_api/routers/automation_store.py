"""Storage for the workflow builder (apps/web's automation engine).

    GET /api/v1/automation-store          -> {"document": {...}, "version": n}
    PUT /api/v1/automation-store          {"document": {...}, "version": n}
                                          -> 200 {"version": n+1} | 409 on a stale version

One JSON document per workspace, so the Next.js tier holds no state and can
run as many replicas as needed. Writes are optimistic: the caller sends the
version it read, and a concurrent writer gets 409 and retries on fresh data.
"""

from __future__ import annotations

import json
import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.automation import AutomationStore
from apps.crm_api.services import automation, automation_steps, mail
from apps.crm_api.services import automation_secrets as secrets
from shared.auth_rbac.api_key_service import authenticate
from shared.auth_rbac.dependencies import get_current_principal
from shared.auth_rbac.rate_limit import shared_limiter
from shared.db.models.api_key import ApiKeyScope, scope_satisfies
from shared.db.session import get_session

router = APIRouter(prefix="/api/v1/automation-store", tags=["automations"])

MAX_DOCUMENT_BYTES = 5_000_000


class _Caller(BaseModel):
    workspace_id: uuid.UUID
    user_id: uuid.UUID | None
    #: Holds automations:own but not the full permission: sees, saves and runs only
    #: the automations they own (ownerId), never anyone else's.
    own_only: bool = False
    #: May use steps that change things (automations:write or automations:act).
    may_change: bool = True


def _caller(action: str):  # type: ignore[no-untyped-def]
    """A signed-in user holding automations:<action>, or — for machine callers
    such as the MCP endpoint that exposes workflows as tools — a workspace API
    key of sufficient scope (READ for reads, WRITE for writes)."""
    needed = ApiKeyScope.READ if action == "read" else ApiKeyScope.WRITE

    async def _dep(
        request: Request,
        session: Annotated[AsyncSession, Depends(get_session, scope="function")],
        x_api_key: Annotated[str | None, Header()] = None,
    ) -> _Caller:
        if x_api_key:
            key = await authenticate(session, x_api_key)
            if key is None:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid API key"
                )
            if not scope_satisfies(key.scope, needed):
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN, detail="API key scope too low"
                )
            if not await shared_limiter().hit(f"apikey:{key.id}", limit=key.rate_limit_per_minute):
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS, detail="Rate limit exceeded"
                )
            return _Caller(workspace_id=key.workspace_id, user_id=None)
        from fastapi.security import HTTPBearer

        credentials = await HTTPBearer(auto_error=False)(request)
        principal = await get_current_principal(credentials, session)
        full = principal.has_permission("automations", action)
        if not full and not principal.has_permission("automations", "own"):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing required permission: automations:{action}",
            )
        return _Caller(
            workspace_id=principal.workspace_id, user_id=principal.user_id, own_only=not full,
            may_change=bool({"automations:write", "automations:act"} & principal.permissions),
        )  # fmt: skip

    return _dep


class StoreRead(BaseModel):
    document: dict[str, Any]
    version: int
    # May this workspace run workflows right now (plan / add-on)? The web
    # engine checks it before every live run, not only when one is activated.
    can_run: bool | None = None


class StoreWrite(BaseModel):
    document: dict[str, Any]
    version: int = Field(ge=0)


@router.get("", response_model=StoreRead)
async def read_store(
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[_Caller, Depends(_caller("read"))],
) -> StoreRead:
    row = (
        (
            await session.execute(
                select(AutomationStore).where(
                    AutomationStore.workspace_id == principal.workspace_id
                )
            )
        )
        .scalars()
        .first()
    )
    from shared.auth_rbac.plans import allows
    from shared.db.models.workspace import Workspace

    workspace = await session.get(Workspace, principal.workspace_id)
    document = _shown(row.document if row else {}, principal)
    return StoreRead(document=document, version=row.version if row else 0,
                     can_run=allows(workspace, "automation"))


def owner_of(a: dict[str, Any]) -> str | None:
    return str(a["ownerId"]) if isinstance(a, dict) and a.get("ownerId") else None


def mine(document: dict[str, Any], user_id: uuid.UUID | None) -> dict[str, Any]:
    """The part of the store that is this person's: their automations, and the runs
    and history of those. Everything else is left out."""
    me = str(user_id)
    autos = [a for a in document.get("automations") or [] if owner_of(a) == me]
    ids = {a.get("id") for a in autos}
    out = {k: v for k, v in document.items() if k not in ("automations", "runs", "audit")}
    out["automations"] = autos
    for key in ("runs", "audit"):
        out[key] = [x for x in document.get(key) or [] if isinstance(x, dict) and x.get("automationId") in ids]
    return out


def _merge_mine(
    document: dict[str, Any], before: dict[str, Any], caller: _Caller
) -> dict[str, Any]:
    """Someone who sees only their own automations sends only those: put them back
    with everyone else's, untouched. Refuses changing anyone else's, and steps they
    may not use."""
    me = str(caller.user_id)
    theirs = {a.get("id"): a for a in before.get("automations") or [] if isinstance(a, dict) and owner_of(a) != me}
    sent = [a for a in document.get("automations") or [] if isinstance(a, dict)]
    for a in sent:
        if a.get("id") in theirs:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "You can only change automations you made")
        kinds = {n.get("type") for n in a.get("nodes") or [] if isinstance(n, dict)}
        if "MCP Server Trigger" in kinds:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only Admins make automations that outside AI tools can start")
        if not caller.may_change and (blocked := sorted(kinds & automation_steps.CHANGES)):
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                f"{a.get('name') or 'This automation'} uses {blocked[0]}, which changes things. "
                "An Admin can allow such steps in your team's Access",
            )
    ids = {a.get("id") for a in sent}
    out = {**before, **{k: v for k, v in document.items() if k not in ("automations", "runs", "audit")}}
    out["automations"] = [*theirs.values(), *sent]
    for key in ("runs", "audit"):
        kept = [x for x in before.get(key) or [] if isinstance(x, dict) and x.get("automationId") not in ids
                and x.get("automationId") in theirs]  # fmt: skip
        out[key] = kept + [x for x in document.get(key) or [] if isinstance(x, dict) and x.get("automationId") in ids]
    return out


def _shown(document: dict[str, Any], caller: _Caller) -> dict[str, Any]:
    """What this caller is given back: their part of it, with stored secrets hidden."""
    return secrets.masked(mine(document, caller.user_id) if caller.own_only else document)


def _stamp_owner(document: dict[str, Any], before: dict[str, Any], user_id: uuid.UUID | None) -> None:
    """Who owns each automation: whoever saved it first. The browser can't change it."""
    old = {a.get("id"): owner_of(a) for a in before.get("automations") or [] if isinstance(a, dict)}
    for a in document.get("automations") or []:
        if not isinstance(a, dict):
            continue
        if a.get("id") in old:
            if old[a.get("id")]:
                a["ownerId"] = old[a.get("id")]
            else:
                a.pop("ownerId", None)
        elif user_id is not None:
            a["ownerId"] = str(user_id)
        else:
            a.pop("ownerId", None)


def _stamp_run_as(
    document: dict[str, Any], before: dict[str, Any], user_id: uuid.UUID | None
) -> None:
    """Record whose access each automation's "Ask Your Data" steps use.

    The browser never decides this. Whoever saves a changed workflow becomes the
    person it runs as; an unchanged one keeps the person it had. A machine caller
    (an API key) has no access of its own to lend, so it changes nobody.
    """
    old = {a.get("id"): a for a in before.get("automations") or [] if isinstance(a, dict)}
    for a in document.get("automations") or []:
        if not isinstance(a, dict):
            continue
        prev = old.get(a.get("id"))
        same = prev is not None and {**automation.graph_of(prev), "run_as": None} == {
            **automation.graph_of(a),
            "run_as": None,
        }
        if (same or user_id is None) and prev is not None and prev.get("runAs"):
            a["runAs"] = prev["runAs"]
        elif user_id is not None:
            a["runAs"] = str(user_id)
        else:
            a.pop("runAs", None)


async def _log_changes(
    session: AsyncSession, caller: _Caller, before: dict[str, Any], after: dict[str, Any]
) -> None:
    """The audit trail of who did what to which automation. It is kept on the
    server, apart from the document, so nobody who can save the document can edit it."""
    from shared.audit.service import AuditService

    def rows(d: dict[str, Any]) -> dict[str, dict[str, Any]]:
        return {str(a.get("id")): a for a in d.get("automations") or [] if isinstance(a, dict) and a.get("id")}

    def about(a: dict[str, Any]) -> dict[str, Any]:
        return {"id": str(a.get("id"))[:64], "name": str(a.get("name") or "")[:200], "status": a.get("status"),
                "steps": [str(n.get("type"))[:80] for n in a.get("nodes") or [] if isinstance(n, dict)][:60]}  # fmt: skip

    old, new = rows(before), rows(after)
    audit = AuditService(session, caller.workspace_id)
    for ident in old.keys() | new.keys():
        was, now = old.get(ident), new.get(ident)
        if was is None and now is not None:
            action = "automation.created"
        elif now is None and was is not None:
            action = "automation.deleted"
        elif was is not None and now is not None and was.get("status") != now.get("status"):
            action = {"Active": "automation.activated", "Paused": "automation.paused"}.get(
                str(now.get("status")), "automation.status_changed"
            )
        elif was is not None and now is not None and (
            automation.graph_of(was) != automation.graph_of(now) or was.get("name") != now.get("name")
        ):
            action = "automation.edited"
        else:
            continue
        await audit.record(
            action=action, entity_type="automation", actor_id=caller.user_id,
            before=about(was) if was else None, after=about(now) if now else None,
        )  # fmt: skip


@router.put("", response_model=StoreRead)
async def write_store(
    payload: StoreWrite,
    session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    principal: Annotated[_Caller, Depends(_caller("write"))],
) -> StoreRead:
    if len(json.dumps(payload.document, separators=(",", ":"))) > MAX_DOCUMENT_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="automation store too large",
        )
    ws = principal.workspace_id
    # Workflow automation is part of ORION Pro (or the Automation add-on);
    # drafts can be built on any plan, but only an entitled plan can run them.
    from shared.auth_rbac.plans import allows
    from shared.db.models.workspace import Workspace

    workspace = await session.get(Workspace, ws)
    before = await automation.store_of(session, ws)
    earlier = before.document if before else {}
    if principal.own_only:
        payload.document = _merge_mine(payload.document, earlier, principal)
    secrets.seal(payload.document, earlier)
    _stamp_owner(payload.document, earlier, principal.user_id)
    _stamp_run_as(payload.document, earlier, principal.user_id)
    active = [
        a
        for a in payload.document.get("automations", [])
        if isinstance(a, dict) and a.get("status") == "Active"
    ]
    if active and not allows(workspace, "automation"):
        raise HTTPException(
            status_code=status.HTTP_402_PAYMENT_REQUIRED,
            detail="Running workflows is part of ORION Pro (or the Automation add-on)",
        )
    # Only what can really run may be switched on. One that was already on and
    # hasn't changed is left alone.
    running = {a["id"]: automation.graph_of(a) for a in automation.active(before.document if before else {})}
    has_mailbox = await mail.company_box(session, ws) is not None if active else False
    for a in active:
        if running.get(a.get("id")) == automation.graph_of(a):
            continue
        found = automation_steps.problems(a.get("nodes") or [], a.get("edges") or [], has_mailbox)
        if found:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"{a.get('name') or 'This automation'} can't be activated yet. {found[0]['message']}",
            )
    waiting_for = automation.listening(payload.document)
    if payload.version == 0:
        created = (
            await session.execute(
                insert(AutomationStore)
                .values(
                    workspace_id=ws,
                    document=payload.document,
                    listening=waiting_for,
                    version=1,
                    created_by=principal.user_id,
                )
                .on_conflict_do_nothing(constraint="uq_automation_stores_workspace_id")
                .returning(AutomationStore.version)
            )
        ).scalar_one_or_none()
        if created is not None:
            await _log_changes(session, principal, earlier, payload.document)
            return StoreRead(document=_shown(payload.document, principal), version=created)
    updated = (
        await session.execute(
            update(AutomationStore)
            .where(AutomationStore.workspace_id == ws, AutomationStore.version == payload.version)
            .values(
                document=payload.document,
                listening=waiting_for,
                version=AutomationStore.version + 1,
            )
            .returning(AutomationStore.version)
        )
    ).scalar_one_or_none()
    if updated is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT, detail="stale version; reload and retry"
        )
    await _log_changes(session, principal, earlier, payload.document)
    return StoreRead(document=_shown(payload.document, principal), version=updated)


__all__ = ["router"]
