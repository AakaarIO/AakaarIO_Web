"""Templates & Gallery catalog: seeding, search, facets, pagination, favorites, usage."""
from __future__ import annotations

from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from slowapi.errors import RateLimitExceeded
from sqlmodel import SQLModel, create_engine

from app.catalog import models as catalog_models  # noqa: F401
from app.catalog import service
from app.catalog.api import install
from app.catalog.assets import SOURCES
from app.catalog.seed_assets import ASSETS
from app.catalog.seed_templates import CATEGORIES, TEMPLATES
from app.core.config import limiter, rate_limit_handler
from app.core.jwt_utilities import generate_token

C = "/api/v1/app/catalog"


@pytest.fixture
def c(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{tmp_path / 'c.db'}", connect_args={"check_same_thread": False})
    SQLModel.metadata.create_all(engine)
    monkeypatch.setattr(service, "engine", engine)  # never the real database
    limiter.reset()
    app = FastAPI()
    app.state.limiter = limiter
    app.add_exception_handler(RateLimitExceeded, rate_limit_handler)
    install(app, seed=False)
    service.seed()
    client = TestClient(app)
    client.users = {n: {"Authorization": "Bearer " + generate_token({"uid": str(uuid4()), "email": f"{n}@example.com"})} for n in ("ann", "ben")}
    yield client
    engine.dispose()


class TestSeed:
    def test_seed_is_idempotent_and_complete(self, c):
        assert service.seed() == {"added": 0, "updated": 0}
        r = c.get(f"{C}/templates?page_size=60").json()
        assert r["total"] == len(TEMPLATES) == r["catalog_size"]  # real record counts
        assert set(r["facets"]["category"]) == set(CATEGORIES)  # every category has templates
        a = c.get(f"{C}/assets?page_size=60").json()
        assert a["catalog_size"] == len(ASSETS)

    def test_canvas_keys_exist_in_the_editor(self):
        from pathlib import Path
        editor = Path(__file__).resolve().parents[2] / "UI-Server" / "app" / "editor" / "_lib" / "templates.js"
        if not editor.exists():
            pytest.skip("UI-Server not checked out next to API-Server")
        src = editor.read_text(encoding="utf-8")
        for meta in ASSETS:
            if meta["kind"] == "section":
                assert f"section('{meta['canvas_key'][4:]}'" in src, meta["canvas_key"]

    def test_every_component_has_source_and_sections_have_canvas_keys(self, c):
        for meta in ASSETS:
            d = c.get(f"{C}/assets/{meta['id']}").json()
            if meta["kind"] == "section":
                assert d["canvas_key"].startswith("tpl-") and "canvas" in d["actions"] and "copy" not in d["actions"]
            else:
                assert d["source"] == SOURCES[meta["id"]] and d["source_lang"] in ("jsx", "svg")
                if meta["kind"] in ("component", "screen"):
                    assert {"copy", "add", "docs"} <= set(d["actions"]) and "export default function" in d["source"]
                else:
                    assert "download" in d["actions"] and "add" not in d["actions"]


class TestSearch:
    def test_search_filters_sort_and_pagination(self, c):
        r = c.get(f"{C}/templates", params={"q": "kanban"}).json()
        assert r["total"] >= 2 and all("kanban" in (" ".join([i["name"], i["description"], *i["features"], *i["tags"]])).lower() or i["id"] for i in r["items"])
        ios = c.get(f"{C}/templates", params={"category": "iOS-Inspired Apps"}).json()
        assert ios["total"] == 3 and all(i["category"] == "iOS-Inspired Apps" for i in ios["items"])
        assert ios["facets"]["category"]["SaaS Applications"] >= 1  # other categories stay countable
        mobile = c.get(f"{C}/templates", params={"device": "mobile", "framework": "React"}).json()
        assert all("mobile" in i["responsive"] and "React" in i["frameworks"] for i in mobile["items"])
        assert c.get(f"{C}/templates", params={"tier": "premium"}).json()["total"] == 0  # no paid tier exists — none claimed
        p1 = c.get(f"{C}/templates", params={"page_size": 10, "sort": "name"}).json()
        p2 = c.get(f"{C}/templates", params={"page_size": 10, "sort": "name", "page": 2}).json()
        assert p1["pages"] == -(-len(TEMPLATES) // 10) and {i["id"] for i in p1["items"]}.isdisjoint({i["id"] for i in p2["items"]})
        assert [i["name"] for i in p1["items"]] == sorted([i["name"] for i in p1["items"]], key=str.lower)
        newest = c.get(f"{C}/templates", params={"sort": "newest", "page_size": 3}).json()["items"]
        assert newest[0]["added_at"] >= newest[1]["added_at"] >= newest[2]["added_at"]
        assert c.get(f"{C}/templates", params={"sort": "bogus"}).status_code == 400

    def test_asset_collections_and_devices(self, c):
        ios = c.get(f"{C}/assets", params={"collection": "ios", "page_size": 60}).json()
        assert ios["total"] == 13 and all(i["collection"] == "ios" for i in ios["items"])
        funky = c.get(f"{C}/assets", params={"category": "Funky"}).json()
        assert funky["total"] >= 5
        sections = c.get(f"{C}/assets", params={"kind": "section", "page_size": 60}).json()
        assert sections["total"] == 8 and all(i["asset_kind"] == "section" for i in sections["items"])
        phone = c.get(f"{C}/assets", params={"device": "mobile", "page_size": 60}).json()
        assert all("mobile" in i["devices"] for i in phone["items"])
        assert "source" not in ios["items"][0]  # list stays light; the source comes with the detail
        with_src = c.get(f"{C}/assets", params={"collection": "ios", "source": 1, "page_size": 2}).json()["items"]
        assert all(i["source"] == SOURCES[i["id"]] for i in with_src)
        picked = c.get(f"{C}/assets", params={"ids": "ios-weather,marquee,nope"}).json()
        assert {i["id"] for i in picked["items"]} == {"ios-weather", "marquee"}


class TestFavoritesAndUsage:
    def test_favorites_need_sign_in_and_are_per_user(self, c):
        assert c.post(f"{C}/favorites", json={"kind": "template", "id": "lms"}).status_code == 401
        r = c.post(f"{C}/favorites", json={"kind": "template", "id": "lms", "collection": "Ideas"}, headers=c.users["ann"]).json()
        assert r["items"][0]["id"] == "lms" and r["collections"] == ["Ideas"]
        assert c.post(f"{C}/favorites", json={"kind": "asset", "id": "nope"}, headers=c.users["ann"]).status_code == 404
        assert c.get(f"{C}/favorites", headers=c.users["ben"]).json()["items"] == []
        assert c.delete(f"{C}/favorites/template/lms", headers=c.users["ann"]).json()["items"] == []

    def test_popular_comes_only_from_real_use(self, c):
        before = c.get(f"{C}/templates", params={"sort": "popular", "page_size": 60}).json()["items"]
        assert all(i["uses"] == 0 for i in before)  # nothing invented
        for who in ("ann", "ben"):
            assert c.post(f"{C}/events", json={"kind": "template", "id": "blog", "action": "use"}, headers=c.users[who]).json()["recorded"]
        c.post(f"{C}/events", json={"kind": "template", "id": "lms", "action": "use"}, headers=c.users["ann"])
        top = c.get(f"{C}/templates", params={"sort": "popular", "page_size": 2}).json()["items"]
        assert [(i["id"], i["uses"]) for i in top] == [("blog", 2), ("lms", 1)]
        assert c.post(f"{C}/events", json={"kind": "template", "id": "blog", "action": "rate"}, headers=c.users["ann"]).status_code == 422

    def test_recently_viewed_dedupes_and_orders(self, c):
        for item in ("lms", "blog", "lms"):
            c.post(f"{C}/events", json={"kind": "template", "id": item, "action": "view"}, headers=c.users["ann"])
        rec = c.get(f"{C}/recent?kind=template", headers=c.users["ann"]).json()["items"]
        assert [r["id"] for r in rec] == ["blog", "lms"]  # the repeat view within 10 min isn't double-counted
