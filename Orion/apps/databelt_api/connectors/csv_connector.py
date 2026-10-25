"""CSV connector — reads a local file path (an uploaded file, already saved
to disk by the ingestion router) in bounded-memory chunks.

global_rule 8: `csv.DictReader` is itself a line-by-line generator over the
open file handle, so peak memory is one chunk's worth of rows plus a small
constant buffer, regardless of file size — this is what the phase's memory
profiler test in `tests/unit/test_ingestion_streaming.py` verifies directly.
"""

from __future__ import annotations

import csv
from collections.abc import Iterator
from typing import Any

from apps.databelt_api.connectors.base import (
    ColumnSchema,
    ConnectionTestResult,
    Connector,
    ConnectorError,
    RecordBatch,
)

#: How many data rows to sample for type inference in discover_schema.
#: Small and fixed so schema discovery itself stays bounded-memory.
SCHEMA_SAMPLE_ROWS = 100


def infer_column_type(values: list[str]) -> str:
    non_empty = [value for value in values if value != ""]
    if not non_empty:
        return "string"
    if all(_looks_like_int(value) for value in non_empty):
        return "integer"
    if all(_looks_like_float(value) for value in non_empty):
        return "float"
    if all(value.lower() in ("true", "false") for value in non_empty):
        return "boolean"
    return "string"


def _looks_like_int(value: str) -> bool:
    try:
        int(value)
    except ValueError:
        return False
    return True


def _looks_like_float(value: str) -> bool:
    try:
        float(value)
    except ValueError:
        return False
    return True


class CsvConnector(Connector):
    def __init__(self, *, file_path: str, encoding: str = "utf-8", delimiter: str = ",") -> None:
        self._file_path = file_path
        self._encoding = encoding
        self._delimiter = delimiter

    def test_connection(self) -> ConnectionTestResult:
        try:
            with open(self._file_path, encoding=self._encoding, newline="") as handle:
                handle.readline()
        except OSError as exc:
            # A local file path is not credential-shaped, but every
            # connector routes through the same failure contract.
            return ConnectionTestResult(ok=False, message=str(exc))
        return ConnectionTestResult(ok=True, message="File is readable")

    def discover_schema(self) -> list[ColumnSchema]:
        with open(self._file_path, encoding=self._encoding, newline="") as handle:
            reader = csv.reader(handle, delimiter=self._delimiter)
            try:
                header = next(reader)
            except StopIteration as exc:
                raise ConnectorError("CSV file has no header row") from exc

            sample_rows: list[list[str]] = []
            for _ in range(SCHEMA_SAMPLE_ROWS):
                try:
                    sample_rows.append(next(reader))
                except StopIteration:
                    break

        columns: list[ColumnSchema] = []
        for index, name in enumerate(header):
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

        with open(self._file_path, encoding=self._encoding, newline="") as handle:
            reader = csv.DictReader(handle, delimiter=self._delimiter)
            batch: list[dict[str, Any]] = []
            batch_index = 0

            for row in reader:
                batch.append(row)
                if len(batch) >= chunk_size:
                    if batch_index >= start_batch:
                        yield RecordBatch(records=list(batch), batch_index=batch_index)
                    batch = []
                    batch_index += 1

            if batch and batch_index >= start_batch:
                yield RecordBatch(records=batch, batch_index=batch_index)


__all__ = ["SCHEMA_SAMPLE_ROWS", "CsvConnector", "infer_column_type"]
