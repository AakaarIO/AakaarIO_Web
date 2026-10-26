"""QualityRule — persisted config for the pure check/policy engine in
`apps.databelt_api.quality`. A row here is converted to a
`quality.engine.QualityRule` at execution time; the DB model and the pure
dataclass are deliberately two different types so the engine never depends
on SQLAlchemy."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import Enum, ForeignKey, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from apps.databelt_api.quality.engine import QualityPolicy, QualityRuleType
from shared.db.base import WorkspaceEntity


class QualityRuleRow(WorkspaceEntity):
    __tablename__ = "quality_rules"

    dag_node_id: Mapped[uuid.UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("dag_nodes.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    rule_type: Mapped[QualityRuleType] = mapped_column(
        Enum(QualityRuleType, name="quality_rule_type", native_enum=True, validate_strings=True),
        nullable=False,
    )
    policy: Mapped[QualityPolicy] = mapped_column(
        Enum(QualityPolicy, name="quality_policy", native_enum=True, validate_strings=True),
        nullable=False,
    )
    config: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default="{}")

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<QualityRuleRow {self.name} {self.rule_type.value}/{self.policy.value}>"


__all__ = ["QualityRuleRow"]
