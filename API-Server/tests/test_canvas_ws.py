"""Canvas.io collaboration WebSocket (/canvas/ws/{project_id}) — QA phase 3.

A room is opened by its signed-in owner, who gets a random share key; the share
link carries it (security review F9). These check that access rule, and the limits
around a room: malformed ids, oversized or malformed messages, a full room, and
that a saved canvas really is the last valid one."""
from __future__ import annotations

import json
import uuid

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect
from sqlmodel import Session, SQLModel, create_engine

import app.api.canvas_sync as cs
from app.api import canvasAPI
from app.core.jwt_utilities import generate_token
from app.models.canvas_room import CanvasRoom

ORIGIN = {"origin": "http://localhost:8080"}


def auth(uid):
    return {"Authorization": "Bearer " + generate_token({"uid": uid, "email": f"{uid[:6]}@example.com"})}


@pytest.fixture
def client(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'c.db'}", connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine)
    monkeypatch.setattr(cs, "engine", engine)
    monkeypatch.setattr(cs, "_rooms", {})
    app = FastAPI()
    app.include_router(canvasAPI)
    c = TestClient(app)
    c.engine = engine
    c.keys, c.rooms = {}, {}

    def share(pid, uid="owner-1"):
        r = c.post(f"/api/v1/app/canvas/{pid}/share", headers=auth(uid))
        if r.status_code == 200 and uid == "owner-1":
            c.keys[pid], c.rooms[pid] = r.json()["key"], r.json()["roomId"]
        return r

    c.share = share
    yield c
    engine.dispose()


def ws_path(pid, key=None):
    return f"/api/v1/app/canvas/ws/{pid}?name=Ann" + (f"&key={key}" if key else "")


def join(c, pid):
    """Open sharing as the owner, then connect to their room with the key, as the editor does."""
    if pid not in c.keys:
        c.share(pid)
    return c.websocket_connect(ws_path(c.rooms[pid], c.keys[pid]), headers=ORIGIN)


def saved(c, pid):
    with Session(c.engine) as s:
        row = s.get(CanvasRoom, c.rooms.get(pid, pid))
        return row.payload if row else None


def test_saved_canvas_is_readable_by_id(client):
    # (Starlette's TestClient runs each socket on its own event loop, so peer-to-peer
    # broadcast can't be exercised here; it is covered in the browser test.)
    pid = str(uuid.uuid4())
    with join(client, pid) as a:
        init = a.receive_json()
        assert init["type"] == "init" and init["canvas"] is None
        a.send_text(json.dumps({"type": "canvas", "canvas": {"elements": [1, 2]}}))
        a.send_text(json.dumps({"type": "cursor", "x": 1, "y": 1}))
    assert saved(client, pid) == {"elements": [1, 2]}
    assert client.get(f"/api/v1/app/canvas/{client.rooms[pid]}", params={"key": client.keys[pid]}).json()["canvas"] == {"elements": [1, 2]}


@pytest.mark.parametrize("bad", ["x" * 200, "../etc/passwd", "a b", "<script>"])
def test_malformed_project_ids_are_refused(client, bad):
    with pytest.raises(WebSocketDisconnect) as e:
        with client.websocket_connect(ws_path(bad, "k"), headers=ORIGIN) as ws:
            ws.receive_json()
    assert e.value.code in (4400, 1000)  # 1000: an id with slashes never reaches the route at all


def test_oversized_canvas_is_not_saved(client):
    pid = str(uuid.uuid4())
    with join(client, pid) as ws:
        ws.receive_json()
        ws.send_text(json.dumps({"type": "canvas", "canvas": {"ok": True}}))
        ws.send_text(json.dumps({"type": "canvas", "canvas": {"blob": "x" * (cs.MAX_CANVAS_BYTES + 10)}}))
        ws.send_text(json.dumps({"type": "cursor", "x": 1, "y": 2}))  # still connected and usable
    assert saved(client, pid) == {"ok": True}, "an oversized canvas must never overwrite the saved one"


@pytest.mark.parametrize("raw", ["[1, 2, 3]", "42", '"text"', "{not json"])
def test_malformed_messages_dont_drop_the_connection(client, raw):
    pid = str(uuid.uuid4())
    with join(client, pid) as ws:
        ws.receive_json()
        ws.send_text(raw)
        ws.send_text(json.dumps({"type": "canvas", "canvas": {"after": "garbage"}}))
    assert saved(client, pid) == {"after": "garbage"}


