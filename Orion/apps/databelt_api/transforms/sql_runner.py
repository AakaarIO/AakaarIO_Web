"""SQL transform engine — the same embedded-DuckDB pattern
`quality.checks.check_custom_sql` uses, reused here for the same reason:
a user-authored `SELECT` runs entirely in-process against the batch already
loaded into this worker, never touching a real database (global_rule 7).

`config["sql"]` must `SELECT` from a table named `input` (the batch); every
column of the query's own output becomes a column of the transformed batch.
"""

from __future__ import annotations

from typing import Any

import pyarrow as pa

from apps.databelt_api.sandbox import SandboxError, run_duckdb_select
from apps.databelt_api.transforms.base import TransformError, TransformResult, TransformRunner


class SqlTransformRunner(TransformRunner):
    def run(self, records: list[dict[str, Any]], *, config: dict[str, Any]) -> TransformResult:
        sql = config.get("sql")
        if not sql:
            raise TransformError("sql transform requires config['sql']")

        if not records:
            return TransformResult(records=[])

        # Sandboxed (F2): no file/network access, one SELECT, bounded.
        try:
            columns, rows = run_duckdb_select(str(sql), {"input": pa.Table.from_pylist(records)})
        except SandboxError as exc:
            raise TransformError(f"invalid SQL transform: {exc}") from exc

        return TransformResult(records=[dict(zip(columns, row, strict=True)) for row in rows])


__all__ = ["SqlTransformRunner"]
