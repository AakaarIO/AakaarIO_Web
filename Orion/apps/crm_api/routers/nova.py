"""Nova, the AI assistant.

GET    /api/v1/nova                 ready? questions left, what it can read for me
GET    /api/v1/nova/usage           what each kind of work used this month       Admin+
GET    /api/v1/nova/chats           my conversations
GET    /api/v1/nova/chats/{id}      one of mine, with its messages
DELETE /api/v1/nova/chats/{id}      delete one of mine
POST   /api/v1/nova/ask             ask; the answer streams back as server-sent events
POST   /api/v1/nova/build           build an automation, or improve the one sent (automations:write)
POST   /api/v1/nova/messages/{id}/steps/{n}   run step n of the plan in one of my answers
POST   /api/v1/nova/messages/{id}/cancel      drop the rest of that plan

Conversations are private: not even an Owner can open someone else's.
"""

from __future__ import annotations

import copy
import json
import logging
import uuid
from collections.abc import AsyncIterator
from datetime import date
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.nova import NovaChat, NovaMessage, NovaModelUsage
from apps.crm_api.services import github_sync, nova, nova_actions, nova_models, nova_tools
from shared.auth_rbac import levels
from shared.auth_rbac.dependencies import get_current_principal
from shared.auth_rbac.rate_limit import shared_limiter
from shared.auth_rbac.service import Principal
from shared.db.models.workspace import Workspace
from shared.db.session import get_session, get_sessionmaker
from shared.integrations import gemini

log = logging.getLogger("orion.nova")

router = APIRouter(prefix="/api/v1/nova", tags=["nova"])
Db = Annotated[AsyncSession, Depends(get_session, scope="function")]
Me = Annotated[Principal, Depends(get_current_principal)]
AdminUp = Annotated[Principal, Depends(levels.require_level(levels.ADMIN))]


class AskIn(BaseModel):
    text: str = Field(min_length=1, max_length=2000)
    chat_id: uuid.UUID | None = None
    page: str = Field(default="", max_length=60, pattern=r"^[\w /&-]*$")


class NodeIn(BaseModel):
    model_config = ConfigDict(extra="allow")
    id: str = Field(min_length=1, max_length=80)
    type: str = Field(min_length=1, max_length=80)
    x: float = 0
    y: float = 0
    config: dict[str, Any] = Field(default_factory=dict)


class EdgeIn(BaseModel):
    model_config = ConfigDict(extra="allow")
    id: str = Field(max_length=200)
    source: str
    target: str


class FlowIn(BaseModel):
    name: str = Field(default="", max_length=300)
    description: str = Field(default="", max_length=5000)
    nodes: list[NodeIn] = Field(min_length=1, max_length=100)
    edges: list[EdgeIn] = Field(default_factory=list, max_length=300)


class BuildIn(BaseModel):
    text: str = Field(min_length=5, max_length=3000)
    # What's on the canvas, to improve. Left out: build a new one.
    current: FlowIn | None = None
    earlier: list[Annotated[str, Field(max_length=2000)]] = Field(
        default_factory=list, max_length=5
    )
    # May Nova ask before building? The builder allows it twice, then not again.
    ask: bool = False


async def _builder(p: Me) -> Principal:
    """Whoever may make automations: all of them (automations:write), or their own
    (automations:own). Nova only drafts; saving checks the steps against their access."""
    if not ({"automations:write", "automations:own"} & p.permissions):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Missing required permission: automations:write")
    return p


Builder = Annotated[Principal, Depends(_builder)]


def _stream(events: AsyncIterator[str]) -> StreamingResponse:
    return StreamingResponse(
        events,
        media_type="text/event-stream",
        headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"},
    )


async def _count(db: AsyncSession, p: Principal) -> date:
    """Use one of the month's questions, or say why not."""
    if not await shared_limiter().hit(f"nova:{p.user_id}", limit=12):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS, "That's a lot of questions. Wait a minute"
        )
    limit = nova.allowance(await db.get(Workspace, p.workspace_id))
    month = nova.month_start()
    if not await nova.take(db, p.workspace_id, limit):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"Your company has used its {limit} Nova questions for this month",
        )
    return month


async def _mine(db: AsyncSession, p: Principal, chat_id: uuid.UUID) -> NovaChat:
    found = await db.execute(
        select(NovaChat).where(
            NovaChat.id == chat_id,
            NovaChat.workspace_id == p.workspace_id,
            NovaChat.user_id == p.user_id,
        )
    )
    chat = found.scalar_one_or_none()
    if chat is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Conversation not found")
    return chat


