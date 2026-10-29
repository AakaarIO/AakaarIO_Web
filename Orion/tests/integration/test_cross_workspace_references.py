"""Security review F15: a record may only point at rows of its own workspace.

Each create/update below names a row that exists — in another tenant. The
foreign key alone would accept it; the service must answer 422 instead.
"""

from __future__ import annotations

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.company import Company
from apps.crm_api.models.contact import Contact
from apps.crm_api.models.pipeline_stage import PipelineStage
from apps.crm_api.repositories.pipeline_stage import PipelineStageRepository
from shared.db.models.user import User
from shared.db.models.workspace import Workspace
from shared.auth_rbac.password import hash_password

pytestmark = pytest.mark.integration


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
async def foreign(session: AsyncSession, other_workspace: Workspace) -> dict[str, uuid.UUID]:
    """One row of every referenced kind, all in the other tenant."""
    stage = await PipelineStageRepository(session, other_workspace.id).create(name="Theirs", order=0)
    company = Company(workspace_id=other_workspace.id, name="Globex Ltd")
    session.add(company)
    await session.flush()
    contact = Contact(workspace_id=other_workspace.id, first_name="Hank", last_name="Scorpio", company_id=company.id)
    user = User(workspace_id=other_workspace.id, email=f"hank-{uuid.uuid4().hex[:6]}@globex.test",
                full_name="Hank", hashed_password=hash_password("x" * 12))
    session.add_all([contact, user])
    await session.flush()
    return {"stage": stage.id, "company": company.id, "contact": contact.id, "user": user.id}


async def test_deal_cannot_reference_another_workspace(
    crm_client: AsyncClient, crm_token: str, pipeline_stages: dict[str, PipelineStage], foreign: dict[str, uuid.UUID]
) -> None:
    own_stage = str(pipeline_stages["open"].id)
    for bad in ({"stage_id": str(foreign["stage"])},
                {"stage_id": own_stage, "contact_id": str(foreign["contact"])},
                {"stage_id": own_stage, "company_id": str(foreign["company"])}):
        r = await crm_client.post("/api/v1/deals", json={"name": "D", "amount": "1.00", **bad}, headers=_auth(crm_token))
        assert r.status_code == 422, (bad, r.text)

    ok = await crm_client.post("/api/v1/deals", json={"name": "D", "amount": "1.00", "stage_id": own_stage}, headers=_auth(crm_token))
    assert ok.status_code == 201
    r = await crm_client.patch(f"/api/v1/deals/{ok.json()['id']}", json={"company_id": str(foreign["company"])}, headers=_auth(crm_token))
    assert r.status_code == 422


async def test_contact_lead_and_task_cannot_reference_another_workspace(
    crm_client: AsyncClient, crm_token: str, foreign: dict[str, uuid.UUID]
) -> None:
    r = await crm_client.post("/api/v1/contacts", json={"first_name": "A", "last_name": "B", "company_id": str(foreign["company"])}, headers=_auth(crm_token))
    assert r.status_code == 422, r.text
    r = await crm_client.post("/api/v1/leads", json={"first_name": "A", "last_name": "B", "owner_id": str(foreign["user"])}, headers=_auth(crm_token))
    assert r.status_code == 422, r.text
    r = await crm_client.post("/api/v1/tasks", json={"title": "T", "assigned_to": str(foreign["user"])}, headers=_auth(crm_token))
    assert r.status_code == 422, r.text

    # The same requests without the foreign ids still work.
    assert (await crm_client.post("/api/v1/contacts", json={"first_name": "A", "last_name": "B"}, headers=_auth(crm_token))).status_code == 201
    assert (await crm_client.post("/api/v1/tasks", json={"title": "T"}, headers=_auth(crm_token))).status_code == 201
