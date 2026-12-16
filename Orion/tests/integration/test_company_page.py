"""The Company page: live numbers for Owners and Admins, nobody else."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.nova import NovaModelUsage, NovaUsage
from apps.crm_api.models.task import Task, TaskStatus
from apps.crm_api.models.vault import VaultFile, VaultFolder
from apps.crm_api.services.work import today
from shared.config.settings import get_settings
from shared.db.models.workspace import Workspace
from tests.integration.test_access_levels import Company, co  # noqa: F401

pytestmark = pytest.mark.integration

API = "/api/v1/company"
SECTIONS = ("overview", "people", "work", "connectors", "documents", "ai", "spend")


@pytest.mark.parametrize(
    ("who", "allowed"), [("owner", True), ("admin", True), ("manager", False), ("emp", False)]
)
async def test_only_owners_and_admins_see_it(
    crm_client: AsyncClient,
    co: Company,  # noqa: F811
    who: str,
    allowed: bool,
) -> None:
    for section in SECTIONS:
        r = await crm_client.get(f"{API}/{section}", headers=co.h(who))
        assert r.status_code == (200 if allowed else 403), (who, section, r.text)


async def test_overview_numbers_come_from_live_data(
    crm_client: AsyncClient,
    session: AsyncSession,
    workspace: Workspace,
    co: Company,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace.plan = "orion_pro"
    workspace.entitlements = {"max_users": 60, "nova_queries": 2000, "automation_runs": 10000}
    day = today()
    emp = uuid.UUID(co.ids["emp"])
    session.add_all(
        [
            Task(
                workspace_id=co.workspace_id,
                title="Due later",
                assigned_to=emp,
                due_date=day + timedelta(days=3),
            ),
            Task(
                workspace_id=co.workspace_id,
                title="Late",
                assigned_to=emp,
                due_date=day - timedelta(days=2),
            ),
            Task(
                workspace_id=co.workspace_id,
                title="Done",
                assigned_to=emp,
                status=TaskStatus.COMPLETED,
                completed_at=datetime.now(UTC),
            ),
            NovaUsage(workspace_id=co.workspace_id, month=day.replace(day=1), questions=40),
            NovaModelUsage(
                workspace_id=co.workspace_id,
                month=day.replace(day=1),
                job="answer",
                model="gemini-3.6-flash",
                calls=40,
                tokens_in=1_000_000,
                tokens_out=100_000,
            ),
        ]
    )
    await session.flush()
    monkeypatch.setattr(get_settings(), "usd_to_inr", 100.0)

    r = await crm_client.post(
        f"{API}/expenses",
        headers=co.h("admin"),
        json={
            "spent_on": day.isoformat(),
            "category": "Software",
            "vendor": "Figma",
            "amount": 1000,
        },
    )
    assert r.status_code == 201, r.text

    o = (await crm_client.get(f"{API}/overview", headers=co.h("owner"))).json()
    assert o["workspace"]["plan_label"] == "ORION Pro"
    assert o["seats"] == {"used": 8, "limit": 60}
    assert o["usage"]["nova_questions"] == {"used": 40, "limit": 2000}
    k = o["kpis"]
    assert (k["open_tasks"], k["overdue_tasks"], k["done_this_month"]) == (2, 1, 1)
    # AI: 1M in x $0.30 + 0.1M out x $2.50 = $0.55 -> ₹55 at 100
    assert k["ai_cost_month_inr"] == 55.0
    # expense ₹1000 + Pro plan ₹1800 + AI ₹55
    assert k["spend_month_inr"] == 2855.0
    assert any(e["what"] == "added an expense" for e in o["recent"])

    ai = (await crm_client.get(f"{API}/ai", headers=co.h("admin"))).json()
    assert (
        ai["by_model"][0]["model"] == "gemini-3.6-flash" and ai["by_model"][0]["cost_inr"] == 55.0
    )
    assert ai["cost_per_question_inr"] == round(55 / 40, 2)

    people = (await crm_client.get(f"{API}/people", headers=co.h("admin"))).json()
    emp_row = next(x for x in people["people"] if x["id"] == co.ids["emp"])
    assert (emp_row["open_tasks"], emp_row["overdue_tasks"], emp_row["done_this_month"]) == (
        2,
        1,
        1,
    )

    work = (await crm_client.get(f"{API}/work", headers=co.h("admin"))).json()
    assert [t["title"] for t in work["overdue"]] == ["Late"]


async def test_expenses_add_change_remove_and_validate(
    crm_client: AsyncClient,
    co: Company,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(get_settings(), "usd_to_inr", 85.0)
    h = co.h("admin")
    day = today().isoformat()
    base = {
        "spent_on": day,
        "category": "Infrastructure",
        "vendor": "  AWS  ",
        "amount": 20,
        "currency": "USD",
    }
    made = await crm_client.post(f"{API}/expenses", headers=h, json=base)
    assert made.status_code == 201
    e = made.json()
    assert e["vendor"] == "AWS" and e["amount_inr"] == 1700.0

    changed = await crm_client.patch(
        f"{API}/expenses/{e['id']}", headers=h, json={**base, "amount": 30}
    )
    assert changed.json()["amount_inr"] == 2550.0
    spend = (await crm_client.get(f"{API}/spend", headers=h)).json()
    assert spend["months"][-1]["expenses_inr"] == 2550.0
    assert any(c["category"] == "Infrastructure" for c in spend["by_category"])

    for bad in (
        {**base, "category": "Snacks"},
        {**base, "amount": 0},
        {**base, "currency": "EUR"},
        {**base, "spent_on": (today() + timedelta(days=10)).isoformat()},
        {**base, "vendor": "   "},
    ):
        assert (await crm_client.post(f"{API}/expenses", headers=h, json=bad)).status_code == 422

    assert (await crm_client.delete(f"{API}/expenses/{e['id']}", headers=h)).status_code == 204
    assert (await crm_client.delete(f"{API}/expenses/{e['id']}", headers=h)).status_code == 404
    assert (
        await crm_client.post(f"{API}/expenses", headers=co.h("manager"), json=base)
    ).status_code == 403


async def test_owner_only_folders_stay_private_from_admins(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    open_f = VaultFolder(workspace_id=co.workspace_id, name="Contracts", owner_only=False)
    secret = VaultFolder(workspace_id=co.workspace_id, name="Board pack", owner_only=True)
    session.add_all([open_f, secret])
    await session.flush()
    for folder, name in ((open_f, "msa.pdf"), (secret, "salaries.xlsx")):
        session.add(
            VaultFile(
                workspace_id=co.workspace_id,
                folder_id=folder.id,
                name=name,
                size=1000,
                sha256="0" * 64,
                wrapped_key=b"k",
            )
        )
    await session.flush()

    admin = (await crm_client.get(f"{API}/documents", headers=co.h("admin"))).json()
    assert admin["total_files"] == 2
    assert {f["name"] for f in admin["folders"]} == {"Contracts", "Owner-only folder"}
    assert [f["name"] for f in admin["recent"]] == ["msa.pdf"]

    owner = (await crm_client.get(f"{API}/documents", headers=co.h("owner"))).json()
    assert {f["name"] for f in owner["folders"]} == {"Contracts", "Board pack"}
    assert {f["name"] for f in owner["recent"]} == {"msa.pdf", "salaries.xlsx"}


PNG_1PX = (
    "data:image/png;base64,"
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
)


async def test_company_logo_is_shared_and_checked(
    crm_client: AsyncClient,
    co: Company,  # noqa: F811
) -> None:
    import base64

    h = co.h("admin")
    assert (await crm_client.get(f"{API}/overview", headers=h)).json()["workspace"]["logo"] is None

    r = await crm_client.put(f"{API}/logo", headers=h, json={"data_url": PNG_1PX})
    assert r.status_code == 200, r.text
    # everyone who opens the page sees the same logo
    seen = (await crm_client.get(f"{API}/overview", headers=co.h("owner"))).json()
    assert seen["workspace"]["logo"] == PNG_1PX

    fake_png = "data:image/png;base64," + base64.b64encode(b"<svg onload=alert(1)>").decode()
    svg = "data:image/svg+xml;base64," + base64.b64encode(b"<svg></svg>").decode()
    huge = (
        "data:image/png;base64," + base64.b64encode(b"\x89PNG\r\n\x1a\n" + b"0" * 310_000).decode()
    )
    for bad in (fake_png, svg, huge, "not a data url at all, nope"):
        assert (
            await crm_client.put(f"{API}/logo", headers=h, json={"data_url": bad})
        ).status_code == 422
    assert (
        await crm_client.put(f"{API}/logo", headers=co.h("manager"), json={"data_url": PNG_1PX})
    ).status_code == 403

    assert (await crm_client.delete(f"{API}/logo", headers=h)).status_code == 204
    assert (await crm_client.get(f"{API}/overview", headers=h)).json()["workspace"]["logo"] is None


DOCS = f"{API}/documents/files"


async def _upload(c: AsyncClient, h: dict, name: str, body: bytes, **params: str):  # type: ignore[no-untyped-def]
    return await c.post(
        DOCS,
        params={"name": name, **params},
        content=body,
        headers={**h, "Content-Type": "application/octet-stream"},
    )


async def test_documents_follow_their_access(
    crm_client: AsyncClient,
    session: AsyncSession,
    co: Company,  # noqa: F811
) -> None:
    from sqlalchemy import select

    from shared.db.models.company_document import CompanyDocumentBlob

    body = b"%PDF-1.7 quarterly numbers"
    shared = await _upload(crm_client, co.h("admin"), "q4.pdf", body)
    assert shared.status_code == 201, shared.text
    private = await _upload(
        crm_client, co.h("admin"), "salaries.xlsx", b"secret sheet", visibility="people"
    )
    assert private.status_code == 201

    def names(r):  # type: ignore[no-untyped-def]
        return {d["name"] for d in r.json()["documents"]}

    assert names(await crm_client.get(DOCS, headers=co.h("owner"))) == {"q4.pdf", "salaries.xlsx"}
    assert names(await crm_client.get(DOCS, headers=co.h("admin2"))) == {"q4.pdf"}
    assert (await crm_client.get(DOCS, headers=co.h("manager"))).status_code == 403

    # the hidden one can't be opened by guessing its id
    pid = private.json()["id"]
    assert (
        await crm_client.get(f"{DOCS}/{pid}/content", headers=co.h("admin2"))
    ).status_code == 404
    got = await crm_client.get(f"{DOCS}/{shared.json()['id']}/content", headers=co.h("admin2"))
    assert got.status_code == 200 and got.content == body
    stored = (
        await session.execute(
            select(CompanyDocumentBlob.ciphertext).where(
                CompanyDocumentBlob.document_id == uuid.UUID(shared.json()["id"])
            )
        )
    ).scalar_one()
    assert body not in stored  # encrypted at rest

    # share it with Admin 2; only Admins can be chosen
    change = {"visibility": "people", "allowed": [co.ids["admin2"]]}
    r = await crm_client.patch(f"{DOCS}/{pid}", headers=co.h("admin"), json=change)
    assert r.status_code == 200 and r.json()["allowed_names"] == ["Admin2"]
    assert "salaries.xlsx" in names(await crm_client.get(DOCS, headers=co.h("admin2")))
    bad = {"visibility": "people", "allowed": [co.ids["manager"]]}
    assert (
        await crm_client.patch(f"{DOCS}/{pid}", headers=co.h("admin"), json=bad)
    ).status_code == 422
    # Admin 2 can see it but not change it or delete it
    assert (
        await crm_client.patch(f"{DOCS}/{pid}", headers=co.h("admin2"), json=change)
    ).status_code == 403
    assert (await crm_client.delete(f"{DOCS}/{pid}", headers=co.h("admin2"))).status_code == 403
    assert (await crm_client.delete(f"{DOCS}/{pid}", headers=co.h("admin"))).status_code == 204


async def test_vault_documents_need_the_unlock(
    crm_client: AsyncClient,
    co: Company,  # noqa: F811
) -> None:
    from shared.auth_rbac import step_up

    no = await _upload(crm_client, co.h("admin"), "board.pdf", b"x", storage="vault")
    assert no.status_code == 403  # only the Owner chooses the Vault
    made = await _upload(crm_client, co.h("owner"), "board.pdf", b"board minutes", storage="vault")
    assert made.status_code == 201 and made.json()["storage"] == "vault"
    url = f"{DOCS}/{made.json()['id']}/content"

    locked = await crm_client.get(url, headers=co.h("owner"))
    assert locked.status_code == 423
    ticket = step_up.create_ticket(
        user_id=uuid.UUID(co.ids["owner"]),
        workspace_id=co.workspace_id,
        purpose="vault",
        ttl=step_up.TTL,
        token_version=0,
    )
    opened = await crm_client.get(url, headers={**co.h("owner"), "X-Vault-Ticket": ticket})
    assert opened.status_code == 200 and opened.content == b"board minutes"

    # the Owner can move it back to Normal; an Admin can't move it
    move = {"visibility": "admins", "allowed": [], "storage": "normal"}
    doc = made.json()["id"]
    assert (
        await crm_client.patch(f"{DOCS}/{doc}", headers=co.h("admin"), json=move)
    ).status_code == 403
    assert (await crm_client.patch(f"{DOCS}/{doc}", headers=co.h("owner"), json=move)).json()[
        "storage"
    ] == "normal"
    assert (await crm_client.get(url, headers=co.h("admin"))).status_code == 200


async def test_activity_log_keeps_private_documents_private(
    crm_client: AsyncClient,
    co: Company,  # noqa: F811
) -> None:
    """The shared activity log must not reveal a document someone can't see."""
    audit = "/api/v1/access/audit?limit=100"

    def doc_names(r):  # type: ignore[no-untyped-def]
        return {
            (i["after"] or {}).get("name")
            for i in r.json()["items"]
            if i["action"].startswith("company.document")
        } - {None}

    private = await _upload(
        crm_client, co.h("admin"), "salaries.xlsx", b"secret sheet", visibility="people"
    )
    assert private.status_code == 201
    shared = await _upload(crm_client, co.h("admin"), "q4.pdf", b"numbers")
    assert shared.status_code == 201

    assert doc_names(await crm_client.get(audit, headers=co.h("admin2"))) == {"q4.pdf"}
    assert doc_names(await crm_client.get(audit, headers=co.h("owner"))) == {
        "salaries.xlsx",
        "q4.pdf",
    }
    assert doc_names(await crm_client.get(audit, headers=co.h("admin"))) == {
        "salaries.xlsx",
        "q4.pdf",
    }

    # still private after it's deleted
    pid = private.json()["id"]
    assert (await crm_client.delete(f"{DOCS}/{pid}", headers=co.h("admin"))).status_code == 204
    assert doc_names(await crm_client.get(audit, headers=co.h("admin2"))) == {"q4.pdf"}
    assert "salaries.xlsx" in doc_names(await crm_client.get(audit, headers=co.h("owner")))
