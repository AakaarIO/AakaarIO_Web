"""AakaarIO event -> CRM mapping (docs/AAKAARIO_INTEGRATION.md §5).

Every write is an upsert keyed on an external reference, so replaying any
event — or a whole batch — leaves the CRM exactly as it was (at-least-once
delivery is safe end to end).

    AakaarIO user        -> Lead (external "user:<uid>"), Contact after first generation
    customer lifecycle   -> one Deal per user in the "AakaarIO Customer Lifecycle" stages
    escalation / failed deploy / app down -> Task, auto-closed by the matching recovery
    customer health      -> Lead.score (0-100, rule-based); crossing below 40
                            moves the Deal to "At risk" and signals the
                            Maintenance Agent through Orion webhooks
"""

from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from apps.crm_api.models.contact import Contact
from apps.crm_api.models.deal import Deal
from apps.crm_api.models.lead import Lead, LeadStatus
from apps.crm_api.models.pipeline_stage import PipelineStage
from apps.crm_api.models.task import Task, TaskStatus
from apps.crm_api.services.lead import LeadService
from shared.audit.service import AuditService
from shared.db.models.ingested_event import IngestedEvent

log = logging.getLogger("orion.aakaario.mapping")

SOURCE = "aakaario"

#: (name, order) — the Deal's stage mirrors the last milestone an agent reached.
LIFECYCLE = (
    ("Signed up", 110),
    ("Briefed", 120),
    ("Building", 130),
    ("Generated", 140),
    ("Live", 150),
    ("Maintained", 160),
    ("At risk", 170),
)
MILESTONE_ORDER = dict(LIFECYCLE)
#: Every pipeline needs somewhere to close a deal ("Mark won" / lost).
#: (name, order, is_won, is_lost); seeded with the lifecycle when missing.
TERMINAL_STAGES = (("Won", 900, True, False), ("Lost", 990, False, True))

#: Events that also concern the customer's own CRM (their ORION workspace).
CUSTOMER_FACING = frozenset(
    {"app.health_changed", "deploy.failed", "deploy.succeeded", "task.escalated"}
)

HEALTH_START = 70
AT_RISK_BELOW = 40
HEALTH_DELTA = {
    "user.active": +2,
    "deploy.succeeded": +10,
    "deploy.failed": -10,
    "task.escalated": -15,
    "app.down": -20,
    "app.up": +5,
}
ESCALATION_STREAK = 2
ESCALATION_WINDOW = timedelta(days=7)


@dataclass
class MappingOutcome:
    """Side effects the worker performs after the transaction commits."""

    webhooks: list[tuple[str, dict[str, Any]]] = field(default_factory=list)


def _split_name(fullname: str, email: str) -> tuple[str, str]:
    parts = (fullname or "").split()
    if not parts:
        return (email.split("@")[0][:100] or "Customer"), "-"
    return parts[0][:100], (" ".join(parts[1:]) or "-")[:100]


