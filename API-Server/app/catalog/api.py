# app/catalog/api.py — /api/v1/app/catalog
#
#   GET  /templates · /templates/{id}          browse (public)
#   GET  /assets · /assets/{id}                browse (public; detail has the source)
#   GET  /facets                               the filter vocabularies
#   GET  /favorites · POST /favorites · DELETE /favorites/{kind}/{id}   (signed in)
#   POST /events {kind, id, action}            usage — view / use / copy / add / canvas (signed in)
#   GET  /recent?kind=template|asset           your recently viewed / used (signed in)

from __future__ import annotations

from typing import Literal, Optional

from fastapi import APIRouter, FastAPI, Query, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.core.config import limiter
from app.core.deps import CurrentUser

from . import service

catalogAPI = APIRouter(prefix="/api/v1/app/catalog", tags=["Templates & Gallery catalog"])


def _uid(user) -> str:
    return str(user.get("uid") if isinstance(user, dict) else getattr(user, "uid", ""))


def _list(kind, q, category, style, framework, tier, device, collection, asset_kind, sort, page, page_size, full=False, ids=""):
    wanted = [i for i in ids.split(",") if i][:60] if ids else None
    return service.search(kind, q=q, category=category, style=style, framework=framework, tier=tier, device=device, collection=collection,
                          asset_kind=asset_kind, sort=sort, page=page, page_size=page_size, full=full, ids=wanted)


@catalogAPI.get("/templates")
@limiter.limit("120/minute")
def templates(request: Request, q: str = Query("", max_length=120), category: str = "", style: str = "", framework: str = "", tier: str = "",
              device: str = "", sort: str = "recommended", page: int = Query(1, ge=1, le=1000), page_size: int = Query(24, ge=1, le=60)):
    return _list("template", q, category, style, framework, tier, device, "", "", sort, page, page_size)


@catalogAPI.get("/templates/{item_id}")
def template(item_id: str):
    return service.get("template", item_id)


@catalogAPI.get("/assets")
@limiter.limit("120/minute")
def assets(request: Request, q: str = Query("", max_length=120), category: str = "", style: str = "", framework: str = "", tier: str = "",
           device: str = "", collection: str = "", kind: str = "", sort: str = "recommended", page: int = Query(1, ge=1, le=1000), page_size: int = Query(24, ge=1, le=60),
           source: bool = False, ids: str = Query("", max_length=4000)):
    # source=1 adds each asset's code, so a page of cards can preview without one request per card;
    # ids=a,b,c limits the list to those assets (your saved ones)
    return _list("asset", q, category, style, framework, tier, device, collection, kind, sort, page, page_size, full=source, ids=ids)


@catalogAPI.get("/assets/{item_id}")
def asset(item_id: str):
    return service.get("asset", item_id)


@catalogAPI.get("/facets")
def facets():
    from .seed_assets import ASSET_CATEGORIES
    from .seed_templates import CATEGORIES, STYLES

    return {"template_categories": CATEGORIES, "template_styles": STYLES, "asset_categories": ASSET_CATEGORIES, "sorts": list(service.SORTS)}


class FavIn(BaseModel):
    kind: Literal["template", "asset"]
    id: str = Field(min_length=1, max_length=80)
    collection: str = Field(default="", max_length=60)


@catalogAPI.get("/favorites")
def favorites(user: CurrentUser):
    return service.favorites(_uid(user))


@catalogAPI.post("/favorites")
def save(body: FavIn, user: CurrentUser):
    return service.save(_uid(user), body.kind, body.id, body.collection)


@catalogAPI.delete("/favorites/{kind}/{item_id}")
def unsave(kind: Literal["template", "asset"], item_id: str, user: CurrentUser):
    return service.unsave(_uid(user), kind, item_id)


class EventIn(BaseModel):
    kind: Literal["template", "asset"]
    id: str = Field(min_length=1, max_length=80)
    action: Literal["view", "use", "copy", "add", "canvas"]


@catalogAPI.post("/events")
@limiter.limit("120/minute")
def event(request: Request, body: EventIn, user: CurrentUser):
    return service.record(_uid(user), body.kind, body.id, body.action)


@catalogAPI.get("/recent")
def recent(user: CurrentUser, kind: Literal["template", "asset"] = "template", limit: int = Query(12, ge=1, le=50)):
    return {"items": service.recent(_uid(user), kind, limit)}


def install(app: FastAPI, seed: bool = True) -> None:
    from app.catalog import models as _catalog_tables  # noqa: F401 — aliased: `import app.…` would shadow the app argument

    @app.exception_handler(service.CatalogError)
    async def _catalog_error(request: Request, exc: service.CatalogError):
        return JSONResponse({"error": {"code": exc.code, "message": exc.message}}, status_code=exc.status)

    app.include_router(catalogAPI)
    if seed:
        try:
            from sqlmodel import SQLModel

            from app.models import engine

            SQLModel.metadata.create_all(engine)  # catalog_* tables on existing databases
            service.seed()
        except Exception:  # noqa: BLE001 — the catalog must never stop the API from starting
            import logging

            logging.getLogger("aakaario.catalog").exception("catalog seed failed")


_ = Optional
