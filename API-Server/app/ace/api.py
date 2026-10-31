# app/ace/api.py
# HTTP surface of ACE, following the app's conventions (/api/v1/app/...).
#
#   customer  /api/v1/app/credits/...        wallet, ledger, summary, usage,
#                                            estimate, tasks, reservations
#   operator  /api/v1/app/admin/credits/...  price book, FX, policies,
#                                            adjustments, refunds, wallets,
#                                            reconciliation, metrics
#
# Plans, subscriptions, top-up checkout and orders already live under
# /api/v1/app/pricing (app/billing/api.py) and are not duplicated here.

from __future__ import annotations

from typing import Any, Optional

from fastapi import APIRouter, FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.core.config import limiter
from app.core.deps import CurrentUser

from . import admin, engine, intelligence, reports, wallet
from .errors import AceError

creditsAPI = APIRouter(prefix="/api/v1/app/credits", tags=["Credits (ACE)"])
adminAPI = APIRouter(prefix="/api/v1/app/admin/credits", tags=["Credits administration (ACE)"])


def _uid(user: dict) -> str:
    return str(user["uid"])


def _own_task(task_id: str, uid: str):
    t = engine.get_task(task_id)
    if t is None or t.owner_id != uid:
        raise HTTPException(status_code=404, detail="No such task.")
    return t


# ── customer ─────────────────────────────────────────────────────────────
@creditsAPI.get("/wallet")
def get_wallet(user: CurrentUser):
    uid = _uid(user)
    from app.billing import service as billing

    billing.account(uid)
    return wallet.run(wallet.balance, uid)


@creditsAPI.get("/ledger")
def get_ledger(user: CurrentUser, limit: int = 50, before_id: Optional[int] = None):
    return {"items": reports.ledger(_uid(user), limit, before_id)}


@creditsAPI.get("/summary")
def get_summary(user: CurrentUser):
    return reports.summary(_uid(user))


@creditsAPI.get("/usage")
def get_usage(user: CurrentUser, days: int = 30):
    return reports.analytics(_uid(user), days)


class EstimateIn(BaseModel):
    action: str = Field(max_length=48)
    prompt: str = Field(default="", max_length=20000)
    context_tokens: int = Field(default=0, ge=0, le=2_000_000)


@creditsAPI.post("/estimate")
@limiter.limit("60/minute")
def estimate(request: Request, body: EstimateIn, user: CurrentUser):
    """What a task would cost, before running it. Reserves nothing."""
    if body.action not in intelligence.profiles():
        raise HTTPException(status_code=422, detail=f"Unknown action. Use one of: {', '.join(sorted(intelligence.profiles()))}")
    from .db import session

    with session() as s:
        out = intelligence.estimate(s, body.action, body.prompt, body.context_tokens)
    out.pop("estimatedCostUsdPico", None)
    out["availableCredits"] = wallet.run(wallet.balance, _uid(user))["available"]
    return out


@creditsAPI.get("/tasks")
def my_tasks(user: CurrentUser, limit: int = 50, status: Optional[str] = None):
    return {"items": reports.tasks(_uid(user), status, limit)}


@creditsAPI.get("/tasks/{task_id}")
def my_task(task_id: str, user: CurrentUser):
    _own_task(task_id, _uid(user))
    return engine.receipt(task_id)


@creditsAPI.post("/tasks/{task_id}/cancel")
def cancel_task(task_id: str, user: CurrentUser):
    _own_task(task_id, _uid(user))
    return engine.cancel(task_id, _uid(user))


class ApproveIn(BaseModel):
    credits: int = Field(ge=1, le=100_000)


@creditsAPI.post("/tasks/{task_id}/approve-budget")
def approve_budget(task_id: str, body: ApproveIn, user: CurrentUser):
    """The customer authorises more credits for a paused task; a paused Boss build resumes."""
    t = _own_task(task_id, _uid(user))
    out = engine.extend(task_id, body.credits, approved_by=_uid(user))
    if t.action == "boss.run" and t.idempotency_key and t.idempotency_key.startswith("boss:"):
        from app.agents.boss import workflow

        run_id = t.idempotency_key.split(":", 1)[1]
        run = workflow.get(run_id, _uid(user))
        if run.status == "BLOCKED" and run.error == "BUDGET":
            workflow.retry(user, run_id)
    return {"task_id": out.id, "status": out.status, "reserved_credits": out.reserved_credits}