@router.get("")
async def overview(db: Db, p: Me) -> dict[str, Any]:
    conn = await github_sync.connection_of(db, p.workspace_id)
    limit = nova.allowance(await db.get(Workspace, p.workspace_id))
    return {
        "ready": gemini.configured(),
        "used": await nova.used(db, p.workspace_id),
        "limit": limit,
        "repositories": nova_tools.readable(conn, p),
        "github_connected": conn is not None,
    }


@router.get("/usage")
async def usage(db: Db, p: AdminUp) -> dict[str, Any]:
    month = nova.month_start()
    rows = (
        await db.execute(
            select(NovaModelUsage).where(
                NovaModelUsage.workspace_id == p.workspace_id, NovaModelUsage.month == month
            )
        )
    ).scalars()
    by: dict[str, list[NovaModelUsage]] = {}
    for r in rows:
        by.setdefault(r.job, []).append(r)
    out = []
    for job, (name, about) in nova_models.JOBS.items():
        mine = by.get(job, [])
        answer = next(k for k in reversed(nova_models.STEPS) if k.startswith(f"{job}."))
        if job == "build":
            answer = "build.first"
        calls = sum(r.calls for r in mine)
        out.append(
            {
                "job": job,
                "name": name,
                "about": about,
                "model": nova_models.step(answer).models[0],
                "calls": calls,
                "failed": sum(r.failed for r in mine),
                "tokens": sum(r.tokens_in + r.tokens_out for r in mine),
                "seconds": round(sum(r.ms for r in mine) / calls / 1000, 1) if calls else None,
                "models": [
                    {"model": r.model, "calls": r.calls, "failed": r.failed, "tokens_in": r.tokens_in,
                     "tokens_out": r.tokens_out, "tokens_cached": r.tokens_cached}
                    for r in sorted(mine, key=lambda r: -r.calls)
                ],
            }
        )  # fmt: skip
    return {"month": month.isoformat(), "jobs": out}


@router.get("/chats")
async def chats(db: Db, p: Me) -> list[dict[str, Any]]:
    rows = await db.execute(
        select(NovaChat)
        .where(NovaChat.workspace_id == p.workspace_id, NovaChat.user_id == p.user_id)
        .order_by(NovaChat.updated_at.desc())
        .limit(50)
    )
    return [
        {"id": str(c.id), "title": c.title, "updated_at": c.updated_at.isoformat()}
        for c in rows.scalars()
    ]


@router.get("/chats/{chat_id}")
async def chat(chat_id: uuid.UUID, db: Db, p: Me) -> dict[str, Any]:
    c = await _mine(db, p, chat_id)
    rows = await db.execute(
        select(NovaMessage)
        .where(NovaMessage.chat_id == c.id)
        .order_by(NovaMessage.created_at)
        .limit(400)
    )
    return {
        "id": str(c.id),
        "title": c.title,
        "messages": [
            {"id": str(m.id), "role": m.role, "text": m.text, **(m.meta or {})}
            for m in rows.scalars()
        ],
    }


