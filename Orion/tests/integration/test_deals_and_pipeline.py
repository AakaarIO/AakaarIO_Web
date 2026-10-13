"""Deal CRUD, stage transitions, and PipelineStage CRUD.

Acceptance: moving a Deal to a Won stage computes and stores realized
revenue; moving to Lost requires a reason; audit rows exist for the stage
change.
"""

from __future__ import annotations

from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.pipeline_stage import PipelineStage
from shared.db.models.audit import AuditLog
from shared.db.models.workspace import Workspace

pytestmark = pytest.mark.integration


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def _create_deal(
    client: AsyncClient, token: str, stage_id: str, **overrides: object
) -> dict[str, Any]:
    payload: dict[str, Any] = {"name": "Big Deal", "amount": "5000.00", "stage_id": stage_id}
    payload.update(overrides)
    response = await client.post("/api/v1/deals", json=payload, headers=_auth(token))
    assert response.status_code == 201
    body: dict[str, Any] = response.json()
    return body


# ── pipeline stages ─────────────────────────────────────────────────────


async def test_pipeline_stage_full_crud(crm_client: AsyncClient, crm_token: str) -> None:
    created = await crm_client.post(
        "/api/v1/pipeline-stages",
        json={"name": "Negotiation", "order": 3},
        headers=_auth(crm_token),
    )
    assert created.status_code == 201
    stage_id = created.json()["id"]

    updated = await crm_client.patch(
        f"/api/v1/pipeline-stages/{stage_id}", json={"order": 4}, headers=_auth(crm_token)
    )
    assert updated.status_code == 200
    assert updated.json()["order"] == 4

    listed = await crm_client.get("/api/v1/pipeline-stages", headers=_auth(crm_token))
    assert listed.status_code == 200
    assert any(item["id"] == stage_id for item in listed.json()["items"])

    deleted = await crm_client.delete(
        f"/api/v1/pipeline-stages/{stage_id}", headers=_auth(crm_token)
    )
    assert deleted.status_code == 204


# ── deal CRUD ────────────────────────────────────────────────────────────


async def test_deal_full_crud(
    crm_client: AsyncClient, crm_token: str, pipeline_stages: dict[str, PipelineStage]
) -> None:
    created = await _create_deal(crm_client, crm_token, str(pipeline_stages["open"].id))
    deal_id = created["id"]
    assert created["status"] == "OPEN"
    assert created["amount"] == "5000.00"

    updated = await crm_client.patch(
        f"/api/v1/deals/{deal_id}", json={"amount": "6000.00"}, headers=_auth(crm_token)
    )
    assert updated.status_code == 200
    assert updated.json()["amount"] == "6000.00"

    deleted = await crm_client.delete(f"/api/v1/deals/{deal_id}", headers=_auth(crm_token))
    assert deleted.status_code == 204


async def test_deal_list_filters_by_stage(
    crm_client: AsyncClient, crm_token: str, pipeline_stages: dict[str, PipelineStage]
) -> None:
    await _create_deal(crm_client, crm_token, str(pipeline_stages["open"].id), name="Deal A")
    await _create_deal(crm_client, crm_token, str(pipeline_stages["won"].id), name="Deal B")

    response = await crm_client.get(
        "/api/v1/deals",
        params={"stage_id": str(pipeline_stages["open"].id)},
        headers=_auth(crm_token),
    )
    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 1
    assert body["items"][0]["name"] == "Deal A"


async def test_deal_write_requires_permission(
    crm_client: AsyncClient, token: str, pipeline_stages: dict[str, PipelineStage]
) -> None:
    response = await crm_client.post(
        "/api/v1/deals",
        json={"name": "No Access", "amount": "10.00", "stage_id": str(pipeline_stages["open"].id)},
        headers=_auth(token),
    )
    assert response.status_code == 403


# ── stage transitions ────────────────────────────────────────────────────


async def test_moving_to_won_computes_and_stores_revenue(
    crm_client: AsyncClient, crm_token: str, pipeline_stages: dict[str, PipelineStage]
) -> None:
    deal = await _create_deal(
        crm_client, crm_token, str(pipeline_stages["open"].id), amount="7500.00"
    )

    response = await crm_client.post(
        f"/api/v1/deals/{deal['id']}/transition",
        json={"stage_id": str(pipeline_stages["won"].id)},
        headers=_auth(crm_token),
    )
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "WON"
    assert body["realized_revenue"] == "7500.00"
    assert body["closed_at"] is not None
    assert body["lost_reason"] is None


async def test_moving_to_lost_requires_a_reason(
    crm_client: AsyncClient, crm_token: str, pipeline_stages: dict[str, PipelineStage]
) -> None:
    deal = await _create_deal(crm_client, crm_token, str(pipeline_stages["open"].id))

    missing_reason = await crm_client.post(
        f"/api/v1/deals/{deal['id']}/transition",
        json={"stage_id": str(pipeline_stages["lost"].id)},
        headers=_auth(crm_token),
    )
    assert missing_reason.status_code == 422

    with_reason = await crm_client.post(
        f"/api/v1/deals/{deal['id']}/transition",
        json={"stage_id": str(pipeline_stages["lost"].id), "lost_reason": "Budget cut"},
        headers=_auth(crm_token),
    )
    assert with_reason.status_code == 200
    body = with_reason.json()
    assert body["status"] == "LOST"
    assert body["lost_reason"] == "Budget cut"
    assert body["realized_revenue"] is None


async def test_transition_to_unknown_stage_is_400(
    crm_client: AsyncClient, crm_token: str, pipeline_stages: dict[str, PipelineStage]
) -> None:
    deal = await _create_deal(crm_client, crm_token, str(pipeline_stages["open"].id))
    response = await crm_client.post(
        f"/api/v1/deals/{deal['id']}/transition",
        json={"stage_id": "00000000-0000-0000-0000-000000000000"},
        headers=_auth(crm_token),
    )
    assert response.status_code == 400


async def test_moving_between_open_stages_does_not_close_the_deal(
    crm_client: AsyncClient, crm_token: str, pipeline_stages: dict[str, PipelineStage]
) -> None:
    """Only is_won/is_lost stages are terminal; an ordinary stage move must
    leave status OPEN and set nothing about revenue or a close reason."""
    deal = await _create_deal(crm_client, crm_token, str(pipeline_stages["open"].id))
    response = await crm_client.post(
        f"/api/v1/deals/{deal['id']}/transition",
        json={"stage_id": str(pipeline_stages["open"].id)},
        headers=_auth(crm_token),
    )
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "OPEN"
    assert body["realized_revenue"] is None
    assert body["closed_at"] is None


async def test_stage_change_is_audited(
    session: AsyncSession,
    workspace: Workspace,
    crm_client: AsyncClient,
    crm_token: str,
    pipeline_stages: dict[str, PipelineStage],
) -> None:
    deal = await _create_deal(crm_client, crm_token, str(pipeline_stages["open"].id))
    await crm_client.post(
        f"/api/v1/deals/{deal['id']}/transition",
        json={"stage_id": str(pipeline_stages["won"].id)},
        headers=_auth(crm_token),
    )

    result = await session.execute(
        select(AuditLog).where(
            AuditLog.workspace_id == workspace.id,
            AuditLog.entity_id == deal["id"],
            AuditLog.action == "deal.stage_changed",
        )
    )
    entry = result.scalars().one()
    assert entry.after is not None
    assert entry.after["status"] == "WON"