@creditsAPI.get("/reservations")
def my_reservations(user: CurrentUser, limit: int = 50):
    return {"items": reports.reservations(_uid(user), max(1, min(limit, 200)))}


@creditsAPI.get("/reservations/{reservation_id}")
def my_reservation(reservation_id: str, user: CurrentUser):
    item = next((r for r in reports.reservations(_uid(user), 500) if r["id"] == reservation_id), None)
    if item is None:
        raise HTTPException(status_code=404, detail="No such reservation.")
    return item


# ── operators ────────────────────────────────────────────────────────────
@adminAPI.get("/price-books")
def price_books(user: CurrentUser):
    admin.require_admin(user)
    return admin.list_price_book()


class PriceIn(BaseModel):
    provider: str = Field(pattern=r"^[a-z0-9_-]{2,24}$")
    model: str = Field(min_length=1, max_length=96)
    version: str = Field(pattern=r"^[A-Za-z0-9._:-]{3,40}$")
    fresh_input_usd_per_million: str = Field(pattern=r"^\d{1,6}(\.\d{1,6})?$")
    cached_input_usd_per_million: str = Field(pattern=r"^\d{1,6}(\.\d{1,6})?$")
    output_usd_per_million: str = Field(pattern=r"^\d{1,6}(\.\d{1,6})?$")
    verified: bool = False
    note: str = Field(default="", max_length=240)


def _pico_per_token(usd_per_million: str) -> int:
    from decimal import Decimal

    return int(Decimal(usd_per_million) * 1_000_000)


@adminAPI.post("/price-books", status_code=201)
def publish_price(body: PriceIn, user: CurrentUser):
    actor = admin.require_admin(user)
    return admin.publish_model_price(actor, provider=body.provider, model=body.model, version=body.version,
                                     fresh=_pico_per_token(body.fresh_input_usd_per_million),
                                     cached=_pico_per_token(body.cached_input_usd_per_million),
                                     output=_pico_per_token(body.output_usd_per_million), verified=body.verified, note=body.note)


class PriceStatusIn(BaseModel):
    status: str = Field(pattern=r"^(ACTIVE|RETIRED)$")


@adminAPI.patch("/price-books/{price_id}")
def price_status(price_id: int, body: PriceStatusIn, user: CurrentUser):
    return admin.set_price_status(admin.require_admin(user), price_id, body.status)


class FxIn(BaseModel):
    inr_per_usd: str = Field(pattern=r"^\d{1,4}(\.\d{1,6})?$")
    version: str = Field(pattern=r"^[A-Za-z0-9._:-]{3,40}$")
    note: str = Field(default="", max_length=240)


@adminAPI.post("/fx", status_code=201)
def publish_fx(body: FxIn, user: CurrentUser):
    from decimal import Decimal

    return admin.publish_fx(admin.require_admin(user), rate_micro=int(Decimal(body.inr_per_usd) * 1_000_000), version=body.version, note=body.note)


class PolicyIn(BaseModel):
    version: str = Field(pattern=r"^[A-Za-z0-9._:-]{3,40}$")
    inr_per_credit: str = Field(pattern=r"^\d{1,4}(\.\d{1,6})?$")
    min_credits_per_task: int = Field(default=1, ge=0, le=100)
    cost_basis: str = Field(default="ACTUAL", pattern=r"^(ACTUAL|PROFILE)$")
    basis_profile: Optional[str] = Field(default=None, max_length=120)
    fallback_price: Optional[str] = Field(default=None, max_length=120)
    reservation_ttl_minutes: int = Field(default=30, ge=5, le=1440)
    failure_policy: Optional[dict[str, str]] = None
    note: str = Field(default="", max_length=400)


