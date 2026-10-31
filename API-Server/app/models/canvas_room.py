# app/models/canvas_room.py
# Server-persisted Canvas.io state, keyed by a client-generated project id.
#
# Everything else in a project (prompt, Blueprint.io plan, stage) still lives
# only in the browser's sessionStorage — out of scope here. This table holds
# just enough (elements/pages/zoom) for a second collaborator opening a share
# link to load the same canvas, and is the source the presence WebSocket in
# app/api/canvas_sync.py broadcasts from and writes back to.

from datetime import datetime, timezone
from typing import Optional

from sqlmodel import Field, SQLModel, Column, JSON


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class CanvasRoom(SQLModel, table=True):
    id: str = Field(primary_key=True)
    name: str = "Untitled"
    payload: dict = Field(default_factory=dict, sa_column=Column(JSON))
    updated_at: datetime = Field(default_factory=utcnow)
    # Security review F9: the signed-in owner who opened sharing, and the random
    # key a share link carries. Without the key a room can't be read or joined,
    # so knowing (or guessing) a project id is not enough.
    owner_id: Optional[str] = Field(default=None, index=True)
    share_key: Optional[str] = Field(default=None)


def migrate_canvas_columns(bind) -> list[str]:
    """Add the F9 columns to an existing canvasroom table (create_all never
    alters one). Rows from before have no owner or key, so they can't be read
    or joined (app/api/canvas_sync.py)."""
    from sqlalchemy import inspect, text

    insp = inspect(bind)
    if not insp.has_table("canvasroom"):
        return []
    have = {c["name"] for c in insp.get_columns("canvasroom")}
    added = []
    for name in ("owner_id", "share_key"):
        if name not in have:
            with bind.begin() as conn:
                conn.execute(text(f"ALTER TABLE canvasroom ADD COLUMN {name} VARCHAR"))
            added.append(name)
    return added
