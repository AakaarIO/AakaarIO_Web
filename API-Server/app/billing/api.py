# app/billing/api.py — /api/v1/app/pricing
#
#   GET  /book?currency=INR|USD&interval=month|year   the price book, prices resolved (public)
#   GET  /quote/{plan}?currency=&interval=            one plan's price (public)
#   POST /inquiries                                   request access · Builder waitlist · sales quote (public, rate-limited)
#   GET  /me                                          your plan, entitlements and credit balance (signed in)
#   GET  /me/ledger                                   your recent credit events (signed in)
#
# Add-ons & extra credits (signed in; prices and rules are enforced server-side — see checkout.py)
#   GET  /addons/status                               your plan, held add-ons, apps, payments on/off, top-up rate
#   POST /checkout/preview                            validate and price a cart (subtotal, GST, total)
#   POST /checkout/orders                             open a payment order for add-ons
#   POST /checkout/credits/preview · /checkout/credits  the same for extra AI credits
#   POST /checkout/plan/preview · /checkout/plan        the same for a month of Starter or Pro
#   GET  /orion · POST /checkout/orion                  ORION on its own: your options, and an order for a month or year
#   POST /checkout/verify                             confirm a Checkout.js payment (signature + provider fetch)
#   POST /webhooks/razorpay                           provider callback (HMAC-verified, de-duplicated, public)
#   GET  /me/addons · /me/orders · /me/usage · /me/billing-events
#   POST /me/addons/{id}/cancel · /resume · /renew · /quantity

from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, EmailStr, Field

from app.core.config import limiter
from app.core.deps import CurrentUser

from . import checkout, pricing, service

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
    kind: Literal["request_access", "waitlist", "sales", "addon_quote", "addon_request"]
    plan_id: str = Field("", max_length=32)  # add-on kinds name their add-ons in `interests`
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


# ── add-ons & extra credits ───────────────────────────────────────────────
class LineIn(BaseModel):
    addon_id: str = Field(max_length=32)
    quantity: int = Field(1, ge=1, le=1000)
    app_ids: list[str] = Field(default_factory=list, max_length=200)


class CartIn(BaseModel):
    items: list[LineIn] = Field(min_length=1, max_length=20)


class CreditsIn(BaseModel):
    credits: int = Field(ge=1, le=10_000_000)


class VerifyIn(BaseModel):
    order_id: int
    razorpay_order_id: str = Field(pattern=r"^order_[A-Za-z0-9]{6,40}$")
    razorpay_payment_id: str = Field(pattern=r"^pay_[A-Za-z0-9]{6,40}$")
    razorpay_signature: str = Field(pattern=r"^[0-9a-f]{64}$")  # hex HMAC-SHA256


class PlanIn(BaseModel):
    plan_id: str = Field(pattern=r"^[a-z_]{2,32}$")
    interval: Literal["month", "year"] = "month"


class OrionIn(BaseModel):
    plan_id: Literal["orion_basic", "orion_pro"]
    interval: Literal["month", "year"]


class QuantityIn(BaseModel):
    quantity: int = Field(ge=1, le=1000)


def _items(body: CartIn) -> list[dict]:
    return [x.model_dump() for x in body.items]


@pricingAPI.get("/addons/status")
def addon_status(user: CurrentUser):
    return checkout.status(_uid(user))


@pricingAPI.post("/checkout/preview")
@limiter.limit("60/minute")
def cart_preview(request: Request, body: CartIn, user: CurrentUser):
    return checkout.preview(_uid(user), _items(body))


@pricingAPI.post("/checkout/orders", status_code=201)
@limiter.limit("10/minute")
def cart_order(request: Request, body: CartIn, user: CurrentUser):
    return checkout.create_addon_order(_uid(user), _items(body))


@pricingAPI.post("/checkout/credits/preview")
@limiter.limit("60/minute")
def credits_preview(request: Request, body: CreditsIn, user: CurrentUser):
    return checkout.credits_preview(_uid(user), body.credits)


