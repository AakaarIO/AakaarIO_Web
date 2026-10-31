"""The connector interface every Data Source type implements.

A concrete connector (CSV, PostgreSQL, S3, ...) only needs to satisfy this
one ABC. Callers — `DataSourceService`, the ingestion worker — depend on
`Connector` alone, so a new connector type needs no caller changes: the same
swappable-adapter shape the architecture doc specifies for the Warehouse
interface.

global_rule 8: `read_chunks` must be a true generator. A connector that
materializes the whole source in memory before yielding defeats the entire
point of this interface — bounded-memory streaming is the contract, not an
optional nicety.

global_rule 6: credentials are constructor arguments (already decrypted by
the caller via `shared.security.vault.CredentialVault`), never logged. Every
concrete connector must route its connection-test failure message through
`scrub_secret_values` before returning it, so a leaked stack trace or driver
error message cannot carry the credential into a Run row.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from collections.abc import Iterator
from dataclasses import dataclass, field
from typing import Any


class ConnectorError(Exception):
    """Raised for a connector-level failure that is not simply "connection
    test failed" (e.g. a malformed source file, an unreachable schema)."""


@dataclass(frozen=True, slots=True)
class ConnectionTestResult:
    ok: bool
    # Pre-scrubbed by the connector before construction — see module docstring.
    message: str


@dataclass(frozen=True, slots=True)
class ColumnSchema:
    name: str
    # A normalised logical type, not the source's native type name, so
    # callers do not need per-connector-type branching to interpret it.
    data_type: str  # "string" | "integer" | "float" | "boolean" | "datetime"
    nullable: bool = True


@dataclass(frozen=True, slots=True)
class RecordBatch:
    """One chunk of records, plus enough position info for checkpointing."""

    records: list[dict[str, Any]]
    batch_index: int
    records_in_batch: int = field(init=False)

    def __post_init__(self) -> None:
        object.__setattr__(self, "records_in_batch", len(self.records))


class Connector(ABC):
    """Base for every source connector type."""

    @abstractmethod
    def test_connection(self) -> ConnectionTestResult:
        """Attempt to reach the source. Must not raise for an ordinary
        connectivity/auth failure — return `ConnectionTestResult(ok=False,
        ...)` instead, with the message already scrubbed of credentials."""

    @abstractmethod
    def discover_schema(self) -> list[ColumnSchema]:
        """Inspect the source and return its column shape, without reading
        the full dataset (a `LIMIT`/head-only read is expected)."""

    @abstractmethod
    def read_chunks(self, *, chunk_size: int, start_batch: int = 0) -> Iterator[RecordBatch]:
        """Stream the source in batches of at most `chunk_size` records.

        `start_batch` lets a resumed ingestion skip batches already
        checkpointed, rather than reprocessing from zero — see
        `workers.ingestion_worker`.
        """


__all__ = ["ColumnSchema", "ConnectionTestResult", "Connector", "ConnectorError", "RecordBatch"]
