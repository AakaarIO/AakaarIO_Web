"""Storage & Optimize: small-file detection, compaction, TTL retention.

Every function operates on a real Delta table via `deltalake`'s own
`optimize`/`delete` APIs — no infrastructure beyond the filesystem/object
store the table already lives on, so "a synthetic many-small-files fixture
is reduced to fewer, larger files, byte-identical before/after" and "data
past its TTL is removed, data within TTL is untouched" are both provable
directly, the same pure/offline pattern as the rest of this phase.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from urllib.parse import urlparse, urlunparse

from deltalake import DeltaTable


@dataclass(frozen=True, slots=True)
class SmallFileReport:
    total_files: int
    small_files: int
    threshold_bytes: int

    @property
    def small_file_ratio(self) -> float:
        return 0.0 if self.total_files == 0 else self.small_files / self.total_files

    @property
    def needs_compaction(self) -> bool:
        return self.small_files > 1


@dataclass(frozen=True, slots=True)
class CompactionResult:
    files_before: int
    files_after: int
    rows_before: int
    rows_after: int

    @property
    def data_unchanged(self) -> bool:
        return self.rows_before == self.rows_after


@dataclass(frozen=True, slots=True)
class RetentionResult:
    rows_deleted: int
    rows_remaining: int


def _local_file_size(file_uri: str) -> int:
    parsed = urlparse(file_uri)
    # A bare local path round-trips through urlparse with an empty scheme;
    # anything else (s3://, ...) is left to the object store's own size
    # accounting, which this phase does not yet implement — see
    # PHASE_SUMMARY.md's TODOs.
    path = file_uri if not parsed.scheme or parsed.scheme == "file" else urlunparse(parsed)
    return os.path.getsize(path)


def detect_small_files(
    table_uri: str, *, threshold_bytes: int = 8 * 1024 * 1024
) -> SmallFileReport:
    table = DeltaTable(table_uri)
    file_uris = table.file_uris()
    small = sum(1 for uri in file_uris if _local_file_size(uri) < threshold_bytes)
    return SmallFileReport(
        total_files=len(file_uris), small_files=small, threshold_bytes=threshold_bytes
    )


def compact_table(table_uri: str) -> CompactionResult:
    """Compact small files into fewer, larger ones and verify the data
    itself did not change — not trusting `deltalake`'s own guarantee, the
    same "prove it, don't assume it" discipline as every other phase."""
    before = DeltaTable(table_uri)
    files_before = len(before.file_uris())
    rows_before = sorted(before.to_pyarrow_table().to_pylist(), key=repr)

    before.optimize.compact()

    after = DeltaTable(table_uri)
    files_after = len(after.file_uris())
    rows_after = sorted(after.to_pyarrow_table().to_pylist(), key=repr)

    if rows_before != rows_after:
        raise AssertionError("compaction changed the table's data — refusing to report success")

    return CompactionResult(
        files_before=files_before,
        files_after=files_after,
        rows_before=len(rows_before),
        rows_after=len(rows_after),
    )


def apply_retention(table_uri: str, *, ttl_column: str, cutoff_iso: str) -> RetentionResult:
    """Delete every row whose `ttl_column` is older than `cutoff_iso` (an
    ISO-8601 timestamp string, so the caller controls "now" — no hidden
    clock read inside this pure function)."""
    table = DeltaTable(table_uri)
    rows_before = len(table.to_pyarrow_table())

    table.delete(f"{ttl_column} < '{cutoff_iso}'")

    rows_remaining = len(DeltaTable(table_uri).to_pyarrow_table())
    return RetentionResult(rows_deleted=rows_before - rows_remaining, rows_remaining=rows_remaining)


__all__ = [
    "CompactionResult",
    "RetentionResult",
    "SmallFileReport",
    "apply_retention",
    "compact_table",
    "detect_small_files",
]
