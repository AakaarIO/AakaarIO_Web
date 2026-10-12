"""Canvas.io rooms: authentication, ownership, share tokens."""
import uuid

import pytest
from starlette.websockets import WebSocketDisconnect


def _ws(client, pid, user=None, share=None):
    url = f"/api/v1/app/canvas/ws/{pid}?name=T" + (f"&share={share}" if share else "")
    protos = ["aakaario.v1"] + ([f"bearer.{user['token']}"] if user else [])
    return client.websocket_connect(url, subprotocols=protos)


def test_ws_requires_login(client):
    with pytest.raises(WebSocketDisconnect) as e:
        with _ws(client, uuid.uuid4().hex) as ws:
            ws.receive_text()
    assert e.value.code == 4401


def test_owner_gets_share_token_and_others_need_it(client, make_user):
    owner, guest = make_user(), make_user()
    pid = uuid.uuid4().hex
    with _ws(client, pid, owner) as ws:
        init = ws.receive_json()
        assert init["type"] == "init"
        token = init["shareToken"]
        ws.send_json({"type": "canvas", "canvas": {"elements": [1, 2]}})

    with pytest.raises(WebSocketDisconnect) as e:
        with _ws(client, pid, guest) as ws:
            ws.receive_text()
    assert e.value.code == 4404

    with _ws(client, pid, guest, share=token) as ws:
        init = ws.receive_json()
        assert "shareToken" not in init  # only the owner sees it

    # HTTP read follows the same rule.
    assert client.get(f"/api/v1/app/canvas/{pid}", headers=guest["headers"]).status_code == 404
    r = client.get(f"/api/v1/app/canvas/{pid}?share={token}", headers=guest["headers"])
    assert r.status_code == 200 and r.json()["canvas"]["elements"] == [1, 2]


def test_rotating_share_token_revokes_old_links(client, make_user):
    owner, guest = make_user(), make_user()
    pid = uuid.uuid4().hex
    old = client.post(f"/api/v1/app/canvas/{pid}/share", headers=owner["headers"]).json()["shareToken"]
    new = client.post(f"/api/v1/app/canvas/{pid}/share?rotate=true", headers=owner["headers"]).json()["shareToken"]
    assert old != new
    assert client.post(f"/api/v1/app/canvas/{pid}/share", headers=guest["headers"]).status_code == 404
    assert client.get(f"/api/v1/app/canvas/{pid}?share={old}", headers=guest["headers"]).status_code == 404


def test_bad_project_ids_rejected(client, user):
    assert client.get("/api/v1/app/canvas/..%2Fetc", headers=user["headers"]).status_code in (400, 404)
