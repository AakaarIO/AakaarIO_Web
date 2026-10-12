# app/models/canvas_room.py
# Server-persisted Canvas.io state, keyed by a client-generated project id.
#
# Everything else in a project (prompt, Blueprint.io plan, stage) still lives
# only in the browser's sessionStorage — out of scope here. This table holds
# just enough (elements/pages/zoom) for a second collaborator opening a share
# link to load the same canvas, and is the source the presence WebSocket in
# app/api/canvas_sync.py broadcasts from and writes back to.
#
# Access: the account that first opened the room owns it. Anyone else needs
# the room's share_token (carried in the share link) and a signed-in account.

import secrets
from datetime import datetime, timezone
from typing import Optional

from sqlmodel import JSON, Column, Field, SQLModel


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_share_token() -> str:
    return secrets.token_urlsafe(24)


class CanvasRoom(SQLModel, table=True):
    id: str = Field(primary_key=True, max_length=64)
    name: str = "Untitled"
    payload: dict = Field(default_factory=dict, sa_column=Column(JSON))
    owner_uid: Optional[str] = Field(default=None, index=True, max_length=36)
    share_token: str = Field(default_factory=new_share_token, max_length=64)
    updated_at: datetime = Field(default_factory=utcnow)
