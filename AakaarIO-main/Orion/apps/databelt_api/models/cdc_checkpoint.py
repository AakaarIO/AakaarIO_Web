"""`CdcCheckpoint` — the last-seen snapshot of a polled source table, one
row per (workspace, table). `apps.databelt_api.services.cdc.CdcProducerService`
diffs a fresh read of the table against this snapshot (via the pure
`apps.databelt_api.cdc.diff.capture_changes`) to detect INSERT/UPDATE/DELETE,
then overwrites the snapshot — the resumability mechanism for the producer
side, mirroring how `apps.databelt_api.repositories.data_source`'s
checkpointing works for ingestion in Phase 4.
"""

from __future__ import annotations

from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class CdcCheckpoint(WorkspaceEntity):
    __tablename__ = "cdc_checkpoints"
    __table_args__ = (
        UniqueConstraint(
            "workspace_id", "table_name", name="uq_cdc_checkpoints_workspace_id_table_name"
        ),
    )

    table_name: Mapped[str] = mapped_column(String(200), nullable=False)
    key_column: Mapped[str] = mapped_column(String(200), nullable=False)
    # {row_key: row_dict} — the full snapshot at the last successful poll.
    last_snapshot: Mapped[dict[str, Any]] = mapped_column(
        JSONB, nullable=False, server_default="{}"
    )
    last_polled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<CdcCheckpoint {self.table_name}>"


__all__ = ["CdcCheckpoint"]
