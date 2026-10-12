# app/api/canvas_sync.py
#
# Real-time presence + canvas sync for Canvas.io, so two browsers can open
# the same editor project (via its share link) and see each other's cursors,
# selections, and edits. Deliberately simple: last-write-wins on the whole
# canvas payload, no operational transform/CRDT — fine for a few people
# nudging elements around, not a general-purpose concurrent editor.
#
# Security (previously: anyone who knew a project id could read and overwrite
# the canvas, with no account):
#   * every connection must carry a valid AakaarIO access token, sent as a
#     WebSocket subprotocol ("bearer.<jwt>") so it never lands in URL logs;
#   * the first account to open a room owns it; everyone else must present the
#     room's share token (from the owner's share link);
#   * message size, room size and save frequency are bounded.
#
# Scale: with REDIS_URL set, broadcasts go through Redis pub/sub, so peers on
# different API replicas still see each other. Canvas writes are debounced
# (one DB write per room per SAVE_INTERVAL) and run off the event loop.

import asyncio
import json
import logging
import os
from datetime import datetime, timezone
from typing import Optional

from fastapi import HTTPException, Query, WebSocket, WebSocketDisconnect
from starlette.concurrency import run_in_threadpool
from sqlmodel import Session

from app.core.config import CORS_ORIGINS, REDIS_URL
from app.core.deps import CurrentUser, resolve_principal
from app.models import engine
from app.models.canvas_room import CanvasRoom, new_share_token

from . import canvasAPI

log = logging.getLogger("aakaario.canvas")

PALETTE = ["#F97316", "#22D3EE", "#A78BFA", "#F472B6", "#34D399", "#FBBF24", "#60A5FA", "#FB7185"]
SUBPROTOCOL = "aakaario.v1"
MAX_MESSAGE_BYTES = 1_000_000      # a whole canvas; cursors are tiny
MAX_CLIENTS_PER_ROOM = 25
SAVE_INTERVAL_SECONDS = 2.0
INSTANCE_ID = os.urandom(8).hex()  # tags our own Redis publishes


def _origin_allowed(origin: Optional[str]) -> bool:
    # Starlette's CORSMiddleware doesn't cover WebSocket upgrades; check Origin
    # ourselves against the same allowlist. Non-browser clients send none and
    # still have to authenticate.
    return not origin or origin in CORS_ORIGINS


# ── persistence (sync; always called through the threadpool) ───────────────
def _get_room(project_id: str) -> Optional[CanvasRoom]:
    with Session(engine) as session:
        return session.get(CanvasRoom, project_id)


def _claim_or_get(project_id: str, uid: str) -> CanvasRoom:
    with Session(engine) as session:
        row = session.get(CanvasRoom, project_id)
        if row is None:
            row = CanvasRoom(id=project_id, owner_uid=uid)
            session.add(row)
            session.commit()
            session.refresh(row)
        elif row.owner_uid is None:
            # Rooms created before ownership existed: first authenticated opener claims it.
            row.owner_uid = uid
            session.add(row)
            session.commit()
            session.refresh(row)
        return row


def _save(project_id: str, payload: dict, name: Optional[str] = None) -> None:
    with Session(engine) as session:
        row = session.get(CanvasRoom, project_id)
        if row is None:
            return
        row.payload = payload
        row.updated_at = datetime.now(timezone.utc)
        if name:
            row.name = str(name)[:120]
        session.add(row)
        session.commit()


def _can_access(room: CanvasRoom, uid: str, share: Optional[str]) -> bool:
    import hmac

    if room.owner_uid == uid:
        return True
    return bool(share) and hmac.compare_digest(str(share), room.share_token)


_ID_OK = set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_")


def _check_project_id(project_id: str) -> None:
    if not (1 <= len(project_id) <= 64) or not set(project_id) <= _ID_OK:
        raise HTTPException(status_code=400, detail="Invalid project id")


# ── HTTP ────────────────────────────────────────────────────────────────────
@canvasAPI.get("/{project_id}")
async def get_canvas(project_id: str, current: CurrentUser, share: Optional[str] = Query(default=None)):
    _check_project_id(project_id)
    room = await run_in_threadpool(_get_room, project_id)
    if room is None or not _can_access(room, current["uid"], share):
        raise HTTPException(status_code=404, detail="No shared canvas for this project id yet")
    return {"projectId": project_id, "canvas": room.payload}