@adminAPI.post("/policies", status_code=201)
def create_policy(body: PolicyIn, user: CurrentUser):
    from decimal import Decimal

    actor = admin.require_admin(user)
    rules = {"CHARGE_USAGE", "REFUND_ALL", "ABSORB"}
    if body.failure_policy and not set(body.failure_policy.values()) <= rules:
        raise HTTPException(status_code=422, detail=f"failure_policy values must be one of {sorted(rules)}")
    return admin.create_policy(actor, version=body.version, inr_per_credit_pico=int(Decimal(body.inr_per_credit) * 10**12),
                               min_credits_per_task=body.min_credits_per_task, cost_basis=body.cost_basis,
                               basis_profile=body.basis_profile, fallback_price=body.fallback_price,
                               reservation_ttl_minutes=body.reservation_ttl_minutes, failure_policy=body.failure_policy, note=body.note)


class ReasonIn(BaseModel):
    reason: str = Field(min_length=5, max_length=400)


@adminAPI.post("/policies/{version}/approve")
def approve_policy(version: str, body: ReasonIn, user: CurrentUser):
    return admin.approve_policy(admin.require_admin(user), version, body.reason)


class AdjustIn(BaseModel):
    owner_id: str = Field(min_length=1, max_length=64)
    credits: int = Field(ge=-1_000_000, le=1_000_000)
    reason: str = Field(min_length=5, max_length=400)
    idempotency_key: str = Field(pattern=r"^[A-Za-z0-9._:-]{8,100}$")
    task_id: Optional[str] = Field(default=None, max_length=40)


@adminAPI.post("/adjustments", status_code=201)
def adjust(body: AdjustIn, user: CurrentUser):
    return admin.adjust(admin.require_admin(user), owner_id=body.owner_id, credits=body.credits, reason=body.reason,
                        idempotency_key=body.idempotency_key, task_id=body.task_id)


class RefundIn(BaseModel):
    credits: int = Field(ge=1, le=1_000_000)
    reason: str = Field(min_length=5, max_length=400)
    idempotency_key: str = Field(pattern=r"^[A-Za-z0-9._:-]{8,100}$")


@adminAPI.post("/tasks/{task_id}/refund")
def refund(task_id: str, body: RefundIn, user: CurrentUser):
    return admin.refund(admin.require_admin(user), task_id=task_id, credits=body.credits, reason=body.reason,
                        idempotency_key=body.idempotency_key)


@adminAPI.get("/wallets/{owner_id}")
def wallet_detail(owner_id: str, user: CurrentUser):
    admin.require_admin(user)
    return {"wallet": wallet.run(wallet.balance, owner_id), "reconciliation": wallet.run(wallet.reconcile, owner_id),
            "ledger": reports.ledger(owner_id, 100), "tasks": reports.tasks(owner_id, None, 100)}


@adminAPI.get("/tasks")
def all_tasks(user: CurrentUser, owner_id: Optional[str] = None, status: Optional[str] = None, limit: int = 100):
    admin.require_admin(user)
    return {"items": reports.tasks(owner_id, status, limit)}


@adminAPI.get("/tasks/{task_id}")
def task_detail(task_id: str, user: CurrentUser):
    admin.require_admin(user)
    return engine.receipt(task_id)


@adminAPI.get("/reconciliation")
def reconciliation(user: CurrentUser):
    admin.require_admin(user)
    return reports.reconciliation()


@adminAPI.get("/metrics")
def metrics(user: CurrentUser, days: int = 30):
    admin.require_admin(user)
    return reports.metrics(days)


def _ace_error(_request: Request, exc: AceError) -> Any:
    return JSONResponse(status_code=exc.status, content=exc.body())


def install(app: FastAPI) -> None:
    app.include_router(creditsAPI)
    app.include_router(adminAPI)
    app.add_exception_handler(AceError, _ace_error)  # type: ignore[arg-type]
    from . import jobs

    jobs.install(app)
