"""Session resources: documents, links and queries kept with a work session."""

from __future__ import annotations

import uuid
from datetime import date, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.people_ops import Notification
from apps.crm_api.models.session_resource import SessionFileBlob
from apps.crm_api.services import notify as nt
from tests.integration.test_access_levels import Company, co  # noqa: F401

pytestmark = pytest.mark.integration

S = "/api/v1/sessions"


@pytest.fixture(autouse=True)
def _no_background_send(monkeypatch: pytest.MonkeyPatch) -> None:
    async def later() -> None:
        return None

    monkeypatch.setattr(nt, "deliver_soon", later)


async def _session(crm: AsyncClient, c: Company, *, starts: date | None = None) -> str:
    """A company-wide session the Admin runs: everyone in the company sees it."""
    start = starts or date.today()
    r = await crm.post(
        S,
        headers=c.h("admin"),
        json={
            "name": "Desktop app",
            "goal": "Ship the desktop build",
            "team_id": None,
            "starts_on": start.isoformat(),
            "ends_on": (start + timedelta(days=13)).isoformat(),
        },
    )
    assert r.status_code == 201, r.text
    return str(r.json()["id"])


async def _resources(crm: AsyncClient, c: Company, sid: str, who: str = "emp") -> dict:
    r = await crm.get(f"{S}/{sid}/resources", headers=c.h(who))
    assert r.status_code == 200, r.text
    return r.json()


async def _upload(crm: AsyncClient, c: Company, sid: str, who: str, name: str, data: bytes) -> dict:
    r = await crm.post(
        f"{S}/{sid}/files",
        params={"name": name, "note": "Read before Monday"},
        headers={**c.h(who), "Content-Type": "application/octet-stream"},
        content=data,
    )
    assert r.status_code == 201, r.text
    return r.json()


async def _inbox(session: AsyncSession, c: Company, who: str) -> list[str]:
    rows = await session.execute(
        select(Notification.event).where(Notification.user_id == uuid.UUID(c.ids[who]))
    )
    return list(rows.scalars())