@canvasAPI.post("/{project_id}/share")
async def share_canvas(project_id: str, current: CurrentUser, rotate: bool = False):
    """Owner only: the share token for links. rotate=true revokes old links."""
    _check_project_id(project_id)
    room = await run_in_threadpool(_claim_or_get, project_id, current["uid"])
    if room.owner_uid != current["uid"]:
        raise HTTPException(status_code=404, detail="Not found")
    if rotate:
        def _rotate() -> str:
            with Session(engine) as session:
                row = session.get(CanvasRoom, project_id)
                assert row is not None
                row.share_token = new_share_token()
                session.add(row)
                session.commit()
                return row.share_token
        token = await run_in_threadpool(_rotate)
    else:
        token = room.share_token
    return {"projectId": project_id, "shareToken": token}


# ── rooms + cross-replica fan-out ───────────────────────────────────────────
class Room:
    def __init__(self, project_id: str):
        self.project_id = project_id
        self.clients: dict[WebSocket, dict] = {}
        self.pending: Optional[tuple[dict, Optional[str]]] = None
        self.flusher: Optional[asyncio.Task] = None

    def roster(self):
        return [{"id": m["id"], "name": m["name"], "color": m["color"], "selection": m["selection"]}
                for m in self.clients.values()]

    async def deliver(self, message: dict, *, exclude: Optional[WebSocket] = None) -> None:
        data = json.dumps(message)
        dead = []
        for ws in list(self.clients):
            if ws is exclude:
                continue
            try:
                await ws.send_text(data)
            except Exception:  # noqa: BLE001
                dead.append(ws)
        for ws in dead:
            self.clients.pop(ws, None)

    def schedule_save(self, payload: dict, name: Optional[str]) -> None:
        self.pending = (payload, name)
        if self.flusher is None or self.flusher.done():
            self.flusher = asyncio.create_task(self._flush_later())

    async def _flush_later(self) -> None:
        await asyncio.sleep(SAVE_INTERVAL_SECONDS)
        await self.flush()

    async def flush(self) -> None:
        if self.pending is None:
            return
        payload, name = self.pending
        self.pending = None
        try:
            await run_in_threadpool(_save, self.project_id, payload, name)
        except Exception as e:  # noqa: BLE001
            log.error("canvas save failed for %s: %s", self.project_id, e)


class Hub:
    """Local rooms, plus Redis pub/sub so rooms span API replicas."""

    def __init__(self):
        self.rooms: dict[str, Room] = {}
        self._redis = None
        self._pubsub = None
        self._listener: Optional[asyncio.Task] = None

    async def _ensure_redis(self):
        if not REDIS_URL or self._redis is not None:
            return
        import redis.asyncio as aioredis

        self._redis = aioredis.from_url(REDIS_URL, decode_responses=True)
        self._pubsub = self._redis.pubsub()
        await self._pubsub.subscribe("canvas:__control__")
        self._listener = asyncio.create_task(self._listen())

    async def _listen(self):
        assert self._pubsub is not None
        try:
            async for item in self._pubsub.listen():
                if item.get("type") != "message":
                    continue
                try:
                    envelope = json.loads(item["data"])
                except ValueError:
                    continue
                if envelope.get("origin") == INSTANCE_ID:
                    continue
                room = self.rooms.get(envelope.get("room", ""))
                if room is not None:
                    await room.deliver(envelope["message"])
        except asyncio.CancelledError:  # pragma: no cover - shutdown
            pass
        except Exception as e:  # noqa: BLE001
            log.error("canvas pub/sub listener stopped: %s", e)
            self._redis = None

    async def join(self, project_id: str) -> Room:
        await self._ensure_redis()
        room = self.rooms.get(project_id)
        if room is None:
            room = self.rooms[project_id] = Room(project_id)
            if self._pubsub is not None:
                await self._pubsub.subscribe(f"canvas:{project_id}")
        return room

    async def leave(self, room: Room) -> None:
        if room.clients:
            return
        await room.flush()
        self.rooms.pop(room.project_id, None)
        if self._pubsub is not None:
            try:
                await self._pubsub.unsubscribe(f"canvas:{room.project_id}")
            except Exception:  # noqa: BLE001
                pass

    async def broadcast(self, room: Room, sender: WebSocket, message: dict) -> None:
        await room.deliver(message, exclude=sender)
        if self._redis is not None:
            try:
                await self._redis.publish(f"canvas:{room.project_id}", json.dumps(
                    {"origin": INSTANCE_ID, "room": room.project_id, "message": message}))
            except Exception as e:  # noqa: BLE001
                log.warning("canvas publish failed: %s", e)


