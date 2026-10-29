"""Polars transform engine — `config["sql"]` runs through Polars' own
`SQLContext` against a `pl.DataFrame` built from the batch, rather than the
DuckDB engine `SqlTransformRunner` uses. A distinct engine choice (not just
an alias) because Polars' query engine, expression semantics and null
handling differ from DuckDB's, and a pipeline author may deliberately want
one or the other. Entirely in-process — no network, no file access
(global_rule 7).
"""

from __future__ import annotations

from typing import Any

import polars as pl

from apps.databelt_api.sandbox import SandboxError, check_select_only
from apps.databelt_api.transforms.base import TransformError, TransformResult, TransformRunner


class PolarsTransformRunner(TransformRunner):
    def run(self, records: list[dict[str, Any]], *, config: dict[str, Any]) -> TransformResult:
        sql = config.get("sql")
        if not sql:
            raise TransformError("polars transform requires config['sql']")

        if not records:
            return TransformResult(records=[])

        # Polars SQL has read_csv/read_parquet/... table functions and no switch
        # to turn them off: allow one SELECT over `input` only (F2).
        try:
            check_select_only(str(sql), {"input"})
        except SandboxError as exc:
            raise TransformError(f"invalid Polars SQL transform: {exc}") from exc
        frame = pl.DataFrame(records)
        context = pl.SQLContext(input=frame, eager=True)
        try:
            result = context.execute(sql)
        except pl.exceptions.PolarsError as exc:
            raise TransformError(f"invalid Polars SQL transform: {exc}") from exc

        return TransformResult(records=result.to_dicts())


__all__ = ["PolarsTransformRunner"]
