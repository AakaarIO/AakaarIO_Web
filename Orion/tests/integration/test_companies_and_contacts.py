"""Company and Contact CRUD.

Acceptance: full CRUD (including pagination and filter params) works over
HTTP, and workspace isolation holds for real domain entities.
"""

from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.services.company import CompanyService
from apps.crm_api.services.contact import ContactService
from shared.db.models.workspace import Workspace

pytestmark = pytest.mark.integration


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


# ── companies ────────────────────────────────────────────────────────────


async def test_company_full_crud(crm_client: AsyncClient, crm_token: str) -> None:
    created = await crm_client.post(
        "/api/v1/companies",
        json={"name": "Acme Corp", "domain": "acme.test", "industry": "Software"},
        headers=_auth(crm_token),
    )
    assert created.status_code == 201
    company_id = created.json()["id"]
    assert created.json()["name"] == "Acme Corp"

    fetched = await crm_client.get(f"/api/v1/companies/{company_id}", headers=_auth(crm_token))
    assert fetched.status_code == 200
    assert fetched.json()["domain"] == "acme.test"

    updated = await crm_client.patch(
        f"/api/v1/companies/{company_id}",
        json={"industry": "Fintech"},
        headers=_auth(crm_token),
    )
    assert updated.status_code == 200
    assert updated.json()["industry"] == "Fintech"
    assert updated.json()["name"] == "Acme Corp"  # untouched field survives a partial patch

    deleted = await crm_client.delete(f"/api/v1/companies/{company_id}", headers=_auth(crm_token))
    assert deleted.status_code == 204

    gone = await crm_client.get(f"/api/v1/companies/{company_id}", headers=_auth(crm_token))
    assert gone.status_code == 404


async def test_company_list_is_paginated(crm_client: AsyncClient, crm_token: str) -> None:
    for i in range(5):
        await crm_client.post(
            "/api/v1/companies", json={"name": f"Company {i}"}, headers=_auth(crm_token)
        )

    page = await crm_client.get(
        "/api/v1/companies", params={"limit": 2, "offset": 0}, headers=_auth(crm_token)
    )
    assert page.status_code == 200
    body = page.json()
    assert len(body["items"]) == 2
    assert body["total"] == 5
    assert body["limit"] == 2
    assert body["offset"] == 0


async def test_company_write_requires_permission(crm_client: AsyncClient, token: str) -> None:
    """`token` (plain `user`, no roles) must not be able to create a company."""
    response = await crm_client.post(
        "/api/v1/companies", json={"name": "Should Fail"}, headers=_auth(token)
    )
    assert response.status_code == 403


async def test_company_workspace_isolation(
    session: AsyncSession,
    workspace: Workspace,
    other_workspace: Workspace,
    crm_client: AsyncClient,
    crm_token: str,
) -> None:
    """A company created in workspace B must not be reachable via workspace A's token."""
    foreign = await CompanyService(session, other_workspace.id).create(
        actor_id=None, name="Foreign Co"
    )
    response = await crm_client.get(f"/api/v1/companies/{foreign.id}", headers=_auth(crm_token))
    assert response.status_code == 404


# ── contacts ─────────────────────────────────────────────────────────────


async def test_contact_full_crud(crm_client: AsyncClient, crm_token: str) -> None:
    created = await crm_client.post(
        "/api/v1/contacts",
        json={"first_name": "Grace", "last_name": "Hopper", "email": "grace@acme.example.com"},
        headers=_auth(crm_token),
    )
    assert created.status_code == 201
    contact_id = created.json()["id"]

    updated = await crm_client.patch(
        f"/api/v1/contacts/{contact_id}",
        json={"title": "Rear Admiral"},
        headers=_auth(crm_token),
    )
    assert updated.status_code == 200
    assert updated.json()["title"] == "Rear Admiral"

    deleted = await crm_client.delete(f"/api/v1/contacts/{contact_id}", headers=_auth(crm_token))
    assert deleted.status_code == 204


async def test_contact_filter_by_company(
    session: AsyncSession, workspace: Workspace, crm_client: AsyncClient, crm_token: str
) -> None:
    company = await CompanyService(session, workspace.id).create(actor_id=None, name="Filter Co")
    other_company = await CompanyService(session, workspace.id).create(
        actor_id=None, name="Other Co"
    )
    contacts = ContactService(session, workspace.id)
    await contacts.create(actor_id=None, first_name="A", last_name="One", company_id=company.id)
    await contacts.create(actor_id=None, first_name="B", last_name="Two", company_id=company.id)
    await contacts.create(
        actor_id=None, first_name="C", last_name="Three", company_id=other_company.id
    )

    response = await crm_client.get(
        "/api/v1/contacts", params={"company_id": str(company.id)}, headers=_auth(crm_token)
    )
    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 2
    assert all(item["company_id"] == str(company.id) for item in body["items"])
