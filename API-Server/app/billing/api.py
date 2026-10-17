# app/billing/api.py — /api/v1/app/pricing
#
#   GET  /book?currency=INR|USD&interval=month|year   the price book, prices resolved (public)
#   GET  /quote/{plan}?currency=&interval=            one plan's price (public)
#   POST /inquiries                                   request access · Builder waitlist · sales quote (public, rate-limited)
#   GET  /me                                          your plan, entitlements and credit balance (signed in)
#   GET  /me/ledger                                   your recent credit events (signed in)

from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, EmailStr, Field

from app.core.config import limiter
from app.core.deps import CurrentUser

from . import pricing, service

pricingAPI = APIRouter(prefix="/api/v1/app/pricing", tags=["Pricing & billing"])


def _uid(user) -> str:
    return str(user.get("uid") if isinstance(user, dict) else getattr(user, "uid", ""))


@pricingAPI.get("/book")
@limiter.limit("120/minute")
def price_book(request: Request, currency: Literal["INR", "USD"] = "INR", interval: Literal["month", "year"] = "month"):
    return pricing.book(currency, interval)


@pricingAPI.get("/quote/{plan_id}")
def plan_quote(plan_id: str, currency: Literal["INR", "USD"] = "INR", interval: Literal["month", "year"] = "month"):
    try:
        return pricing.quote(plan_id, currency, interval)
    except pricing.PricingError as e:
        raise service.BillingError("UNKNOWN_PLAN", str(e), 404) from e


class InquiryIn(BaseModel):
    kind: Literal["request_access", "waitlist", "sales"]
    plan_id: str = Field(max_length=32)
    currency: Literal["INR", "USD"] = "INR"
    interval: Literal["month", "year"] = "month"
    name: str = Field(min_length=2, max_length=120)
    email: EmailStr
    company: str = Field("", max_length=160)
    team_size: str = Field("", max_length=40)
    interests: list[str] = Field(default_factory=list, max_length=12)
    message: str = Field("", max_length=2000)


@pricingAPI.post("/inquiries", status_code=201)
@limiter.limit("6/minute")
def inquiry(request: Request, body: InquiryIn):
    uid = None
    auth = request.headers.get("authorization", "")
    if auth.lower().startswith("bearer "):
        try:
            from app.core.jwt_utilities import verify_token

            uid = str((verify_token(auth.split(" ", 1)[1]) or {}).get("uid") or "") or None
        except Exception:  # noqa: BLE001 — an expired token just means an anonymous request
            uid = None
    row = service.create_inquiry({**body.model_dump(), "interests": [i[:60] for i in body.interests]}, uid)
    return {"id": row.id, "kind": row.kind, "plan": row.plan_id, "status": row.status}


@pricingAPI.get("/me")
def me(user: CurrentUser):
    return service.entitlements(_uid(user))


@pricingAPI.get("/me/ledger")
def my_ledger(user: CurrentUser, limit: int = 50):
    return {"items": service.ledger(_uid(user), max(1, min(limit, 200)))}


def install(app: FastAPI) -> None:
    from app.billing import models as _billing_tables  # noqa: F401 — aliased: `import app.…` would shadow the app argument

    @app.exception_handler(service.BillingError)
    async def _billing_error(request: Request, exc: service.BillingError):
        return JSONResponse({"error": {"code": exc.code, "message": exc.message}}, status_code=exc.status)

    app.include_router(pricingAPI)
    try:
        from sqlmodel import SQLModel

        from app.models import engine

        SQLModel.metadata.create_all(engine)  # billing_* / pricing_inquiries on existing databases
    except Exception:  # noqa: BLE001 — billing tables must never stop the API from starting
        import logging

        logging.getLogger("aakaario.billing").exception("billing tables not created")


_ = Optional
