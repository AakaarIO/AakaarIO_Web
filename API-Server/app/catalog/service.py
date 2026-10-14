# app/catalog/service.py — seeding, search, facets, favorites, usage.
#
# Search is done in Python over the published rows: the catalog is a few
# hundred records, so this stays fast and identical on SQLite and Postgres.
# Counts and facets always come from the actual records — nothing hardcoded.
# "popular" is computed from real `use` events only; an item nobody has used
# has popularity 0 and the UI shows no count for it.

from __future__ import annotations

from collections import Counter
from datetime import timedelta
from typing import Optional

from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from app.models import engine

from .models import CatalogAsset, CatalogEvent, CatalogFavorite, CatalogTemplate, utcnow

SEED_VERSION = 1
KINDS = {"template": CatalogTemplate, "asset": CatalogAsset}
ACTIONS = {"view", "use", "copy", "add", "canvas"}
SORTS = ("recommended", "newest", "popular", "name")
MAX_PAGE = 60


class CatalogError(Exception):
    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


def session() -> Session:
    return Session(engine, expire_on_commit=False)


# ── seeding ──────────────────────────────────────────────────────────────────
def seed() -> dict:
    """Upsert the catalog from code. Idempotent; bumps rows whose content changed."""
    from .assets import SOURCES
    from .seed_assets import ASSETS
    from .seed_templates import TEMPLATES

    now = utcnow()
    added = updated = 0
    with session() as s:
        for t in TEMPLATES:
            fields = {k: t[k] for k in ("name", "category", "style", "description", "features", "pages", "prompt", "preview", "badge", "frameworks", "mode", "responsive", "tags")}
            row = s.get(CatalogTemplate, t["id"])
            if row is None:
                s.add(CatalogTemplate(id=t["id"], added_at=now - timedelta(days=t["age_days"]), **fields))
                added += 1
            elif any(getattr(row, k) != v for k, v in fields.items()):
                for k, v in fields.items():
                    setattr(row, k, v)
                row.version += 1
                row.updated_at = now
                s.add(row)
                updated += 1
        for a in ASSETS:
            src = SOURCES.get(a["id"], "")
            lang = "" if a["kind"] == "section" else ("svg" if src.lstrip().startswith("<svg") else "jsx")
            fields = {k: a[k] for k in ("name", "kind", "category", "collection", "style", "description", "tags", "devices", "frameworks", "dependencies", "file_name", "docs", "canvas_key")}
            fields.update(source=src, source_lang=lang)
            row = s.get(CatalogAsset, a["id"])
            if row is None:
                s.add(CatalogAsset(id=a["id"], added_at=now - timedelta(days=a["age_days"]), **fields))
                added += 1
            elif any(getattr(row, k) != v for k, v in fields.items()):
                for k, v in fields.items():
                    setattr(row, k, v)
                row.version += 1
                row.updated_at = now
                s.add(row)
                updated += 1
        s.commit()
    return {"added": added, "updated": updated}


# ── listing ──────────────────────────────────────────────────────────────────
def _popularity(s: Session, kind: str) -> Counter:
    rows = s.exec(select(CatalogEvent.item_id).where(CatalogEvent.kind == kind, CatalogEvent.action.in_(("use", "add", "copy", "canvas")))).all()  # type: ignore[attr-defined]
    return Counter(rows)


def _haystack(row) -> str:
    parts = [row.name, row.description, row.category, row.style, " ".join(row.tags or []), " ".join(row.frameworks or [])]
    if isinstance(row, CatalogTemplate):
        parts += [" ".join(row.features or []), " ".join(row.pages or []), row.prompt]
    else:
        parts += [row.collection, row.kind]
    return " ".join(p for p in parts if p).lower()


def _public(row, pop: int, *, full: bool = False) -> dict:
    if isinstance(row, CatalogTemplate):
        out = {"id": row.id, "kind": "template", "name": row.name, "category": row.category, "style": row.style, "tier": row.tier, "description": row.description,
               "frameworks": row.frameworks, "responsive": row.responsive, "features": row.features, "pages": row.pages, "tags": row.tags, "preview": row.preview,
               "badge": row.badge, "license": row.license, "version": row.version, "mode": row.mode, "added_at": row.added_at.isoformat(), "uses": pop,
               "prompt": row.prompt}  # short — the list carries it so Customise / Use Template need no extra call
        return out
    out = {"id": row.id, "kind": "asset", "asset_kind": row.kind, "name": row.name, "category": row.category, "collection": row.collection, "style": row.style,
           "tier": row.tier, "description": row.description, "tags": row.tags, "devices": row.devices, "frameworks": row.frameworks, "dependencies": row.dependencies,
           "source_lang": row.source_lang, "file_name": row.file_name, "canvas_key": row.canvas_key, "license": row.license, "attribution": row.attribution,
           "version": row.version, "added_at": row.added_at.isoformat(), "uses": pop,
           "actions": actions_for(row)}
    if full:
        out.update(source=row.source, docs=row.docs)
    return out


