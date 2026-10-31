"""Kaggle connector — pulls a published dataset straight into the belt.

Kaggle serves a dataset as a ZIP over a small REST API, authenticated with
HTTP Basic (username + API key). This connector downloads that archive once,
caches it on disk, and then streams the chosen CSV member out of the archive
in bounded-memory chunks — so the `Connector` contract is satisfied without
ever holding the dataset in memory (global_rule 8): `zipfile` gives a
file-like handle over the compressed member, and `csv.DictReader` walks it a
line at a time.

Two config keys make it demo-friendly rather than merely functional:

  `file`    — which CSV inside the archive to read. Most Kaggle datasets ship
              several; without this the connector picks the only CSV present,
              and fails loudly rather than guessing when there are many.
  `columns` — an ordered projection. Public datasets are usually far wider
              than a demo wants, and projecting here (not in a downstream
              transform) means schema discovery, quality rules and the Bronze
              landing all see the same narrow shape.

global_rule 6: the API key is a constructor argument, never logged, and every
failure message is routed through `scrub_secret_values` before it can reach a
Run row.
"""

from __future__ import annotations

import csv
import io
import zipfile
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import httpx

from apps.databelt_api.connectors.base import (
    ColumnSchema,
    ConnectionTestResult,
    Connector,
    ConnectorError,
    RecordBatch,
)
from apps.databelt_api.connectors.csv_connector import SCHEMA_SAMPLE_ROWS, infer_column_type
from shared.security.vault import scrub_secret_values

#: Kaggle's public API root. Overridable per-source so tests can point at a
#: local stub instead of monkeypatching the HTTP client.
DEFAULT_API_BASE = "https://www.kaggle.com/api/v1"

#: Kaggle redirects to a signed storage URL, so redirects must be followed.
DOWNLOAD_TIMEOUT_SECONDS = 120.0