@router.delete("/chats/{chat_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete(chat_id: uuid.UUID, db: Db, p: Me) -> None:
    await db.delete(await _mine(db, p, chat_id))


@router.post("/ask")
async def ask(payload: AskIn, db: Db, p: Me) -> StreamingResponse:
    question = payload.text.strip()
    if not question:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Type a question first")
    if not gemini.configured():
        raise HTTPException(status.HTTP_409_CONFLICT, "Nova isn't set up on this server yet")
    c = await _mine(db, p, payload.chat_id) if payload.chat_id else None
    month = await _count(db, p)
    if c is None:
        c = NovaChat(
            workspace_id=p.workspace_id,
            created_by=p.user_id,
            user_id=p.user_id,
            title=" ".join(question.split())[:80],
        )
        db.add(c)
        await db.flush()
    db.add(
        NovaMessage(
            workspace_id=p.workspace_id,
            created_by=p.user_id,
            chat_id=c.id,
            role="user",
            text=question,
        )
    )
    chat_id = c.id
    await db.commit()  # saved before the answer starts

    async def events() -> AsyncIterator[str]:
        yield f"data: {json.dumps({'chat_id': str(chat_id)})}\n\n"
        async for event in nova.answer(p, chat_id, payload.page, month):
            yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"

    return _stream(events())


@router.post("/build")
async def build(payload: BuildIn, db: Db, p: Builder) -> StreamingResponse:
    month = await _count(db, p) if gemini.configured() else None
    await db.commit()
    current = payload.current.model_dump() if payload.current else None

    async def events() -> AsyncIterator[str]:
        async for event in nova.build(p, payload.text.strip(), month, current, payload.earlier, payload.ask):
            yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"

    return _stream(events())


# ── plans: the changes Nova prepared, run one step at a time ────────────
async def _planned(db: AsyncSession, p: Principal, message_id: uuid.UUID) -> NovaMessage:
    """One of my answers that has a plan, locked so a step can't run twice."""
    found = await db.execute(
        select(NovaMessage)
        .join(NovaChat, NovaChat.id == NovaMessage.chat_id)
        .where(
            NovaMessage.id == message_id,
            NovaChat.workspace_id == p.workspace_id,
            NovaChat.user_id == p.user_id,
        )
        .with_for_update(of=NovaMessage)
        .execution_options(populate_existing=True)
    )
    m = found.scalar_one_or_none()
    if m is None or not (m.meta or {}).get("plan"):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Plan not found")
    return m


def _keep(m: NovaMessage, plan: dict[str, Any]) -> None:
    # A copy: the plan is changed again later, and an object shared with the saved
    # value would look unchanged, so it would never be written.
    m.meta = {**(m.meta or {}), "plan": copy.deepcopy(plan)}


ENDED = {
    "cancelled": "This plan was cancelled",
    "stopped": "This plan was stopped partway",
    "replaced": "A newer plan in this chat replaced this one",
    "done": "Every step has run",
    "failed": "This plan stopped at a step that couldn't be done",
}


@router.post("/messages/{message_id}/steps/{index}")
async def run_step(message_id: uuid.UUID, index: int, db: Db, p: Me) -> dict[str, Any]:
    """Run one step, as the person pressing Run, through the route its page uses."""
    m = await _planned(db, p, message_id)
    plan = copy.deepcopy(m.meta["plan"])
    steps = plan["steps"]
    if not 0 <= index < len(steps):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "There's no such step")
    if steps[index]["state"] == nova_actions.DONE:  # asked again after a dropped connection
        return {"index": index, "step": steps[index], "state": plan["state"]}
    if plan["state"] in ENDED:
        raise HTTPException(status.HTTP_409_CONFLICT, ENDED[plan["state"]])
    nxt = next((i for i, s in enumerate(steps) if s["state"] == nova_actions.WAITING), None)
    if index != nxt or any(s["state"] == nova_actions.RUNNING for s in steps):
        raise HTTPException(status.HTTP_409_CONFLICT, "The steps run in order, one at a time")
    steps[index]["state"], plan["state"] = nova_actions.RUNNING, "running"
    _keep(m, plan)
    await db.commit()  # claimed: a second press now waits, then sees it running

    step = steps[index]
    try:
        async with get_sessionmaker()() as work:
            out = await nova_actions.run(work, p, step, plan.get("made", {}))
        step.update(state=nova_actions.DONE, href=out.get("href"), ref=out.get("ref"), note=out.get("note"))
        plan["made"] = {**plan.get("made", {}), **out.get("made", {})}
    except nova_actions.StepError as exc:
        step.update(state=nova_actions.FAILED, note=str(exc))
    except Exception:
        log.exception("nova: plan step %s failed", step["action"])
        step.update(state=nova_actions.FAILED, note="That step failed. Nothing more was changed")
    if step["state"] == nova_actions.FAILED:
        for s in steps[index + 1 :]:
            s["state"] = nova_actions.SKIPPED
        plan["state"] = "failed"
    elif all(s["state"] == nova_actions.DONE for s in steps):
        plan["state"] = "done"
    m = await _planned(db, p, message_id)
    _keep(m, plan)
    await db.commit()
    return {"index": index, "step": step, "state": plan["state"]}


@router.post("/messages/{message_id}/cancel")
async def cancel_plan(message_id: uuid.UUID, db: Db, p: Me) -> dict[str, Any]:
    m = await _planned(db, p, message_id)
    plan = copy.deepcopy(m.meta["plan"])
    if plan["state"] in ("proposed", "running"):
        for s in plan["steps"]:
            if s["state"] == nova_actions.WAITING:
                s["state"] = nova_actions.SKIPPED
        plan["state"] = "cancelled" if not any(s["state"] == nova_actions.DONE for s in plan["steps"]) else "stopped"
        _keep(m, plan)
    return plan


__all__ = ["router"]
