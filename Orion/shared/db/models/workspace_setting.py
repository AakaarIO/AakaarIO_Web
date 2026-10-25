"""Per-workspace configuration overrides.

Deployment-wide configuration lives in `Settings` (environment). This table
holds the values a *tenant* is allowed to vary — retention windows, default
schedules, feature toggles — so changing one does not require a redeploy.

Resolution order is defined in `shared/config/workspace.py`:
    workspace override -> registered default.
"""

from __future__ import annotations

from typing import Any

from sqlalchemy import String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class WorkspaceSetting(WorkspaceEntity):
    __tablename__ = "workspace_settings"
    __table_args__ = (
        UniqueConstraint("workspace_id", "key", name="uq_workspace_settings_workspace_id_key"),
    )

    key: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    # JSONB so a setting can be a scalar, list or object without a migration.
    value: Mapped[Any] = mapped_column(JSONB, nullable=False)

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<WorkspaceSetting {self.key}>"


__all__ = ["WorkspaceSetting"]
