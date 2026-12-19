"""Deals keep what the form sends (QA round of 17 Dec 2026: ORN-01/02/03/19/20).

A new deal's owner, expected close date, description and company must be
saved and read back; an edit must save them too, clear them when sent as null
and keep them when left out; and an AakaarIO lifecycle pipeline must have a
Won and a Lost stage so "Mark won" has somewhere to go.
"""

from __future__ import annotations

import uuid
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.pipeline_stage import PipelineStage
from apps.crm_api.services.aakaario_mapping import AakaarioMapper
from shared.db.models.user import User
from shared.db.models.workspace import Workspace

pytestmark = pytest.mark.integration


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def _company(client: AsyncClient, token: str, name: str) -> str:
    response = await client.post("/api/v1/companies", json={"name": name}, headers=_auth(token))
    assert response.status_code == 201, response.text
    company_id: str = response.json()["id"]
    return company_id


async def test_new_deal_keeps_owner_close_date_description_and_company(
    crm_client: AsyncClient,
    crm_token: str,
    crm_user: User,
    pipeline_stages: dict[str, PipelineStage],
) -> None:
    company_id = await _company(crm_client, crm_token, "QA-TEST Company")
    created = await crm_client.post(
        "/api/v1/deals",
        json={
            "name": "QA-TEST Deal Two",
            "amount": "100.00",
            "stage_id": str(pipeline_stages["open"].id),
            "company_id": company_id,
            "owner_id": str(crm_user.id),
            "expected_close_date": "2027-03-31",
            "description": "  QA description should be saved  ",
        },
        headers=_auth(crm_token),
    )
    assert created.status_code == 201, created.text
    body: dict[str, Any] = created.json()
    # saved exactly as typed: no company glued onto the name
    assert body["name"] == "QA-TEST Deal Two"
    assert body["company_id"] == company_id
    assert body["owner_id"] == str(crm_user.id)
    assert body["expected_close_date"] == "2027-03-31"
    assert body["description"] == "QA description should be saved"

    fetched = (await crm_client.get(f"/api/v1/deals/{body['id']}", headers=_auth(crm_token))).json()
    assert fetched["expected_close_date"] == "2027-03-31"
    assert fetched["owner_id"] == str(crm_user.id)


async def test_editing_a_deal_saves_clears_and_keeps_fields(
    crm_client: AsyncClient,
    crm_token: str,
    crm_user: User,
    pipeline_stages: dict[str, PipelineStage],
) -> None:
    created = await crm_client.post(
        "/api/v1/deals",
        json={
            "name": "Expansion",
            "amount": "5000.00",
            "stage_id": str(pipeline_stages["open"].id),
            "owner_id": str(crm_user.id),
            "description": "First scope",
        },
        headers=_auth(crm_token),
    )
    deal_id = created.json()["id"]

    edited = await crm_client.patch(
        f"/api/v1/deals/{deal_id}",
        json={"expected_close_date": "2027-01-15", "description": "Wider scope"},
        headers=_auth(crm_token),
    )
    assert edited.status_code == 200, edited.text
    assert edited.json()["expected_close_date"] == "2027-01-15"
    assert edited.json()["description"] == "Wider scope"
    assert edited.json()["owner_id"] == str(crm_user.id)  # left out: kept

    cleared = await crm_client.patch(
        f"/api/v1/deals/{deal_id}",
        json={"description": None, "owner_id": None, "expected_close_date": None},
        headers=_auth(crm_token),
    )
    assert cleared.status_code == 200, cleared.text
    assert cleared.json()["description"] is None
    assert cleared.json()["owner_id"] is None
    assert cleared.json()["expected_close_date"] is None
    assert cleared.json()["name"] == "Expansion"  # left out: kept


async def test_deal_owner_must_be_in_this_workspace(
    crm_client: AsyncClient,
    crm_token: str,
    pipeline_stages: dict[str, PipelineStage],
) -> None:
    response = await crm_client.post(
        "/api/v1/deals",
        json={
            "name": "Stray owner",
            "amount": "10.00",
            "stage_id": str(pipeline_stages["open"].id),
            "owner_id": str(uuid.uuid4()),
        },
        headers=_auth(crm_token),
    )
    assert response.status_code == 422


async def test_aakaario_lifecycle_pipeline_gets_won_and_lost(
    session: AsyncSession, workspace: Workspace
) -> None:
    mapper = AakaarioMapper(session, workspace.id)
    await mapper._stage("Signed up")  # first use seeds the whole lifecycle

    stages = (
        (
            await session.execute(
                select(PipelineStage).where(PipelineStage.workspace_id == workspace.id)
            )
        )
        .scalars()
        .all()
    )
    names = {stage.name for stage in stages}
    assert {"Signed up", "Live", "At risk"} <= names
    assert sum(stage.is_won for stage in stages) == 1
    assert sum(stage.is_lost for stage in stages) == 1


async def test_lifecycle_seeding_keeps_an_existing_won_stage(
    session: AsyncSession, workspace: Workspace
) -> None:
    session.add(PipelineStage(workspace_id=workspace.id, name="Closed won", order=50, is_won=True))
    await session.flush()

    await AakaarioMapper(session, workspace.id)._stage("Signed up")

    won = (
        (
            await session.execute(
                select(PipelineStage).where(
                    PipelineStage.workspace_id == workspace.id, PipelineStage.is_won.is_(True)
                )
            )
        )
        .scalars()
        .all()
    )
    assert [stage.name for stage in won] == ["Closed won"]


async def test_a_workspace_without_stages_gets_the_default_pipeline(
    crm_client: AsyncClient, crm_token: str, session: AsyncSession, workspace: Workspace
) -> None:
    """Made outside AakaarIO sign-in, a workspace once had no stages, so New Deal
    had none to use. Reading the stages sets the default pipeline up."""
    have = (
        (
            await session.execute(
                select(PipelineStage).where(PipelineStage.workspace_id == workspace.id)
            )
        )
        .scalars()
        .all()
    )
    assert have == []

    listed = await crm_client.get("/api/v1/pipeline-stages", headers=_auth(crm_token))
    assert listed.status_code == 200
    names = [item["name"] for item in listed.json()["items"]]
    assert names == ["Lead", "Qualified", "Proposal", "Negotiation", "Won", "Lost"]
    assert [item["is_won"] for item in listed.json()["items"]].count(True) == 1

    again = await crm_client.get("/api/v1/pipeline-stages", headers=_auth(crm_token))
    assert again.json()["total"] == 6  # set up once, not on every read


async def test_bootstrap_gives_a_new_workspace_a_pipeline(session: AsyncSession) -> None:
    from shared.bootstrap import bootstrap

    result = await bootstrap(
        session,
        workspace_name="Pipeline Check Co",
        email="founder@pipeline-check.example.com",
        full_name="Founder",
        password="a-long-test-password-123",
    )
    stages = (
        (
            await session.execute(
                select(PipelineStage).where(PipelineStage.workspace_id == result.workspace_id)
            )
        )
        .scalars()
        .all()
    )
    assert {stage.name for stage in stages} >= {"Lead", "Won", "Lost"}