class AakaarioMapper:
    def __init__(self, session: AsyncSession, workspace_id: uuid.UUID) -> None:
        self._s = session
        self._ws = workspace_id
        self._audit = AuditService(session, workspace_id)
        self._stage_cache: dict[str, uuid.UUID] = {}

    # ── lookups ────────────────────────────────────────────────────────────
    async def _by_ref(self, model: type, external_id: str) -> Any:
        result = await self._s.execute(
            select(model).where(
                model.workspace_id == self._ws,
                model.external_source == SOURCE,
                model.external_id == external_id,
            )
        )
        return result.scalars().first()

    async def _stage(self, name: str) -> uuid.UUID:
        if name in self._stage_cache:
            return self._stage_cache[name]
        found = (
            (
                await self._s.execute(
                    select(PipelineStage).where(
                        PipelineStage.workspace_id == self._ws, PipelineStage.name == name
                    )
                )
            )
            .scalars()
            .first()
        )
        if found is None:
            # Seed the whole lifecycle once, on first need.
            have = set(
                (
                    await self._s.execute(
                        select(PipelineStage.name).where(PipelineStage.workspace_id == self._ws)
                    )
                )
                .scalars()
                .all()
            )
            for stage_name, order in LIFECYCLE:
                if stage_name not in have:
                    self._s.add(PipelineStage(workspace_id=self._ws, name=stage_name, order=order))
            flags = (
                await self._s.execute(
                    select(PipelineStage.is_won, PipelineStage.is_lost).where(
                        PipelineStage.workspace_id == self._ws
                    )
                )
            ).all()
            for stage_name, order, is_won, is_lost in TERMINAL_STAGES:
                taken = any(w for w, _ in flags) if is_won else any(lo for _, lo in flags)
                if not taken and stage_name not in have:
                    self._s.add(
                        PipelineStage(
                            workspace_id=self._ws,
                            name=stage_name,
                            order=order,
                            is_won=is_won,
                            is_lost=is_lost,
                        )
                    )
            await self._s.flush()
            found = (
                (
                    await self._s.execute(
                        select(PipelineStage).where(
                            PipelineStage.workspace_id == self._ws, PipelineStage.name == name
                        )
                    )
                )
                .scalars()
                .one()
            )
        self._stage_cache[name] = found.id
        return found.id

    async def _stage_name(self, stage_id: uuid.UUID) -> str:
        found = await self._s.get(PipelineStage, stage_id)
        return found.name if found else ""

    # ── upserts ────────────────────────────────────────────────────────────
    async def _lead(self, uid: str, payload: dict[str, Any] | None = None) -> Lead:
        ref = f"user:{uid}"
        lead = await self._by_ref(Lead, ref)
        if lead is None:
            payload = payload or {}
            email = str(payload.get("email") or "").lower() or None
            first, last = _split_name(
                str(payload.get("fullname") or ""), email or "customer@aakaario"
            )
            lead = Lead(
                workspace_id=self._ws,
                first_name=first,
                last_name=last,
                email=email,
                source=SOURCE,
                status=LeadStatus.NEW,
                score=HEALTH_START,
                external_source=SOURCE,
                external_id=ref,
            )
            self._s.add(lead)
            await self._s.flush()
        return lead

    async def _deal(self, uid: str, lead: Lead) -> Deal:
        ref = f"user:{uid}"
        deal = await self._by_ref(Deal, ref)
        if deal is None:
            name = f"{lead.first_name} {lead.last_name}".replace(" -", "").strip() or "Customer"
            deal = Deal(
                workspace_id=self._ws,
                name=f"{name} · AakaarIO"[:200],
                amount=Decimal("0"),
                stage_id=await self._stage("Signed up"),
                contact_id=lead.converted_contact_id,
                external_source=SOURCE,
                external_id=ref,
            )
            self._s.add(deal)
            await self._s.flush()
        return deal

    async def _advance(self, deal: Deal, milestone: str) -> None:
        """Only ever forward; "At risk" is entered/left by the health rules."""
        current = await self._stage_name(deal.stage_id)
        if current == "At risk":
            return
        if MILESTONE_ORDER[milestone] > MILESTONE_ORDER.get(current, 0):
            deal.stage_id = await self._stage(milestone)

    async def _task(
        self,
        ref: str,
        title: str,
        *,
        lead: Lead | None,
        description: str = "",
        due_in_days: int = 1,
    ) -> Task:
        task = await self._by_ref(Task, ref)
        if task is None:
            task = Task(
                workspace_id=self._ws,
                title=title[:200],
                description=description or None,
                due_date=date.today() + timedelta(days=due_in_days),
                lead_id=lead.id if lead is not None else None,
                external_source=SOURCE,
                external_id=ref,
            )
            self._s.add(task)
        elif task.status == TaskStatus.COMPLETED:
            # Recurred (e.g. the app went down again): reopen, don't duplicate.
            task.status = TaskStatus.OPEN
            task.completed_at = None
            task.due_date = date.today() + timedelta(days=due_in_days)
        await self._s.flush()
        return task

    async def _close_task(self, ref: str) -> None:
        task = await self._by_ref(Task, ref)
        if task is not None and task.status == TaskStatus.OPEN:
            task.status = TaskStatus.COMPLETED
            task.completed_at = datetime.now(UTC)

    async def _health(
        self, uid: str, lead: Lead, delta: int, out: MappingOutcome, reason: str
    ) -> None:
        before = lead.score if lead.score is not None else HEALTH_START
        after = max(0, min(100, before + delta))
        lead.score = after
        deal = await self._deal(uid, lead)
        if before >= AT_RISK_BELOW > after:
            deal.stage_id = await self._stage("At risk")
            out.webhooks.append(
                (
                    "customer.health_dropped",
                    {
                        "external_ref": f"aakaario:user:{uid}",
                        "health": after,
                        "previous": before,
                        "reason": reason,
                    },
                )
            )
        elif before < AT_RISK_BELOW <= after and await self._stage_name(deal.stage_id) == "At risk":
            deal.stage_id = await self._stage("Maintained")

    # ── the mapping ────────────────────────────────────────────────────────
    async def apply(self, event: IngestedEvent, out: MappingOutcome) -> None:
        env = event.envelope
        etype = event.event_type
        uid = event.tenant_key
        p: dict[str, Any] = env.get("payload") or {}

        if etype == "user.registered":
            lead = await self._lead(uid, p)
            await self._deal(uid, lead)
        elif etype == "user.email_verified":
            lead = await self._lead(uid)
            if lead.status in (LeadStatus.NEW, LeadStatus.CONTACTED):
                lead.status = LeadStatus.QUALIFIED
        elif etype == "user.active":
            lead = await self._lead(uid)
            await self._health(uid, lead, HEALTH_DELTA["user.active"], out, "active")
        elif etype == "discovery.brief_completed":
            lead = await self._lead(uid)
            await self._advance(await self._deal(uid, lead), "Briefed")
        elif etype == "project.generation_started":
            lead = await self._lead(uid)
            await self._advance(await self._deal(uid, lead), "Building")
        elif etype == "generation.completed" and p.get("ok"):
            lead = await self._lead(uid)
            deal = await self._deal(uid, lead)
            await self._advance(deal, "Generated")
            if lead.converted_contact_id is None:
                conversion = await LeadService(self._s, self._ws).convert(lead.id, actor_id=None)
                if conversion is not None:
                    conversion.contact.external_source = SOURCE
                    conversion.contact.external_id = f"user:{uid}"
                    deal.contact_id = conversion.contact.id
        elif etype == "task.escalated":
            lead = await self._lead(uid)
            await self._task(
                f"ticket:{event.envelope['subject']['id']}",
                "Generation escalated — review needed",
                lead=lead,
                description=str(p.get("reason") or "")[:2000],
            )
            await self._health(uid, lead, HEALTH_DELTA["task.escalated"], out, "escalation")
            await self._maybe_streak(uid, out)
        elif etype == "deploy.succeeded":
            lead = await self._lead(uid)
            await self._advance(await self._deal(uid, lead), "Live")
            await self._close_task(f"deploy-failed:{p.get('app')}")
            await self._health(uid, lead, HEALTH_DELTA["deploy.succeeded"], out, "deployed")
        elif etype == "deploy.failed":
            lead = await self._lead(uid)
            await self._task(
                f"deploy-failed:{p.get('app')}",
                f"Deploy failed: {p.get('app') or 'app'}",
                lead=lead,
                description=str(p.get("error") or "")[:2000],
            )
            await self._health(uid, lead, HEALTH_DELTA["deploy.failed"], out, "deploy failed")
        elif etype == "app.health_changed":
            lead = await self._lead(uid)
            app = p.get("app") or "app"
            if p.get("to") == "down":
                await self._task(
                    f"app-down:{app}",
                    f"App down: {app}",
                    lead=lead,
                    due_in_days=0,
                    description=f"{p.get('url') or ''} stopped answering health checks.",
                )
                await self._health(uid, lead, HEALTH_DELTA["app.down"], out, "app down")
            elif p.get("to") == "up":
                await self._close_task(f"app-down:{app}")
                deal = await self._deal(uid, lead)
                await self._advance(deal, "Maintained")
                await self._health(uid, lead, HEALTH_DELTA["app.up"], out, "app recovered")
        elif etype == "credits.changed" and p.get("low_balance"):
            lead = await self._lead(uid)
            await self._task(
                f"upsell:{uid}:{date.today():%Y-%m}",
                "Upsell: credits running low",
                lead=lead,
                due_in_days=3,
                description=f"Balance {p.get('balance')} after {p.get('reason')}.",
            )
        elif etype == "user.deleted":
            await self._erase(uid)
        elif etype == "subscription.changed":
            # The customer's revenue on their lifecycle deal: monthly INR value.
            lead = await self._lead(uid)
            deal = await self._deal(uid, lead)
            deal.amount = Decimal(str(p.get("mrr_inr") or 0))
        # Everything else (audit mirror, task transitions, LLM usage, artifacts,
        # prompts, per-agent generation stats) is analytics: Bronze only.

        if etype in CUSTOMER_FACING:
            await self._mirror_to_customer(event)

    async def _mirror_to_customer(self, event: IngestedEvent) -> None:
        """
        The customer's own CRM (their ORION workspace, if they have one) gets
        what concerns *their* apps: alerts as tasks, closed again on recovery,
        and a log of successful deploys. Same external refs, so replays are
        idempotent there too.
        """
        from shared.db.models.workspace import Workspace

        own = (
            await self._s.execute(
                select(Workspace.id).where(
                    Workspace.external_ref == f"aakaario:user:{event.tenant_key}"
                )
            )
        ).scalar_one_or_none()
        if own is None or own == self._ws:
            return
        customer = AakaarioMapper(self._s, own)
        p: dict[str, Any] = event.envelope.get("payload") or {}
        app = p.get("app") or "your app"
        etype = event.event_type
        if etype == "app.health_changed" and p.get("to") == "down":
            await customer._task(
                f"app-down:{app}",
                f"App down: {app}",
                lead=None,
                due_in_days=0,
                description=f"{p.get('url') or app} stopped answering health checks. "
                "The Maintenance Agent is watching it and will close this when it recovers.",
            )
        elif etype == "app.health_changed" and p.get("to") == "up":
            await customer._close_task(f"app-down:{app}")
        elif etype == "deploy.failed":
            await customer._task(
                f"deploy-failed:{app}",
                f"Deploy failed: {app}",
                lead=None,
                description=str(p.get("error") or "")[:2000],
            )
        elif etype == "deploy.succeeded":
            await customer._close_task(f"deploy-failed:{app}")
            live = await customer._task(
                f"deploy-live:{app}:{event.event_id}",
                f"App is live: {app}",
                lead=None,
                description=str(p.get("url") or ""),
                due_in_days=0,
            )
            live.status = TaskStatus.COMPLETED
            live.completed_at = datetime.now(UTC)
        elif etype == "task.escalated":
            await customer._task(
                f"ticket:{event.envelope['subject']['id']}",
                "A build step needs review — our team is on it",
                lead=None,
                description=str(p.get("reason") or "")[:2000],
            )

    async def _maybe_streak(self, uid: str, out: MappingOutcome) -> None:
        since = datetime.now(UTC) - ESCALATION_WINDOW
        count = (
            await self._s.execute(
                select(func.count())
                .select_from(IngestedEvent)
                .where(
                    IngestedEvent.workspace_id == self._ws,
                    IngestedEvent.tenant_key == uid,
                    IngestedEvent.event_type == "task.escalated",
                    IngestedEvent.occurred_at >= since,
                )
            )
        ).scalar_one()
        if count == ESCALATION_STREAK:
            out.webhooks.append(
                (
                    "customer.escalation_streak",
                    {"external_ref": f"aakaario:user:{uid}", "escalations_7d": int(count)},
                )
            )

    async def _erase(self, uid: str) -> None:
        """Right to erasure (IP-06): every CRM row for this AakaarIO user."""
        ref = f"user:{uid}"
        lead = await self._by_ref(Lead, ref)
        if lead is not None:
            await self._s.execute(
                delete(Task).where(Task.workspace_id == self._ws, Task.lead_id == lead.id)
            )
        for model in (Deal, Contact, Lead):
            await self._s.execute(
                delete(model).where(
                    model.workspace_id == self._ws,
                    model.external_source == SOURCE,
                    model.external_id == ref,
                )
            )
        await self._s.execute(
            delete(Task).where(
                Task.workspace_id == self._ws,
                Task.external_source == SOURCE,
                Task.external_id.like(f"upsell:{uid}:%"),
            )
        )
        await self._audit.record(
            action="aakaario.user_erased",
            entity_type="lead",
            entity_id=None,
            actor_id=None,
            after={"external_ref": f"aakaario:{ref}"},
        )


__all__ = ["AT_RISK_BELOW", "LIFECYCLE", "AakaarioMapper", "MappingOutcome"]
