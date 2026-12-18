"""Contacts and companies keep their status, owner, tags and details; notes are shared."""

from __future__ import annotations

import pytest
from httpx import AsyncClient

from tests.integration.test_access_levels import Company, co  # noqa: F401

pytestmark = pytest.mark.integration


async def test_details_and_notes_are_saved(
    crm_client: AsyncClient,
    co: Company,  # noqa: F811
) -> None:
    h = co.h("admin")
    c = await crm_client.post(
        "/api/v1/companies",
        headers=h,
        json={
            "name": "Globex",
            "size": "51–200",
            "phone": "+91 80 1234",
            "headquarters": "Pune",
            "status": "customer",
            "owner": "Nia",
            "tags": ["vip", "south"],
        },
    )
    assert c.status_code == 201, c.text
    company = c.json()
    assert (company["status"], company["owner"], company["tags"], company["headquarters"]) == (
        "customer",
        "Nia",
        ["vip", "south"],
        "Pune",
    )
    plain = await crm_client.post("/api/v1/companies", headers=h, json={"name": "Initech"})
    assert plain.json()["status"] == "prospect" and plain.json()["tags"] == []

    p = await crm_client.post(
        "/api/v1/contacts",
        headers=h,
        json={
            "first_name": "Ravi",
            "last_name": "K",
            "company_id": company["id"],
            "status": "partner",
        },
    )
    assert p.status_code == 201 and p.json()["status"] == "partner"
    u = await crm_client.patch(
        f"/api/v1/contacts/{p.json()['id']}", headers=h, json={"owner": "Dev", "tags": ["warm"]}
    )
    assert (u.json()["owner"], u.json()["tags"], u.json()["status"]) == ("Dev", ["warm"], "partner")
    bad = await crm_client.patch(
        f"/api/v1/contacts/{p.json()['id']}", headers=h, json={"status": "vip"}
    )
    assert bad.status_code == 422

    # notes: shared, newest first, only the author or an Admin removes one
    url = "/api/v1/notes"
    for text in ("Called about renewal", "Sent the proposal"):
        r = await crm_client.post(
            url,
            headers=co.h("emp"),
            json={"entity_type": "company", "entity_id": company["id"], "body": text},
        )
        assert r.status_code == 201, r.text
    q = {"entity_type": "company", "entity_id": company["id"]}
    listed = (await crm_client.get(url, headers=co.h("manager"), params=q)).json()
    assert [n["body"] for n in listed] == ["Sent the proposal", "Called about renewal"]
    assert listed[0]["by"] == "Emp" and listed[0]["can_delete"] is False
    nid = listed[0]["id"]
    assert (await crm_client.delete(f"{url}/{nid}", headers=co.h("manager"))).status_code == 403
    assert (await crm_client.delete(f"{url}/{nid}", headers=co.h("emp"))).status_code == 204
    blank = {"entity_type": "company", "entity_id": company["id"], "body": "   "}
    assert (await crm_client.post(url, headers=h, json=blank)).status_code == 422
    nowhere = {"entity_type": "contact", "entity_id": company["id"], "body": "x"}
    assert (await crm_client.post(url, headers=h, json=nowhere)).status_code == 404
