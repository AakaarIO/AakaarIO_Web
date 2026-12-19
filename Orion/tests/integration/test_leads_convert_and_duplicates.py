"""Leads and contacts: real owners, duplicate warnings, Convert (QA 17 Dec 2026:
ORN-08, ORN-10, ORN-11)."""

from __future__ import annotations

import uuid
from typing import Any

import pytest
from httpx import AsyncClient

from apps.crm_api.models.pipeline_stage import PipelineStage
from shared.db.models.user import User

pytestmark = pytest.mark.integration


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def _lead(client: AsyncClient, token: str, **fields: Any) -> dict[str, Any]:
    body = {"first_name": "Nia", "last_name": "Shah", **fields}
    r = await client.post("/api/v1/leads", json=body, headers=_auth(token))
    assert r.status_code == 201, r.text
    lead: dict[str, Any] = r.json()
    return lead


# ── ORN-08: the owner is a teammate, saved by id ──────────────────────────
async def test_contact_and_company_owner_is_a_teammate(
    crm_client: AsyncClient, crm_token: str, crm_user: User
) -> None:
    r = await crm_client.post(
        "/api/v1/contacts",
        json={
            "first_name": "Ann",
            "last_name": "Lee",
            "status": "prospect",
            "owner_id": str(crm_user.id),
        },
        headers=_auth(crm_token),
    )
    assert r.status_code == 201, r.text
    contact = r.json()
    assert contact["status"] == "prospect"  # saved as picked, not "customer"
    assert contact["owner_id"] == str(crm_user.id)
    assert contact["owner"] == crm_user.full_name  # the name follows the id

    cleared = await crm_client.patch(
        f"/api/v1/contacts/{contact['id']}", json={"owner_id": None}, headers=_auth(crm_token)
    )
    assert cleared.status_code == 200
    assert cleared.json()["owner_id"] is None and cleared.json()["owner"] is None

    company = await crm_client.post(
        "/api/v1/companies",
        json={"name": "Owner Check Co", "owner_id": str(crm_user.id)},
        headers=_auth(crm_token),
    )
    assert company.status_code == 201, company.text
    assert company.json()["owner"] == crm_user.full_name


async def test_owner_must_be_in_this_workspace(crm_client: AsyncClient, crm_token: str) -> None:
    stray = str(uuid.uuid4())
    for path, body in (
        ("/api/v1/contacts", {"first_name": "A", "last_name": "B", "owner_id": stray}),
        ("/api/v1/companies", {"name": "Stray owner Co", "owner_id": stray}),
    ):
        r = await crm_client.post(path, json=body, headers=_auth(crm_token))
        assert r.status_code == 422, (path, r.text)


async def test_a_contact_can_leave_its_company(crm_client: AsyncClient, crm_token: str) -> None:
    company = (
        await crm_client.post(
            "/api/v1/companies", json={"name": "Leaving Co"}, headers=_auth(crm_token)
        )
    ).json()
    contact = (
        await crm_client.post(
            "/api/v1/contacts",
            json={"first_name": "C", "last_name": "D", "company_id": company["id"]},
            headers=_auth(crm_token),
        )
    ).json()
    r = await crm_client.patch(
        f"/api/v1/contacts/{contact['id']}", json={"company_id": None}, headers=_auth(crm_token)
    )
    assert r.status_code == 200 and r.json()["company_id"] is None


# ── ORN-11: duplicates are caught, unless "add anyway" ───────────────────
async def test_a_duplicate_lead_email_is_refused_with_the_existing_lead(
    crm_client: AsyncClient, crm_token: str
) -> None:
    first = await _lead(crm_client, crm_token, email="nia@example.com")
    again = await crm_client.post(
        "/api/v1/leads",
        json={"first_name": "Nia", "last_name": "S", "email": "  NIA@Example.com "},
        headers=_auth(crm_token),
    )
    assert again.status_code == 409
    body = again.json()
    assert body["code"] == "duplicate" and body["field"] == "email"
    assert body["existing_id"] == first["id"]
    assert "already exists" in body["detail"]

    anyway = await crm_client.post(
        "/api/v1/leads?allow_duplicate=true",
        json={"first_name": "Nia", "last_name": "S", "email": "nia@example.com"},
        headers=_auth(crm_token),
    )
    assert anyway.status_code == 201


