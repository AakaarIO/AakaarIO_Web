"""HTTP connector — any CSV reachable over a URL.

The point of this one is that it needs no account. Open-data portals, a
published Google Sheet, a file in a public bucket, a CSV committed to a
repository: if it answers a GET, the belt can ingest it, which makes it the
zero-setup way to point Orion at real data. `KaggleConnector` is the same
idea with an API token and a dataset slug bolted on; this is the general
case.

Handles both a plain CSV body and a ZIP containing one (detected from the
bytes, not the URL, because content-disposition and query strings routinely
lie about the extension). Like the Kaggle connector it downloads once to a
cache and then streams rows out of that file, so a large dataset is never
held in memory — and `columns` projects a wide public dataset down to the
handful of fields a pipeline actually cares about.
"""

from __future__ import annotations

import csv
import hashlib
import io
import zipfile
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx

from shared.net.egress import EgressError, guarded_request, guarded_stream

from apps.databelt_api.connectors.base import (
    ColumnSchema,
    ConnectionTestResult,
    Connector,
    ConnectorError,
    RecordBatch,
)
from apps.databelt_api.connectors.csv_connector import SCHEMA_SAMPLE_ROWS, infer_column_type

DOWNLOAD_TIMEOUT_SECONDS = 120.0
MAX_DOWNLOAD_BYTES = 200 * 1024 * 1024
#: ZIP local-file-header magic. Checked against the bytes on disk.
_ZIP_MAGIC = b"PK\x03\x04"


