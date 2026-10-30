# app/catalog/models.py
#
# The Templates & Gallery catalog. Two separate things:
#
#   CatalogTemplate  a complete starting point for an app or website
#                    (Templates page → "Use Template" starts a Build project)
#   CatalogAsset     one reusable piece: a component, an iOS-style screen, a
#                    canvas section, an illustration, an icon set… (Gallery)
#
#   CatalogFavorite  a user's saved item, optionally in a named collection
#   CatalogEvent     usage: view / use / copy / add / canvas — the ONLY source
#                    of "popular" (no invented ratings or counts)
#
# Seeded from code (seed.py, the component files in assets/) and upserted on
# start-up by version, so the catalog is reproducible and reviewable in git.
# Previews are rendered from the stored source in an isolated iframe, so no
# large images live in the database.

from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import JSON, Column, Text
from sqlmodel import Field, SQLModel, UniqueConstraint


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class CatalogTemplate(SQLModel, table=True):
    __tablename__ = "catalog_templates"

    id: str = Field(primary_key=True)                 # stable slug
    name: str
    category: str = Field(index=True)
    style: str = Field(default="", index=True)
    tier: str = Field(default="free", index=True)       # free | premium (no paid tier exists yet)
    description: str = ""
    frameworks: list = Field(default_factory=list, sa_column=Column(JSON))
    responsive: list = Field(default_factory=list, sa_column=Column(JSON))   # desktop / tablet / mobile
    features: list = Field(default_factory=list, sa_column=Column(JSON))
    pages: list = Field(default_factory=list, sa_column=Column(JSON))
    tags: list = Field(default_factory=list, sa_column=Column(JSON))
    prompt: str = Field(default="", sa_column=Column(Text))   # what Build starts from
    mode: str = "fullstack"                              # Build mode: fullstack | frontend
    preview: dict = Field(default_factory=dict, sa_column=Column(JSON))   # thumbnail recipe {kind, tone}
    badge: Optional[str] = None                          # editorial: Featured / New / Starter
    license: str = "AakaarIO original"
    version: int = 1
    published: bool = True
    added_at: datetime = Field(default_factory=utcnow, index=True)
    updated_at: datetime = Field(default_factory=utcnow)


class CatalogAsset(SQLModel, table=True):
    __tablename__ = "catalog_assets"

    id: str = Field(primary_key=True)
    name: str
    kind: str = Field(index=True)          # component | screen | section | visual
    category: str = Field(index=True)      # iOS UI, Components, Navigation, …
    collection: str = Field(default="", index=True)   # ios | components | funky | visual | canvas
    style: str = Field(default="", index=True)
    tier: str = Field(default="free", index=True)
    description: str = ""
    tags: list = Field(default_factory=list, sa_column=Column(JSON))
    devices: list = Field(default_factory=list, sa_column=Column(JSON))      # desktop / tablet / mobile
    frameworks: list = Field(default_factory=list, sa_column=Column(JSON))
    dependencies: list = Field(default_factory=list, sa_column=Column(JSON))  # npm packages the code needs
    source: str = Field(default="", sa_column=Column(Text))   # component code (JSX) or SVG markup
    source_lang: str = ""                  # jsx | svg | "" (none)
    file_name: str = ""                    # suggested path when added to a project
    canvas_key: str = ""                   # editor section template key (Open in canvas)
    docs: str = Field(default="", sa_column=Column(Text))     # usage notes
    license: str = "AakaarIO original"
    attribution: str = ""                  # required credit, when not original
    version: int = 1
    published: bool = True
    added_at: datetime = Field(default_factory=utcnow, index=True)
    updated_at: datetime = Field(default_factory=utcnow)


class CatalogFavorite(SQLModel, table=True):
    __tablename__ = "catalog_favorites"
    __table_args__ = (UniqueConstraint("user_id", "kind", "item_id", name="uq_catalog_fav"),)

    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: str = Field(index=True)
    kind: str                              # template | asset
    item_id: str
    collection: str = ""                   # optional named collection
    created_at: datetime = Field(default_factory=utcnow)


class CatalogEvent(SQLModel, table=True):
    __tablename__ = "catalog_events"

    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: str = Field(index=True)
    kind: str = Field(index=True)          # template | asset
    item_id: str = Field(index=True)
    action: str = Field(index=True)        # view | use | copy | add | canvas
    at: datetime = Field(default_factory=utcnow, index=True)
