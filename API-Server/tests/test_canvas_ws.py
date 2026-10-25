"""Canvas.io collaboration WebSocket (/canvas/ws/{project_id}) — QA phase 3.

The room is share-link access by design (the project id is a random UUID), so these
check the limits around it: malformed ids, oversized or malformed messages, a full
room, and that a saved canvas really is the last valid one."""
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
from app.models.canvas_room import CanvasRoom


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
    yield c
    engine.dispose()


def ws_path(pid):
    return f"/api/v1/app/canvas/ws/{pid}?name=Ann"


def saved(c, pid):
    with Session(c.engine) as s:
        row = s.get(CanvasRoom, pid)
        return row.payload if row else None


def test_saved_canvas_is_readable_by_id(client):
    # (Starlette's TestClient runs each socket on its own event loop, so peer-to-peer
    # broadcast can't be exercised here; it is covered in the browser test.)
    pid = str(uuid.uuid4())
    with client.websocket_connect(ws_path(pid)) as a:
        init = a.receive_json()
        assert init["type"] == "init" and init["canvas"] is None
        a.send_text(json.dumps({"type": "canvas", "canvas": {"elements": [1, 2]}}))
        a.send_text(json.dumps({"type": "cursor", "x": 1, "y": 1}))
    assert saved(client, pid) == {"elements": [1, 2]}
    assert client.get(f"/api/v1/app/canvas/{pid}").json()["canvas"] == {"elements": [1, 2]}


@pytest.mark.parametrize("bad", ["x" * 200, "../etc/passwd", "a b", "<script>"])
def test_malformed_project_ids_are_refused(client, bad):
    with pytest.raises(WebSocketDisconnect) as e:
        with client.websocket_connect(ws_path(bad)) as ws:
            ws.receive_json()
    assert e.value.code in (4400, 1000)  # 1000: an id with slashes never reaches the route at all


def test_oversized_canvas_is_not_saved(client):
    pid = str(uuid.uuid4())
    with client.websocket_connect(ws_path(pid)) as ws:
        ws.receive_json()
        ws.send_text(json.dumps({"type": "canvas", "canvas": {"ok": True}}))
        ws.send_text(json.dumps({"type": "canvas", "canvas": {"blob": "x" * (cs.MAX_CANVAS_BYTES + 10)}}))
        ws.send_text(json.dumps({"type": "cursor", "x": 1, "y": 2}))  # still connected and usable
    assert saved(client, pid) == {"ok": True}, "an oversized canvas must never overwrite the saved one"


@pytest.mark.parametrize("raw", ["[1, 2, 3]", "42", '"text"', "{not json"])
def test_malformed_messages_dont_drop_the_connection(client, raw):
    pid = str(uuid.uuid4())
    with client.websocket_connect(ws_path(pid)) as ws:
        ws.receive_json()
        ws.send_text(raw)
        ws.send_text(json.dumps({"type": "canvas", "canvas": {"after": "garbage"}}))
    assert saved(client, pid) == {"after": "garbage"}


def test_a_full_room_turns_newcomers_away(client, monkeypatch):
    monkeypatch.setattr(cs, "MAX_ROOM_CLIENTS", 2)
    pid = str(uuid.uuid4())
    room = cs._room(pid)
    room.clients.update({object(): {"name": "x", "color": "#fff", "selection": []} for _ in range(2)})
    with pytest.raises(WebSocketDisconnect) as e:
        with client.websocket_connect(ws_path(pid)) as ws:
            ws.receive_json()
    assert e.value.code == 4429


def test_rest_read_refuses_malformed_ids(client):
    assert client.get("/api/v1/app/canvas/..%2F..%2Fsecret").status_code in (400, 404)