class HttpCsvConnector(Connector):
    def __init__(
        self,
        *,
        url: str,
        columns: list[str] | None = None,
        file: str | None = None,
        cache_dir: str | None = None,
        encoding: str = "utf-8",
        delimiter: str = ",",
    ) -> None:
        if not url.lower().startswith(("http://", "https://")):
            raise ConnectorError(f"url must be http(s), got {url!r}")
        self._url = url
        self._columns = columns or None
        self._file = file
        self._encoding = encoding
        self._delimiter = delimiter
        self._cache_dir = Path(cache_dir) if cache_dir else Path(".orion-cache") / "http"

    # ── plumbing ──────────────────────────────────────────────────────────

    @property
    def _cached_path(self) -> Path:
        # Hashed so a long URL with query parameters is still a legal filename
        # and two different URLs can never collide on one cache entry.
        digest = hashlib.sha256(self._url.encode()).hexdigest()[:16]
        return self._cache_dir / f"{digest}.data"

    def _download(self) -> Path:
        target = self._cached_path
        if target.exists() and target.stat().st_size > 0:
            return target

        target.parent.mkdir(parents=True, exist_ok=True)
        partial = target.with_suffix(".part")
        # Through the egress guard (security review F4): public addresses only,
        # pinned against DNS rebinding, every redirect re-checked, size capped.
        try:
            with guarded_stream("GET", self._url, timeout=DOWNLOAD_TIMEOUT_SECONDS) as response:
                if response.status_code >= 400:
                    raise ConnectorError(f"{self._url} returned HTTP {response.status_code}")
                written = 0
                with partial.open("wb") as handle:
                    for block in response.iter_bytes(chunk_size=1 << 20):
                        written += len(block)
                        if written > MAX_DOWNLOAD_BYTES:
                            raise ConnectorError(f"{self._url} is larger than {MAX_DOWNLOAD_BYTES // (1024 * 1024)} MB")
                        handle.write(block)
        except (EgressError, httpx.HTTPError) as exc:
            partial.unlink(missing_ok=True)
            raise ConnectorError(f"could not fetch {self._url}: {exc}") from exc
        except ConnectorError:
            partial.unlink(missing_ok=True)
            raise

        partial.replace(target)
        return target

    def _open_csv(self) -> tuple[Any, io.TextIOWrapper]:
        """Return (closable, text handle) over the CSV, zipped or not."""
        path = self._download()
        with path.open("rb") as probe:
            is_zip = probe.read(4) == _ZIP_MAGIC

        if not is_zip:
            handle = path.open(encoding=self._encoding, newline="")
            return handle, handle

        zip_file = zipfile.ZipFile(path)
        try:
            members = [name for name in zip_file.namelist() if name.lower().endswith(".csv")]
            if self._file:
                if self._file not in zip_file.namelist():
                    raise ConnectorError(
                        f"'{self._file}' is not in the archive. Available CSVs: "
                        f"{', '.join(members) or 'none'}"
                    )
                member = self._file
            elif not members:
                raise ConnectorError("the downloaded archive contains no CSV file")
            elif len(members) > 1:
                raise ConnectorError(
                    f"the archive has several CSVs; set config['file'] to one of: "
                    f"{', '.join(members)}"
                )
            else:
                member = members[0]
            text = io.TextIOWrapper(zip_file.open(member), encoding=self._encoding, newline="")
        except Exception:
            zip_file.close()
            raise
        return zip_file, text

    def _project(self, row: dict[str, Any]) -> dict[str, Any]:
        if self._columns is None:
            return row
        return {name: row.get(name) for name in self._columns}

    # ── Connector ─────────────────────────────────────────────────────────

    def test_connection(self) -> ConnectionTestResult:
        try:
            status_code, _, _ = guarded_request("HEAD", self._url, timeout=30.0, max_bytes=1024)
            # Plenty of static hosts refuse HEAD; fall back to a ranged GET
            # rather than reporting a reachable file as unreachable.
            if status_code >= 400:
                status_code, _, _ = guarded_request("GET", self._url, timeout=30.0, headers={"Range": "bytes=0-0"}, max_bytes=64 * 1024)
        except EgressError as exc:
            return ConnectionTestResult(ok=False, message=str(exc))

        if status_code >= 400:
            return ConnectionTestResult(ok=False, message=f"{self._url} returned HTTP {status_code}")
        return ConnectionTestResult(ok=True, message=f"HTTP {status_code} from {self._url}")

    def discover_schema(self) -> list[ColumnSchema]:
        closable, handle = self._open_csv()
        try:
            reader = csv.reader(handle, delimiter=self._delimiter)
            try:
                header = next(reader)
            except StopIteration as exc:
                raise ConnectorError("CSV has no header row") from exc

            sample_rows: list[list[str]] = []
            for _ in range(SCHEMA_SAMPLE_ROWS):
                try:
                    sample_rows.append(next(reader))
                except StopIteration:
                    break
        finally:
            handle.close()
            closable.close()

        wanted = self._columns or header
        missing = [name for name in wanted if name not in header]
        if missing:
            raise ConnectorError(
                f"columns not present in the CSV: {', '.join(missing)}. "
                f"Available: {', '.join(header)}"
            )

        columns: list[ColumnSchema] = []
        for name in wanted:
            index = header.index(name)
            values = [row[index] for row in sample_rows if index < len(row)]
            columns.append(
                ColumnSchema(
                    name=name,
                    data_type=infer_column_type(values),
                    nullable=any(value == "" for value in values) or not values,
                )
            )
        return columns

    def read_chunks(self, *, chunk_size: int, start_batch: int = 0) -> Iterator[RecordBatch]:
        if chunk_size < 1:
            raise ValueError("chunk_size must be at least 1")

        closable, handle = self._open_csv()
        try:
            reader = csv.DictReader(handle, delimiter=self._delimiter)
            batch: list[dict[str, Any]] = []
            batch_index = 0

            for row in reader:
                batch.append(self._project(row))
                if len(batch) >= chunk_size:
                    if batch_index >= start_batch:
                        yield RecordBatch(records=list(batch), batch_index=batch_index)
                    batch = []
                    batch_index += 1

            if batch and batch_index >= start_batch:
                yield RecordBatch(records=batch, batch_index=batch_index)
        finally:
            handle.close()
            closable.close()


__all__ = ["HttpCsvConnector"]