@pricingAPI.post("/checkout/credits", status_code=201)
@limiter.limit("10/minute")
def credits_order(request: Request, body: CreditsIn, user: CurrentUser):
    return checkout.create_credit_order(_uid(user), body.credits)


@pricingAPI.post("/checkout/plan/preview")
@limiter.limit("60/minute")
def plan_preview(request: Request, body: PlanIn, user: CurrentUser):
    return checkout.plan_preview(_uid(user), body.plan_id, body.interval)


@pricingAPI.post("/checkout/plan", status_code=201)
@limiter.limit("10/minute")
def plan_order(request: Request, body: PlanIn, user: CurrentUser):
    return checkout.create_plan_order(_uid(user), body.plan_id, body.interval)


@pricingAPI.get("/orion")
def orion_offers(user: CurrentUser):
    return checkout.orion_offers(_uid(user))


@pricingAPI.post("/checkout/orion", status_code=201)
@limiter.limit("10/minute")
def orion_order(request: Request, body: OrionIn, user: CurrentUser):
    return checkout.create_orion_order(_uid(user), body.plan_id, body.interval)


@pricingAPI.post("/checkout/verify")
@limiter.limit("30/minute")
def verify_payment(request: Request, body: VerifyIn, user: CurrentUser):
    return checkout.verify(_uid(user), body.order_id, body.razorpay_order_id, body.razorpay_payment_id, body.razorpay_signature)


@pricingAPI.post("/checkout/reconcile")
@limiter.limit("20/minute")
def reconcile_payments(request: Request, user: CurrentUser):
    """Apply any payment Razorpay took for an order we still show as open."""
    return {"settled": checkout.reconcile(_uid(user))}


WEBHOOK_MAX_BYTES = 256_000  # Razorpay events are a few KB


@pricingAPI.post("/webhooks/razorpay")
async def razorpay_webhook(request: Request):
    body = await request.body()
    if len(body) > WEBHOOK_MAX_BYTES:
        raise service.BillingError("TOO_LARGE", "Webhook body too large.", 413)
    return checkout.webhook(body, request.headers.get("x-razorpay-signature", ""), request.headers.get("x-razorpay-event-id", ""))


@pricingAPI.get("/me/addons")
def my_addons(user: CurrentUser):
    return checkout.my_addons(_uid(user))


@pricingAPI.get("/me/orders")
def my_orders(user: CurrentUser, limit: int = 50):
    return {"items": checkout.my_orders(_uid(user), max(1, min(limit, 200)))}


@pricingAPI.get("/me/usage")
def my_usage(user: CurrentUser):
    return {"items": checkout.usage(_uid(user))}


@pricingAPI.get("/me/billing-events")
def my_events(user: CurrentUser, limit: int = 100):
    return {"items": checkout.my_events(_uid(user), max(1, min(limit, 500)))}


@pricingAPI.post("/me/addons/{sub_id}/cancel")
def cancel_addon(sub_id: int, user: CurrentUser):
    return checkout.cancel(_uid(user), sub_id)


@pricingAPI.post("/me/addons/{sub_id}/resume")
def resume_addon(sub_id: int, user: CurrentUser):
    return checkout.resume(_uid(user), sub_id)


@pricingAPI.post("/me/addons/{sub_id}/quantity")
def addon_quantity(sub_id: int, body: QuantityIn, user: CurrentUser):
    return checkout.change_quantity(_uid(user), sub_id, body.quantity)


@pricingAPI.post("/me/addons/{sub_id}/renew", status_code=201)
@limiter.limit("10/minute")
def renew_addon(request: Request, sub_id: int, user: CurrentUser):
    return checkout.create_renewal_order(_uid(user), sub_id)


def install(app: FastAPI) -> None:
    from app.billing import models as _billing_tables  # noqa: F401 — aliased: `import app.…` would shadow the app argument

    @app.exception_handler(service.BillingError)
    async def _billing_error(request: Request, exc: service.BillingError):
        return JSONResponse({"error": {"code": exc.code, "message": exc.message}}, status_code=exc.status)

    app.include_router(pricingAPI)  # billing_* tables come from the migrations (app/core/migrate.py)


_ = Optional