async def test_documents_and_links(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    sid = await _session(crm_client, co)
    data = b"%PDF-1.7 the build plan" * 100
    doc = await _upload(crm_client, co, sid, "emp", "build-plan.pdf", data)
    assert (doc["kind"], doc["size"], doc["by"], doc["can_delete"]) == (
        "file",
        len(data),
        "Emp",
        True,
    )

    # stored encrypted, handed back as it went in
    blob = await session.get(SessionFileBlob, uuid.UUID(doc["id"]))
    assert blob is not None and data not in blob.ciphertext
    r = await crm_client.get(f"{S}/{sid}/files/{doc['id']}/content", headers=co.h("emp2"))
    assert r.status_code == 200 and r.content == data
    assert "build-plan.pdf" in r.headers["content-disposition"]

    link = await crm_client.post(
        f"{S}/{sid}/links",
        headers=co.h("emp2"),
        json={"name": "Design board", "url": "https://figma.com/file/abc"},
    )
    assert link.status_code == 201, link.text
    bad = await crm_client.post(
        f"{S}/{sid}/links", headers=co.h("emp2"), json={"name": "x", "url": "javascript:alert(1)"}
    )
    assert bad.status_code == 422

    seen = await _resources(crm_client, co, sid, "emp2")
    assert {f["name"] for f in seen["files"]} == {"Design board", "build-plan.pdf"}
    assert seen["used"] == len(data) and seen["can_add"] is True
    # Emp2 may not remove Emp's document; whoever runs the session may
    assert {f["name"]: f["can_delete"] for f in seen["files"]} == {
        "Design board": True,
        "build-plan.pdf": False,
    }
    no = await crm_client.delete(f"{S}/{sid}/files/{doc['id']}", headers=co.h("emp2"))
    assert no.status_code == 403
    ok = await crm_client.delete(f"{S}/{sid}/files/{doc['id']}", headers=co.h("admin"))
    assert ok.status_code == 204
    assert [f["name"] for f in (await _resources(crm_client, co, sid))["files"]] == ["Design board"]


async def test_empty_and_oversized_files_are_refused(
    crm_client: AsyncClient,
    co: Company,  # noqa: F811
) -> None:
    sid = await _session(crm_client, co)
    headers = {**co.h("emp"), "Content-Type": "application/octet-stream"}
    empty = await crm_client.post(
        f"{S}/{sid}/files", params={"name": "a.txt"}, headers=headers, content=b""
    )
    assert empty.status_code == 422
    big = await crm_client.post(
        f"{S}/{sid}/files",
        params={"name": "big.bin"},
        headers=headers,
        content=b"0" * (20 * 1024 * 1024 + 1),
    )
    assert big.status_code == 413


async def test_queries_replies_and_resolving(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    sid = await _session(crm_client, co)
    r = await crm_client.post(
        f"{S}/{sid}/queries",
        headers=co.h("emp"),
        json={"title": "Which installer for macOS?", "body": "DMG or PKG?"},
    )
    assert r.status_code == 201, r.text
    qid = r.json()["id"]
    # whoever runs the session hears about it
    assert "session.query_raised" in await _inbox(session, co, "admin")

    r = await crm_client.post(
        f"{S}/{sid}/queries/{qid}/replies", headers=co.h("owner"), json={"body": "DMG, signed."}
    )
    assert r.status_code == 201, r.text
    assert "session.query_replied" in await _inbox(session, co, "emp")
    await crm_client.post(
        f"{S}/{sid}/queries/{qid}/replies", headers=co.h("emp2"), json={"body": "Agreed"}
    )
    # the asker and everyone who replied before hear about a new reply
    assert (await _inbox(session, co, "owner")).count("session.query_replied") == 1

    q = (await _resources(crm_client, co, sid))["queries"][0]
    assert (q["title"], q["status"], q["by"], q["mine"]) == (
        "Which installer for macOS?",
        "open",
        "Emp",
        True,
    )
    assert [(x["by"], x["body"]) for x in q["replies"]] == [
        ("Owner", "DMG, signed."),
        ("Emp2", "Agreed"),
    ]

    # only the asker or whoever runs the session settles it
    no = await crm_client.patch(
        f"{S}/{sid}/queries/{qid}", headers=co.h("emp2"), json={"status": "resolved"}
    )
    assert no.status_code == 403
    ok = await crm_client.patch(
        f"{S}/{sid}/queries/{qid}", headers=co.h("admin"), json={"status": "resolved"}
    )
    assert ok.status_code == 200 and ok.json()["status"] == "resolved"
    assert "session.query_resolved" in await _inbox(session, co, "emp")
    q = (await _resources(crm_client, co, sid))["queries"][0]
    assert (q["status"], q["resolved_by"]) == ("resolved", "Admin")

    # a newer open query is listed before the resolved one
    await crm_client.post(f"{S}/{sid}/queries", headers=co.h("emp2"), json={"title": "Linux?"})
    titles = [x["title"] for x in (await _resources(crm_client, co, sid))["queries"]]
    assert titles == ["Linux?", "Which installer for macOS?"]

    reply_id = q["replies"][1]["id"]  # Emp2's
    no = await crm_client.delete(f"{S}/{sid}/queries/{qid}/replies/{reply_id}", headers=co.h("emp"))
    assert no.status_code == 403
    ok = await crm_client.delete(
        f"{S}/{sid}/queries/{qid}/replies/{reply_id}", headers=co.h("emp2")
    )
    assert ok.status_code == 204
    assert (
        await crm_client.delete(f"{S}/{sid}/queries/{qid}", headers=co.h("emp"))
    ).status_code == 204


async def test_a_closed_session_keeps_its_resources_read_only(
    crm_client: AsyncClient,
    co: Company,  # noqa: F811
) -> None:
    sid = await _session(crm_client, co, starts=date.today() - timedelta(days=2))
    doc = await _upload(crm_client, co, sid, "emp", "notes.txt", b"kept")
    r = await crm_client.post(f"{S}/{sid}/close", headers=co.h("admin"), json={"carry_to": None})
    assert r.status_code == 200, r.text

    seen = await _resources(crm_client, co, sid)
    assert seen["can_add"] is False and seen["files"][0]["can_delete"] is False
    assert (
        await crm_client.get(f"{S}/{sid}/files/{doc['id']}/content", headers=co.h("emp"))
    ).content == b"kept"
    for call in (
        crm_client.post(f"{S}/{sid}/queries", headers=co.h("emp"), json={"title": "Late?"}),
        crm_client.delete(f"{S}/{sid}/files/{doc['id']}", headers=co.h("admin")),
    ):
        assert (await call).status_code == 409


async def test_resources_of_an_unknown_session_are_not_found(
    crm_client: AsyncClient,
    co: Company,  # noqa: F811
) -> None:
    r = await crm_client.get(f"{S}/{uuid.uuid4()}/resources", headers=co.h("emp"))
    assert r.status_code == 404


async def test_only_the_team_owners_and_admins_see_a_team_sessions_resources(
    crm_client: AsyncClient,
    co: Company,  # noqa: F811
) -> None:
    r = await crm_client.post(
        "/api/v1/teams",
        headers=co.h("admin"),
        json={
            "name": "Desktop",
            "members": [{"user_id": co.ids["lead"], "role": "lead"}, {"user_id": co.ids["emp"]}],
        },
    )
    assert r.status_code == 201, r.text
    r = await crm_client.post(
        S,
        headers=co.h("admin"),
        json={
            "name": "Desktop sprint",
            "goal": "Installer",
            "team_id": r.json()["id"],
            "starts_on": date.today().isoformat(),
            "ends_on": (date.today() + timedelta(days=6)).isoformat(),
        },
    )
    assert r.status_code == 201, r.text
    sid = str(r.json()["id"])
    await _upload(crm_client, co, sid, "emp", "spec.pdf", b"%PDF team only")

    # the team, whoever made it (an Admin here), and every Owner and Admin
    for who in ("emp", "lead", "admin", "admin2", "owner"):
        files = (await _resources(crm_client, co, sid, who))["files"]
        assert [f["name"] for f in files] == ["spec.pdf"], who

    # `manager` sees the session (their reports are on the team) but not its documents
    assert (await crm_client.get(f"{S}/{sid}", headers=co.h("manager"))).status_code == 200
    for path in ("resources", f"files/{files[0]['id']}/content"):
        r = await crm_client.get(f"{S}/{sid}/{path}", headers=co.h("manager"))
        assert r.status_code == 403, (path, r.text)
    r = await crm_client.post(
        f"{S}/{sid}/queries", headers=co.h("manager"), json={"title": "Status?"}
    )
    assert r.status_code == 403

    # people from other teams can't reach it at all
    for who in ("emp2", "manager2"):
        r = await crm_client.get(f"{S}/{sid}/resources", headers=co.h(who))
        assert r.status_code in (403, 404), who