hub = Hub()


def _token_from_subprotocols(websocket: WebSocket) -> Optional[str]:
    raw = websocket.headers.get("sec-websocket-protocol", "")
    for proto in (p.strip() for p in raw.split(",")):
        if proto.startswith("bearer."):
            return proto[len("bearer."):]
    return None


@canvasAPI.websocket("/ws/{project_id}")
async def canvas_room_ws(websocket: WebSocket, project_id: str):
    if not _origin_allowed(websocket.headers.get("origin")):
        await websocket.close(code=4403)
        return
    try:
        _check_project_id(project_id)
    except HTTPException:
        await websocket.close(code=4400)
        return

    token = _token_from_subprotocols(websocket)
    principal = await run_in_threadpool(resolve_principal, token) if token else None
    if principal is None:
        await websocket.close(code=4401)
        return
    uid = principal["uid"]

    room_row = await run_in_threadpool(_claim_or_get, project_id, uid)
    if not _can_access(room_row, uid, websocket.query_params.get("share")):
        await websocket.close(code=4404)
        return

    room = await hub.join(project_id)
    if len(room.clients) >= MAX_CLIENTS_PER_ROOM:
        await websocket.close(code=4429)
        await hub.leave(room)
        return

    await websocket.accept(subprotocol=SUBPROTOCOL)
    cid = f"{INSTANCE_ID}-{id(websocket):x}"
    requested_name = websocket.query_params.get("name") or principal.get("fullname") or "Guest"
    name = str(requested_name)[:40]
    color = PALETTE[len(room.clients) % len(PALETTE)]
    room.clients[websocket] = {"id": cid, "name": name, "color": color, "selection": []}
    is_owner = room_row.owner_uid == uid

    await websocket.send_text(json.dumps({
        "type": "init",
        "self": {"id": cid, "name": name, "color": color},
        "roster": room.roster(),
        "canvas": room.pending[0] if room.pending else room_row.payload or None,
        # Only the owner learns the share token, to build share links.
        **({"shareToken": room_row.share_token} if is_owner else {}),
    }))
    await hub.broadcast(room, websocket, {"type": "join", "peer": {"id": cid, "name": name, "color": color}})

    try:
        while True:
            raw = await websocket.receive_text()
            if len(raw) > MAX_MESSAGE_BYTES:
                continue
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            if not isinstance(msg, dict):
                continue
            kind = msg.get("type")

            if kind == "cursor":
                x, y = msg.get("x"), msg.get("y")
                if isinstance(x, (int, float)) and isinstance(y, (int, float)):
                    await hub.broadcast(room, websocket, {"type": "cursor", "id": cid, "x": x, "y": y,
                                                          "name": name, "color": color})

            elif kind == "selection":
                ids = [str(i)[:64] for i in (msg.get("ids") or [])][:64]
                room.clients[websocket]["selection"] = ids
                await hub.broadcast(room, websocket, {"type": "selection", "id": cid, "ids": ids,
                                                      "name": name, "color": color})

            elif kind == "rename":
                new_name = str(msg.get("name", "")).strip()[:40]
                if new_name:
                    name = new_name
                    room.clients[websocket]["name"] = new_name
                    await hub.broadcast(room, websocket, {"type": "peer", "id": cid, "name": new_name,
                                                          "color": color})

            elif kind == "canvas":
                payload = msg.get("canvas")
                if isinstance(payload, dict):
                    room.schedule_save(payload, msg.get("name"))
                    await hub.broadcast(room, websocket, {"type": "canvas", "id": cid, "canvas": payload})
    except WebSocketDisconnect:
        pass
    finally:
        room.clients.pop(websocket, None)
        await hub.broadcast(room, websocket, {"type": "leave", "id": cid})
        await hub.leave(room)
