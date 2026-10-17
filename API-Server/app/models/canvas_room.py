# app/models/canvas_room.py
# Server-persisted Canvas.io state, keyed by a client-generated project id.
#
# Everything else in a project (prompt, Blueprint.io plan, stage) still lives
# only in the browser's sessionStorage — out of scope here. This table holds
# just enough (elements/pages/zoom) for a second collaborator opening a share
# link to load the same canvas, and is the source the presence WebSocket in
# app/api/canvas_sync.py broadcasts from and writes back to.

from datetime import datetime, timezone

from sqlmodel import Field, SQLModel, Column, JSON


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class CanvasRoom(SQLModel, table=True):
    id: str = Field(primary_key=True)
    name: str = "Untitled"
    payload: dict = Field(default_factory=dict, sa_column=Column(JSON))
    updated_at: datetime = Field(default_factory=utcnow)