def test_a_full_room_turns_newcomers_away(client, monkeypatch):
    monkeypatch.setattr(cs, "MAX_ROOM_CLIENTS", 2)
    pid = str(uuid.uuid4())
    client.share(pid)
    room = cs._room(client.rooms[pid])
    room.clients.update({object(): {"name": "x", "color": "#fff", "selection": []} for _ in range(2)})
    with pytest.raises(WebSocketDisconnect) as e:
        with join(client, pid) as ws:
            ws.receive_json()
    assert e.value.code == 4429


def test_rest_read_refuses_malformed_ids(client):
    assert client.get("/api/v1/app/canvas/..%2F..%2Fsecret").status_code in (400, 404)


# ── F9: who may read or join a room ──────────────────────────────────────
def _refused(client, path, headers=ORIGIN):
    with pytest.raises(WebSocketDisconnect) as e:
        with client.websocket_connect(path, headers=headers) as ws:
            ws.receive_json()
    return e.value.code


def test_a_project_id_alone_does_not_open_a_room(client):
    pid = str(uuid.uuid4())
    client.share(pid)
    room = client.rooms[pid]
    for path in (ws_path(pid, client.keys[pid]), ws_path(room), ws_path(room, "guessed-key")):
        assert _refused(client, path) == 4403                          # project id, no key, wrong key
    assert client.get(f"/api/v1/app/canvas/{room}").status_code == 404
    assert client.get(f"/api/v1/app/canvas/{room}", params={"key": "guessed-key"}).status_code == 404


def test_a_room_that_was_never_shared_cannot_be_joined(client):
    assert _refused(client, ws_path(str(uuid.uuid4()), "anything")) == 4403


@pytest.mark.parametrize("origin", [None, "https://evil.example", "https://x.ngrok-free.app"])
def test_websocket_origin_must_be_allowlisted(client, origin):
    pid = str(uuid.uuid4())
    client.share(pid)
    assert _refused(client, ws_path(client.rooms[pid], client.keys[pid]), headers={"origin": origin} if origin else {}) == 4403


def test_sharing_needs_sign_in_and_is_stable_for_the_owner(client):
    pid = str(uuid.uuid4())
    assert client.post(f"/api/v1/app/canvas/{pid}/share").status_code == 401
    first = client.share(pid).json()
    assert client.share(pid).json() == first


def test_another_user_sharing_the_same_project_id_gets_their_own_room(client):
    """No shared namespace: B can't squat on, take over or read A's room by
    using A's project id (the tenant sweep's finding)."""
    pid = str(uuid.uuid4())
    with join(client, pid) as a:                                       # A's room, with A's canvas
        a.receive_json()
        a.send_text(json.dumps({"type": "canvas", "canvas": {"secret": "A"}}))
    b = client.share(pid, "someone-else").json()
    assert b["roomId"] != client.rooms[pid] and b["key"] != client.keys[pid]
    assert client.get(f"/api/v1/app/canvas/{b['roomId']}", params={"key": b["key"]}).status_code == 404   # B's is empty
    assert _refused(client, ws_path(client.rooms[pid], b["key"])) == 4403                               # B's key doesn't open A's
    assert client.share(pid).json()["roomId"] == client.rooms[pid]                                       # A still has theirs
    assert saved(client, pid) == {"secret": "A"}


def test_rooms_from_before_owners_are_not_handed_to_anyone(client):
    pid = str(uuid.uuid4())
    with Session(client.engine) as s:
        s.add(CanvasRoom(id=pid, payload={"old": True}))               # pre-F9: keyed by project id, no owner or key
        s.commit()
    assert _refused(client, ws_path(pid, "x")) == 4403
    mine = client.share(pid, "owner-2").json()
    assert mine["roomId"] != pid                                       # a new, empty room — not the old one
    assert client.get(f"/api/v1/app/canvas/{pid}", params={"key": mine["key"]}).status_code == 404
    with Session(client.engine) as s:
        assert s.get(CanvasRoom, pid).owner_id is None
