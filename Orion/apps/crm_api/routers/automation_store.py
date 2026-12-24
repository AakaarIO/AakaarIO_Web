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
from apps.crm_api.services import automation, automation_steps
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
        if not principal.has_permission("automations", action):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"Missing required permission: automations:{action}",
            )
        return _Caller(workspace_id=principal.workspace_id, user_id=principal.user_id)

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
    return StoreRead(document=row.document if row else {}, version=row.version if row else 0,
                     can_run=allows(workspace, "automation"))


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
    _stamp_run_as(payload.document, before.document if before else {}, principal.user_id)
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
    for a in active:
        if running.get(a.get("id")) == automation.graph_of(a):
            continue
        found = automation_steps.problems(a.get("nodes") or [], a.get("edges") or [])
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
            return StoreRead(document=payload.document, version=created)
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
    return StoreRead(document=payload.document, version=updated)


__all__ = ["router"]
