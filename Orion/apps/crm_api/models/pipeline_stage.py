"""PipelineStage — an ordered, per-workspace step a Deal moves through.

Workspace-scoped rather than a fixed enum (contrast `shared.runs.state_machine
.RunState`) because different sales teams name and order their pipeline
differently. `is_won` / `is_lost` mark the (at most two) terminal stages that
`DealService.transition_stage` treats specially — computing revenue on the
former, requiring a reason on the latter.
"""

from __future__ import annotations

from sqlalchemy import Boolean, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class PipelineStage(WorkspaceEntity):
    __tablename__ = "pipeline_stages"
    __table_args__ = (
        UniqueConstraint("workspace_id", "name", name="uq_pipeline_stages_workspace_id_name"),
    )

    name: Mapped[str] = mapped_column(String(100), nullable=False)
    order: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    is_won: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")
    is_lost: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="false")

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<PipelineStage {self.name}>"


__all__ = ["PipelineStage"]