async def test_a_duplicate_phone_is_caught_whatever_the_format(
    crm_client: AsyncClient, crm_token: str
) -> None:
    await crm_client.post(
        "/api/v1/contacts",
        json={"first_name": "Dev", "last_name": "Rao", "phone": "+91 98765-43210"},
        headers=_auth(crm_token),
    )
    again = await crm_client.post(
        "/api/v1/contacts",
        json={"first_name": "D", "last_name": "R", "phone": "+91 (98765) 43210"},
        headers=_auth(crm_token),
    )
    assert again.status_code == 409 and again.json()["field"] == "phone"
    # a number too short or too long to be a phone is refused outright (ORN-38)
    for bad in ("101", "1" * 35):
        r = await crm_client.post(
            "/api/v1/contacts",
            json={"first_name": "Ext", "last_name": "X", "phone": bad},
            headers=_auth(crm_token),
        )
        assert r.status_code == 422, bad


# ── ORN-10: Convert makes or links the contact, company and deal ─────────
async def test_convert_creates_contact_company_and_deal(
    crm_client: AsyncClient,
    crm_token: str,
    crm_user: User,
    pipeline_stages: dict[str, PipelineStage],
) -> None:
    lead = await _lead(
        crm_client,
        crm_token,
        email="buyer@acme.example.com",
        company_name="Acme Buyers",
        owner_id=str(crm_user.id),
    )
    r = await crm_client.post(
        f"/api/v1/leads/{lead['id']}/convert",
        json={
            "deal": {"name": "Acme pilot", "amount": "25000", "expected_close_date": "2027-02-01"}
        },
        headers=_auth(crm_token),
    )
    assert r.status_code == 200, r.text
    out = r.json()
    assert out["lead"]["status"] == "CONVERTED"
    assert out["deal_id"] and out["company_id"] and out["contact_id"]
    assert out["lead"]["converted_deal_id"] == out["deal_id"]
    assert not out["reused_contact"] and not out["reused_company"]

    deal = (
        await crm_client.get(f"/api/v1/deals/{out['deal_id']}", headers=_auth(crm_token))
    ).json()
    assert deal["name"] == "Acme pilot"
    assert deal["contact_id"] == out["contact_id"] and deal["company_id"] == out["company_id"]
    assert deal["owner_id"] == str(crm_user.id)  # the lead's owner keeps it
    assert deal["expected_close_date"] == "2027-02-01"
    assert deal["stage_id"] == str(pipeline_stages["open"].id)  # the first open stage

    # converting again returns the same records
    again = (
        await crm_client.post(f"/api/v1/leads/{lead['id']}/convert", headers=_auth(crm_token))
    ).json()
    assert again["already_converted"] and again["deal_id"] == out["deal_id"]


async def test_convert_links_an_existing_contact_and_company(
    crm_client: AsyncClient, crm_token: str
) -> None:
    company = (
        await crm_client.post(
            "/api/v1/companies", json={"name": "Globe Ltd"}, headers=_auth(crm_token)
        )
    ).json()
    contact = (
        await crm_client.post(
            "/api/v1/contacts",
            json={"first_name": "Mia", "last_name": "Ko", "email": "mia@globe.example.com"},
            headers=_auth(crm_token),
        )
    ).json()
    lead = await _lead(
        crm_client,
        crm_token,
        first_name="Mia",
        last_name="Ko",
        email="MIA@globe.example.com",
        company_name="globe ltd",
    )
    out = (
        await crm_client.post(f"/api/v1/leads/{lead['id']}/convert", headers=_auth(crm_token))
    ).json()
    assert out["contact_id"] == contact["id"] and out["reused_contact"]
    assert out["company_id"] == company["id"] and out["reused_company"]
    assert out["deal_id"] is None  # no deal asked for

    linked = (
        await crm_client.get(f"/api/v1/contacts/{contact['id']}", headers=_auth(crm_token))
    ).json()
    assert linked["company_id"] == company["id"]  # the contact joins the matched company


# ── ORN-39: an email sent from your own mail app is logged on the lead ────
async def test_an_email_can_be_logged_on_a_lead(crm_client: AsyncClient, crm_token: str) -> None:
    lead = await _lead(crm_client, crm_token, email="logged@example.com")
    r = await crm_client.post(
        "/api/v1/notes",
        json={
            "entity_type": "lead",
            "entity_id": lead["id"],
            "body": "Email sent: Pricing\n\nAttached the quote.",
        },
        headers=_auth(crm_token),
    )
    assert r.status_code in (200, 201), r.text
    listed = await crm_client.get(
        f"/api/v1/notes?entity_type=lead&entity_id={lead['id']}", headers=_auth(crm_token)
    )
    assert listed.status_code == 200
    assert listed.json()[0]["body"].startswith("Email sent: Pricing")
