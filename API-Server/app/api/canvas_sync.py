# app/api/canvas_sync.py
#
# Real-time presence + canvas sync for Canvas.io, so two browsers can open
# the same editor project (via its share link) and see each other's cursors,
# selections, and edits. Deliberately simple: last-write-wins on the whole
# canvas payload, no operational transform/CRDT — fine for a few people
# nudging elements around, not a general-purpose concurrent editor.
#
# A "room" is one project id. Rooms live only in memory (connection state
# can't be persisted); the canvas payload itself is persisted to CanvasRoom
# so a room survives everyone disconnecting and a newcomer still sees it.
#
# Access (security review F9): a signed-in owner opens sharing with
# POST /{project_id}/share and gets the room's id and a random key; the share
# link carries both, and reading or joining the room needs the key. The room
# id is derived from (owner, project id), so project ids — client-made and
# partly predictable — are no longer a shared namespace: another user sharing
# the same project id gets a room of their own and can't take over, squat on
# or read this one.

import hashlib
import hmac
import json
import re
import secrets
from datetime import datetime, timezone
from typing import Optional

from fastapi import HTTPException, WebSocket, WebSocketDisconnect
from sqlmodel import Session

from app.core.config import CORS_ORIGINS, SECRET_KEY
from app.core.deps import CurrentUser
from app.models import engine
from app.models.canvas_room import CanvasRoom

from . import canvasAPI

# Limits on the share-link room (QA: an unlimited room let anyone with a link
# store multi-megabyte canvases and pile in unbounded peers).
PROJECT_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,79}\Z")  # UUIDs and p-<time>-<rand> fallbacks
MAX_CANVAS_BYTES = 2_000_000
MAX_MESSAGE_BYTES = MAX_CANVAS_BYTES + 64_000
MAX_ROOM_CLIENTS = 25

PALETTE = ["#F97316", "#22D3EE", "#A78BFA", "#F472B6", "#34D399", "#FBBF24", "#60A5FA", "#FB7185"]

# Starlette's CORSMiddleware doesn't cover WebSocket upgrades; check Origin
# ourselves against the same allowlist (CORS_ORIGINS). Browsers always send
# Origin on a WebSocket, so a missing one is refused too.
ALLOWED_ORIGINS = set(CORS_ORIGINS)


def _origin_allowed(origin: Optional[str]) -> bool:
    return bool(origin) and origin in ALLOWED_ORIGINS


def _room_id(owner_id: str, project_id: str) -> str:
    """This owner's room for this project. Keyed with SECRET_KEY so room ids
    can't be computed from a known user id and project id."""
    digest = hmac.new(SECRET_KEY.encode(), f"canvas-room|{owner_id}|{project_id}".encode(), hashlib.sha256).hexdigest()
    return "r" + digest[:40]


def _key_ok(row: Optional[CanvasRoom], key: Optional[str]) -> bool:
    return bool(row and row.share_key and key) and hmac.compare_digest(row.share_key, key)


class Room:
    def __init__(self):
        self.clients: dict[WebSocket, dict] = {}

    def roster(self):
        return [{"id": id(ws), "name": m["name"], "color": m["color"], "selection": m["selection"]} for ws, m in self.clients.items()]

    async def broadcast(self, sender: WebSocket, message: dict):
        data = json.dumps(message)
        dead = []
        for ws in self.clients:
            if ws is sender:
                continue
            try:
                await ws.send_text(data)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.clients.pop(ws, None)


_rooms: dict[str, Room] = {}


def _room(project_id: str) -> Room:
    if project_id not in _rooms:
        _rooms[project_id] = Room()
    return _rooms[project_id]


def _row(project_id: str) -> Optional[CanvasRoom]:
    with Session(engine) as session:
        return session.get(CanvasRoom, project_id)


def _load(project_id: str) -> Optional[dict]:
    row = _row(project_id)
    return (row.payload or None) if row else None


def _save(project_id: str, payload: dict, name: Optional[str] = None):
    with Session(engine) as session:
        row = session.get(CanvasRoom, project_id)
        if row:
            row.payload = payload
            row.updated_at = datetime.now(timezone.utc)
            if name:
                row.name = name
        else:
            return  # rooms are created by open_sharing, never by a socket
        session.add(row)
        session.commit()


