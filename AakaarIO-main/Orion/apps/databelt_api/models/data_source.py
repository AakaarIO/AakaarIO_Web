"""DataSource — a configured connector instance a workspace can ingest from.

`config` holds everything non-secret (host, port, bucket, table, file path);
`encrypted_credential` holds the envelope-encrypted blob
(`shared.security.vault.EncryptedSecret.to_bytes()`) for whatever the
connector needs kept secret (a password, an access key). CSV-upload sources
have no credential at all, hence nullable.

`last_test_message` is the connector's own `ConnectionTestResult.message`,
which every connector implementation guarantees is already scrubbed of
secrets (global_rule 6) before it ever reaches this row.
"""

from __future__ import annotations

import enum
from datetime import datetime
from typing import Any

from sqlalchemy import Boolean, DateTime, Enum, LargeBinary, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from shared.db.base import WorkspaceEntity


class ConnectorType(str, enum.Enum):
    CSV = "CSV"
    POSTGRES = "POSTGRES"
    S3 = "S3"
    KAGGLE = "KAGGLE"
    HTTP = "HTTP"
    API = "API"


class DataSource(WorkspaceEntity):
    __tablename__ = "data_sources"

    name: Mapped[str] = mapped_column(String(200), nullable=False)
    connector_type: Mapped[ConnectorType] = mapped_column(
        Enum(ConnectorType, name="connector_type", native_enum=True, validate_strings=True),
        nullable=False,
    )
    config: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False, server_default="{}")
    encrypted_credential: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)

    last_test_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_test_ok: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    last_test_message: Mapped[str | None] = mapped_column(Text, nullable=True)

    @property
    def has_credential(self) -> bool:
        """Read by `DataSourceRead` (Pydantic `from_attributes` reads
        properties too) so the API can say *whether* a credential is
        configured without ever exposing the encrypted blob, let alone the
        plaintext."""
        return self.encrypted_credential is not None

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<DataSource {self.name} ({self.connector_type.value})>"


__all__ = ["ConnectorType", "DataSource"]
