"""Lead CRUD and the Lead -> Contact/Company conversion service.

Acceptance: full CRUD; converting the same Lead twice does not duplicate the
Contact/Company; audit rows exist for creation and conversion.
"""

from __future__ import annotations

from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.lead import LeadStatus
from shared.db.models.audit import AuditLog
from shared.db.models.workspace import Workspace

pytestmark = pytest.mark.integration


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def _create_lead(client: AsyncClient, token: str, **overrides: object) -> dict[str, Any]:
    payload = {
        "first_name": "Jordan",
        "last_name": "Prospect",
        "email": "jordan@example.com",
        "company_name": "Prospect Co",
        "source": "webform",
        "score": 80,
    }
    payload.update(overrides)
    response = await client.post("/api/v1/leads", json=payload, headers=_auth(token))
    assert response.status_code == 201
    body: dict[str, Any] = response.json()
    return body


# ── CRUD ─────────────────────────────────────────────────────────────────


async def test_lead_full_crud(crm_client: AsyncClient, crm_token: str) -> None:
    created = await _create_lead(crm_client, crm_token)
    lead_id = created["id"]
    assert created["status"] == "NEW"
    assert created["score"] == 80

    fetched = await crm_client.get(f"/api/v1/leads/{lead_id}", headers=_auth(crm_token))
    assert fetched.status_code == 200

    updated = await crm_client.patch(
        f"/api/v1/leads/{lead_id}", json={"score": 95}, headers=_auth(crm_token)
    )
    assert updated.status_code == 200
    assert updated.json()["score"] == 95

    deleted = await crm_client.delete(f"/api/v1/leads/{lead_id}", headers=_auth(crm_token))
    assert deleted.status_code == 204

    gone = await crm_client.get(f"/api/v1/leads/{lead_id}", headers=_auth(crm_token))
    assert gone.status_code == 404


async def test_lead_list_filters_by_status_and_source(
    crm_client: AsyncClient, crm_token: str
) -> None:
    await _create_lead(crm_client, crm_token, email="a@x.example.com", source="webform")
    await _create_lead(crm_client, crm_token, email="b@x.example.com", source="referral")

    response = await crm_client.get(
        "/api/v1/leads", params={"source": "referral"}, headers=_auth(crm_token)
    )
    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 1
    assert body["items"][0]["source"] == "referral"


async def test_lead_write_requires_permission(crm_client: AsyncClient, token: str) -> None:
    response = await crm_client.post(
        "/api/v1/leads",
        json={"first_name": "No", "last_name": "Access"},
        headers=_auth(token),
    )
    assert response.status_code == 403


# ── conversion ───────────────────────────────────────────────────────────


async def test_convert_creates_contact_and_company(crm_client: AsyncClient, crm_token: str) -> None:
    lead = await _create_lead(crm_client, crm_token)

    response = await crm_client.post(
        f"/api/v1/leads/{lead['id']}/convert", headers=_auth(crm_token)
    )
    assert response.status_code == 200
    body = response.json()
    assert body["already_converted"] is False
    assert body["contact_id"]
    assert body["company_id"]
    assert body["lead"]["status"] == "CONVERTED"
    assert body["lead"]["converted_contact_id"] == body["contact_id"]


async def test_converting_twice_does_not_duplicate(crm_client: AsyncClient, crm_token: str) -> None:
    """The literal acceptance criterion: convert the same Lead twice, get the
    same Contact/Company back, not new ones."""
    lead = await _create_lead(crm_client, crm_token)

    first = await crm_client.post(f"/api/v1/leads/{lead['id']}/convert", headers=_auth(crm_token))
    second = await crm_client.post(f"/api/v1/leads/{lead['id']}/convert", headers=_auth(crm_token))

    assert first.status_code == second.status_code == 200
    assert first.json()["already_converted"] is False
    assert second.json()["already_converted"] is True
    assert first.json()["contact_id"] == second.json()["contact_id"]
    assert first.json()["company_id"] == second.json()["company_id"]

    # And no second Contact/Company row actually exists.
    contacts = await crm_client.get("/api/v1/contacts", headers=_auth(crm_token))
    companies = await crm_client.get("/api/v1/companies", headers=_auth(crm_token))
    assert contacts.json()["total"] == 1
    assert companies.json()["total"] == 1


async def test_convert_without_company_name_skips_company(
    crm_client: AsyncClient, crm_token: str
) -> None:
    lead = await _create_lead(crm_client, crm_token, company_name=None)
    response = await crm_client.post(
        f"/api/v1/leads/{lead['id']}/convert", headers=_auth(crm_token)
    )
    assert response.status_code == 200
    assert response.json()["company_id"] is None


async def test_convert_unknown_lead_is_404(crm_client: AsyncClient, crm_token: str) -> None:
    response = await crm_client.post(
        "/api/v1/leads/00000000-0000-0000-0000-000000000000/convert", headers=_auth(crm_token)
    )
    assert response.status_code == 404


# ── audit ────────────────────────────────────────────────────────────────


async def test_lead_creation_and_conversion_are_audited(
    session: AsyncSession, workspace: Workspace, crm_client: AsyncClient, crm_token: str
) -> None:
    lead = await _create_lead(crm_client, crm_token)
    await crm_client.post(f"/api/v1/leads/{lead['id']}/convert", headers=_auth(crm_token))

    result = await session.execute(
        select(AuditLog.action).where(
            AuditLog.workspace_id == workspace.id,
            AuditLog.entity_id == lead["id"],
        )
    )
    actions = set(result.scalars().all())
    assert "lead.created" in actions
    assert "lead.converted" in actions


async def test_reconverting_does_not_write_a_second_conversion_audit_row(
    session: AsyncSession, workspace: Workspace, crm_client: AsyncClient, crm_token: str
) -> None:
    """The second call is a genuine no-op — it must not fabricate a second
    'lead.converted' event that never really happened."""
    lead = await _create_lead(crm_client, crm_token)
    await crm_client.post(f"/api/v1/leads/{lead['id']}/convert", headers=_auth(crm_token))
    await crm_client.post(f"/api/v1/leads/{lead['id']}/convert", headers=_auth(crm_token))

    result = await session.execute(
        select(AuditLog).where(
            AuditLog.workspace_id == workspace.id,
            AuditLog.entity_id == lead["id"],
            AuditLog.action == "lead.converted",
        )
    )
    assert len(result.scalars().all()) == 1


async def test_lead_status_enum_is_valid(crm_client: AsyncClient, crm_token: str) -> None:
    lead = await _create_lead(crm_client, crm_token)
    assert LeadStatus(lead["status"]) is LeadStatus.NEW