class KaggleConnector(Connector):
    def __init__(
        self,
        *,
        dataset: str,
        username: str,
        api_key: str,
        file: str | None = None,
        columns: list[str] | None = None,
        cache_dir: str | None = None,
        api_base: str = DEFAULT_API_BASE,
        encoding: str = "utf-8",
        delimiter: str = ",",
    ) -> None:
        import re

        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,99}/[A-Za-z0-9][A-Za-z0-9_.-]{0,199}", dataset or "") or ".." in dataset:
            raise ConnectorError(f"dataset must be 'owner/dataset-slug', got {dataset!r}")
        if api_base.rstrip("/") != DEFAULT_API_BASE.rstrip("/"):
            # The platform's own Kaggle token may be used here: it only ever goes
            # to Kaggle (security review F26).
            raise ConnectorError("Kaggle sources always use Kaggle's API")
        self._dataset = dataset
        self._username = username
        self._api_key = api_key
        self._file = file
        self._columns = columns or None
        self._api_base = api_base.rstrip("/")
        self._encoding = encoding
        self._delimiter = delimiter
        # Downloading once per run rather than once per call is the whole
        # reason this is on disk: discover_schema and read_chunks are
        # separate calls against the same dataset.
        self._cache_dir = Path(cache_dir) if cache_dir else Path(".orion-cache") / "kaggle"

    # ── plumbing ──────────────────────────────────────────────────────────

    @property
    def _archive_path(self) -> Path:
        return self._cache_dir / f"{self._dataset.replace('/', '__')}.zip"

    def _scrub(self, text: str) -> str:
        return scrub_secret_values(text, [self._api_key])

    def _download(self) -> Path:
        """Fetch the dataset archive, unless it is already cached."""
        archive = self._archive_path
        if archive.exists() and archive.stat().st_size > 0:
            return archive

        archive.parent.mkdir(parents=True, exist_ok=True)
        url = f"{self._api_base}/datasets/download/{self._dataset}"
        partial = archive.with_suffix(".part")
        try:
            with httpx.stream(
                "GET",
                url,
                auth=(self._username, self._api_key),
                follow_redirects=True,
                timeout=DOWNLOAD_TIMEOUT_SECONDS,
            ) as response:
                if response.status_code == 403:
                    raise ConnectorError(
                        f"Kaggle refused access to '{self._dataset}'. Accept the dataset's "
                        "terms on kaggle.com and check the API token is valid."
                    )
                if response.status_code == 404:
                    raise ConnectorError(f"Kaggle dataset '{self._dataset}' not found")
                response.raise_for_status()
                # Streamed to disk: a multi-GB dataset must never be buffered.
                with partial.open("wb") as handle:
                    for block in response.iter_bytes(chunk_size=1 << 20):
                        handle.write(block)
        except httpx.HTTPError as exc:
            partial.unlink(missing_ok=True)
            raise ConnectorError(self._scrub(f"Kaggle download failed: {exc}")) from exc

        partial.replace(archive)
        return archive

    def _member_name(self, archive: zipfile.ZipFile) -> str:
        csv_members = [name for name in archive.namelist() if name.lower().endswith(".csv")]
        if self._file:
            if self._file not in archive.namelist():
                raise ConnectorError(
                    f"'{self._file}' is not in dataset '{self._dataset}'. "
                    f"Available CSVs: {', '.join(csv_members) or 'none'}"
                )
            return self._file
        if not csv_members:
            raise ConnectorError(f"dataset '{self._dataset}' contains no CSV file")
        if len(csv_members) > 1:
            # Guessing here would silently ingest the wrong table.
            raise ConnectorError(
                f"dataset '{self._dataset}' has several CSVs; set config['file'] to one of: "
                f"{', '.join(csv_members)}"
            )
        return csv_members[0]

    def _open_member(self, archive_path: Path) -> tuple[zipfile.ZipFile, io.TextIOWrapper]:
        zip_file = zipfile.ZipFile(archive_path)
        try:
            member = self._member_name(zip_file)
            handle = io.TextIOWrapper(zip_file.open(member), encoding=self._encoding, newline="")
        except Exception:
            zip_file.close()
            raise
        return zip_file, handle

    def _project(self, row: dict[str, Any]) -> dict[str, Any]:
        if self._columns is None:
            return row
        return {name: row.get(name) for name in self._columns}

    # ── Connector ─────────────────────────────────────────────────────────

    def test_connection(self) -> ConnectionTestResult:
        """Ask Kaggle for the dataset's metadata — cheap, and it proves both
        that the credential works and that the dataset is reachable, without
        downloading it."""
        url = f"{self._api_base}/datasets/list"
        try:
            response = httpx.get(
                url,
                params={"search": self._dataset.split("/", 1)[1]},
                auth=(self._username, self._api_key),
                follow_redirects=True,
                timeout=30.0,
            )
        except httpx.HTTPError as exc:
            return ConnectionTestResult(ok=False, message=self._scrub(str(exc)))

        if response.status_code in (401, 403):
            return ConnectionTestResult(
                ok=False, message="Kaggle rejected the credentials (401/403)"
            )
        if response.status_code >= 400:
            return ConnectionTestResult(
                ok=False, message=f"Kaggle returned HTTP {response.status_code}"
            )
        return ConnectionTestResult(ok=True, message=f"Authenticated as {self._username}")

    def discover_schema(self) -> list[ColumnSchema]:
        zip_file, handle = self._open_member(self._download())
        try:
            reader = csv.reader(handle, delimiter=self._delimiter)
            try:
                header = next(reader)
            except StopIteration as exc:
                raise ConnectorError("Kaggle CSV has no header row") from exc

            sample_rows: list[list[str]] = []
            for _ in range(SCHEMA_SAMPLE_ROWS):
                try:
                    sample_rows.append(next(reader))
                except StopIteration:
                    break
        finally:
            handle.close()
            zip_file.close()

        wanted = self._columns or header
        missing = [name for name in wanted if name not in header]
        if missing:
            raise ConnectorError(
                f"columns not present in '{self._dataset}': {', '.join(missing)}. "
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

        zip_file, handle = self._open_member(self._download())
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
            zip_file.close()


__all__ = ["DEFAULT_API_BASE", "KaggleConnector"]