def actions_for(row: CatalogAsset) -> list:
    """Only the actions this asset really supports."""
    acts = ["preview", "save"]
    if row.kind in ("component", "screen") and row.source:
        acts += ["copy", "add", "docs"]
    elif row.kind == "visual" and row.source:
        acts += ["copy", "download"]
    elif row.kind == "section" and row.canvas_key:
        acts += ["canvas"]
    return acts


def search(kind: str, *, q: str = "", category: str = "", style: str = "", framework: str = "", tier: str = "", device: str = "", collection: str = "",
           asset_kind: str = "", sort: str = "recommended", page: int = 1, page_size: int = 24, ids: Optional[list] = None, full: bool = False) -> dict:
    model = KINDS.get(kind)
    if model is None:
        raise CatalogError("INVALID", "kind must be template or asset.")
    if sort not in SORTS:
        raise CatalogError("INVALID", f"sort must be one of {', '.join(SORTS)}.")
    page_size = max(1, min(int(page_size), MAX_PAGE))
    page = max(1, int(page))
    with session() as s:
        rows = list(s.exec(select(model).where(model.published == True)).all())  # noqa: E712
        pop = _popularity(s, kind)
    words = [w for w in (q or "").lower().split() if w]

    def match(r) -> bool:
        if ids is not None and r.id not in ids:
            return False
        if words:
            hay = _haystack(r)
            if not all(w in hay for w in words):
                return False
        if category and r.category != category:
            return False
        if style and r.style != style:
            return False
        if framework and framework not in (r.frameworks or []):
            return False
        if tier and r.tier != tier:
            return False
        if device:
            devs = r.responsive if isinstance(r, CatalogTemplate) else r.devices
            if device not in (devs or []):
                return False
        if collection and getattr(r, "collection", "") != collection:
            return False
        if asset_kind and getattr(r, "kind", "") != asset_kind:
            return False
        return True

    hits = [r for r in rows if match(r)]
    if sort == "newest":
        hits.sort(key=lambda r: r.added_at, reverse=True)
    elif sort == "name":
        hits.sort(key=lambda r: r.name.lower())
    elif sort == "popular":
        hits.sort(key=lambda r: (pop[r.id], r.added_at), reverse=True)
    else:  # recommended: editorial badge first, then real usage, then newest
        rank = {"Featured": 3, "New": 2, "Starter": 1}
        hits.sort(key=lambda r: (rank.get(getattr(r, "badge", None) or "", 0), pop[r.id], r.added_at), reverse=True)

    # facets from the records matching everything except the facet itself
    def facet(attr: str, multi: bool = False) -> dict:
        c = Counter()
        for r in rows:
            if not _matches_except(r, attr, match_args):
                continue
            vals = getattr(r, attr, None) or ([] if multi else "")
            for v in (vals if multi else [vals]):
                if v:
                    c[v] += 1
        return dict(sorted(c.items()))

    match_args = {"words": words, "category": category, "style": style, "framework": framework, "tier": tier, "device": device, "collection": collection, "asset_kind": asset_kind, "ids": ids}
    total = len(hits)
    start = (page - 1) * page_size
    return {
        "items": [_public(r, pop[r.id], full=full) for r in hits[start:start + page_size]],
        "total": total, "page": page, "page_size": page_size, "pages": max(1, -(-total // page_size)),
        "catalog_size": len(rows),
        "facets": {
            "category": facet("category"), "style": facet("style"), "tier": facet("tier"),
            "framework": facet("frameworks", multi=True),
            **({"collection": facet("collection"), "device": facet("devices", multi=True)} if kind == "asset" else {"device": facet("responsive", multi=True)}),
        },
    }


def _matches_except(r, attr: str, a: dict) -> bool:
    """Does r match every active filter except the one this facet is about?"""
    skip = {"category": "category", "style": "style", "tier": "tier", "frameworks": "framework", "collection": "collection", "devices": "device", "responsive": "device"}[attr]
    if a["ids"] is not None and r.id not in a["ids"]:
        return False
    if a["words"]:
        hay = _haystack(r)
        if not all(w in hay for w in a["words"]):
            return False
    checks = {
        "category": lambda: not a["category"] or r.category == a["category"],
        "style": lambda: not a["style"] or r.style == a["style"],
        "framework": lambda: not a["framework"] or a["framework"] in (r.frameworks or []),
        "tier": lambda: not a["tier"] or r.tier == a["tier"],
        "device": lambda: not a["device"] or a["device"] in ((r.responsive if isinstance(r, CatalogTemplate) else r.devices) or []),
        "collection": lambda: not a["collection"] or getattr(r, "collection", "") == a["collection"],
        "asset_kind": lambda: not a["asset_kind"] or getattr(r, "kind", "") == a["asset_kind"],
    }
    return all(fn() for name, fn in checks.items() if name != skip)


def get(kind: str, item_id: str) -> dict:
    model = KINDS.get(kind)
    with session() as s:
        row = s.get(model, item_id) if model else None
        if not row or not row.published:
            raise CatalogError("NOT_FOUND", "Not found.", 404)
        pop = _popularity(s, kind)[item_id]
    return _public(row, pop, full=True)


# ── favorites & usage ────────────────────────────────────────────────────────
def _exists(kind: str, item_id: str) -> None:
    model = KINDS.get(kind)
    with session() as s:
        if not model or not s.get(model, item_id):
            raise CatalogError("NOT_FOUND", "Not found.", 404)


def favorites(user_id: str) -> dict:
    with session() as s:
        rows = s.exec(select(CatalogFavorite).where(CatalogFavorite.user_id == user_id).order_by(CatalogFavorite.created_at.desc())).all()  # type: ignore[attr-defined]
    return {"items": [{"kind": f.kind, "id": f.item_id, "collection": f.collection, "saved_at": f.created_at.isoformat()} for f in rows],
            "collections": sorted({f.collection for f in rows if f.collection})}


def save(user_id: str, kind: str, item_id: str, collection: str = "") -> dict:
    _exists(kind, item_id)
    collection = (collection or "").strip()[:60]
    with session() as s:
        row = s.exec(select(CatalogFavorite).where(CatalogFavorite.user_id == user_id, CatalogFavorite.kind == kind, CatalogFavorite.item_id == item_id)).first()
        if row:
            row.collection = collection or row.collection
        else:
            row = CatalogFavorite(user_id=user_id, kind=kind, item_id=item_id, collection=collection)
        s.add(row)
        try:
            s.commit()
        except IntegrityError:
            s.rollback()
    return favorites(user_id)


def unsave(user_id: str, kind: str, item_id: str) -> dict:
    with session() as s:
        row = s.exec(select(CatalogFavorite).where(CatalogFavorite.user_id == user_id, CatalogFavorite.kind == kind, CatalogFavorite.item_id == item_id)).first()
        if row:
            s.delete(row)
            s.commit()
    return favorites(user_id)


def record(user_id: str, kind: str, item_id: str, action: str) -> dict:
    if action not in ACTIONS:
        raise CatalogError("INVALID", f"action must be one of {', '.join(sorted(ACTIONS))}.")
    _exists(kind, item_id)
    with session() as s:
        # one view per user/item per 10 minutes, so refreshes don't inflate anything
        if action == "view":
            recent = s.exec(select(CatalogEvent).where(CatalogEvent.user_id == user_id, CatalogEvent.kind == kind, CatalogEvent.item_id == item_id,
                                                       CatalogEvent.action == "view", CatalogEvent.at >= utcnow() - timedelta(minutes=10))).first()
            if recent:
                return {"recorded": False}
        s.add(CatalogEvent(user_id=user_id, kind=kind, item_id=item_id, action=action))
        s.commit()
    return {"recorded": True}


def recent(user_id: str, kind: str, limit: int = 12) -> list:
    with session() as s:
        rows = s.exec(select(CatalogEvent).where(CatalogEvent.user_id == user_id, CatalogEvent.kind == kind).order_by(CatalogEvent.at.desc()).limit(200)).all()  # type: ignore[attr-defined]
    seen, out = set(), []
    for e in rows:
        if e.item_id in seen:
            continue
        seen.add(e.item_id)
        out.append({"id": e.item_id, "action": e.action, "at": e.at.isoformat()})
        if len(out) >= limit:
            break
    return out