@canvasAPI.post("/{project_id}/share")
def open_sharing(project_id: str, user: CurrentUser):
    """The caller's room for this project and its share key, created on first use.

    Rooms saved before F9 were keyed by the bare project id and have no owner:
    nobody can prove they made one, so none is handed to anyone — they stay
    unreachable rather than going to whoever asks first."""
    if not PROJECT_ID.fullmatch(project_id):
        raise HTTPException(status_code=400, detail="Not a valid project id")
    uid = str(user["uid"])
    room_id = _room_id(uid, project_id)
    with Session(engine) as session:
        row = session.get(CanvasRoom, room_id)
        if row is None:
            row = CanvasRoom(id=room_id, payload={}, owner_id=uid, share_key=secrets.token_urlsafe(24))
            session.add(row)
            session.commit()
        elif row.owner_id != uid:     # only a hash collision could get here
            raise HTTPException(status_code=409, detail="Couldn't open sharing for this project")
        return {"projectId": project_id, "roomId": room_id, "key": row.share_key}


@canvasAPI.get("/{room_id}")
def get_canvas(room_id: str, key: Optional[str] = None):
    if not PROJECT_ID.fullmatch(room_id):
        raise HTTPException(status_code=400, detail="Not a valid room id")
    row = _row(room_id)
    if not _key_ok(row, key) or not row.payload:
        raise HTTPException(status_code=404, detail="No shared canvas here")
    return {"roomId": room_id, "canvas": row.payload}


@canvasAPI.websocket("/ws/{room_id}")
async def canvas_room_ws(websocket: WebSocket, room_id: str):
    if not _origin_allowed(websocket.headers.get("origin")):
        await websocket.close(code=4403)
        return
    if not PROJECT_ID.fullmatch(room_id):
        await websocket.close(code=4400)
        return
    if not _key_ok(_row(room_id), websocket.query_params.get("key")):
        await websocket.close(code=4403)
        return
    if len(_rooms.get(room_id, Room()).clients) >= MAX_ROOM_CLIENTS:
        await websocket.close(code=4429)  # room full
        return

    await websocket.accept()
    room = _room(room_id)
    requested_name = websocket.query_params.get("name")
    cid = id(websocket)
    name = (requested_name or f"Guest {len(room.clients) + 1}")[:40]
    color = PALETTE[len(room.clients) % len(PALETTE)]
    room.clients[websocket] = {"name": name, "color": color, "selection": []}

    await websocket.send_text(json.dumps({
        "type": "init",
        "self": {"id": cid, "name": name, "color": color},
        "roster": room.roster(),
        "canvas": _load(room_id),
    }))
    await room.broadcast(websocket, {"type": "join", "peer": {"id": cid, "name": name, "color": color}})

    try:
        while True:
            raw = await websocket.receive_text()
            if len(raw) > MAX_MESSAGE_BYTES:
                await websocket.send_text(json.dumps({"type": "error", "code": "too_large", "limit": MAX_CANVAS_BYTES}))
                continue
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            if not isinstance(msg, dict):
                continue  # only objects are messages; anything else is ignored, not fatal
            kind = msg.get("type")

            if kind == "cursor":
                x, y = msg.get("x"), msg.get("y")
                if isinstance(x, (int, float)) and isinstance(y, (int, float)):
                    await room.broadcast(websocket, {"type": "cursor", "id": cid, "x": x, "y": y, "name": name, "color": color})

            elif kind == "selection":
                ids = [str(i) for i in (msg.get("ids") or [])][:64]
                room.clients[websocket]["selection"] = ids
                await room.broadcast(websocket, {"type": "selection", "id": cid, "ids": ids, "name": name, "color": color})

            elif kind == "rename":
                new_name = str(msg.get("name", "")).strip()[:40]
                if new_name:
                    name = new_name
                    room.clients[websocket]["name"] = new_name
                    await room.broadcast(websocket, {"type": "peer", "id": cid, "name": new_name, "color": color})

            elif kind == "canvas":
                payload = msg.get("canvas")
                if isinstance(payload, dict) and len(json.dumps(payload)) > MAX_CANVAS_BYTES:
                    await websocket.send_text(json.dumps({"type": "error", "code": "too_large", "limit": MAX_CANVAS_BYTES}))
                elif isinstance(payload, dict):
                    _save(room_id, payload, msg.get("name"))
                    await room.broadcast(websocket, {"type": "canvas", "id": cid, "canvas": payload})
    except WebSocketDisconnect:
        pass
    finally:
        room.clients.pop(websocket, None)
        await room.broadcast(websocket, {"type": "leave", "id": cid})
        if not room.clients:
            _rooms.pop(room_id, None)
