"""dbt-core transform engine, targeting ClickHouse via the `dbt-clickhouse`
adapter.

Unlike the other three engines, a dbt model does not operate on an
in-memory batch — it selects from and writes to real warehouse tables via
`dbt run --select <model>` against a project directory. `dbt-core` and
`dbt-clickhouse` are optional extras (`pip install orion[dbt]`), imported
lazily so a worker image that never runs a dbt transform has no reason to
carry their dependency weight; if they are not installed, `run()` raises a
clear `TransformError` rather than an opaque `ImportError`.

`_build_command` — the actual CLI invocation dbt would receive — is a pure
function with no import of dbt itself, so the wiring is genuinely testable
without dbt (or a ClickHouse server) installed at all.
"""

from __future__ import annotations

import subprocess
from typing import Any

from apps.databelt_api.transforms.base import TransformError, TransformResult, TransformRunner


def _build_command(*, project_dir: str, select: str, target: str = "orion") -> list[str]:
    return [
        "dbt",
        "run",
        "--project-dir",
        project_dir,
        "--select",
        select,
        "--target",
        target,
    ]


class DbtTransformRunner(TransformRunner):
    """Runs a named dbt model. `records` is ignored — a dbt model reads its
    own sources from the warehouse — accepted only to satisfy the shared
    `TransformRunner` interface every engine implements."""

    def run(self, records: list[dict[str, Any]], *, config: dict[str, Any]) -> TransformResult:
        project_dir = config.get("project_dir")
        select = config.get("select")
        if not project_dir or not select:
            raise TransformError(
                "dbt transform requires config['project_dir'] and config['select']"
            )

        try:
            import importlib.util

            if importlib.util.find_spec("dbt.cli.main") is None:
                raise ModuleNotFoundError("dbt.cli.main")
        except ModuleNotFoundError as exc:
            raise TransformError(
                "dbt-core is not installed in this worker image; "
                "install the 'dbt' optional extra to run dbt transforms"
            ) from exc

        command = _build_command(project_dir=str(project_dir), select=str(select))
        try:
            completed = subprocess.run(command, capture_output=True, text=True, check=False)
        except OSError as exc:
            raise TransformError(f"failed to invoke dbt: {exc}") from exc

        if completed.returncode != 0:
            raise TransformError(f"dbt run failed: {completed.stderr or completed.stdout}")

        # dbt writes directly to the warehouse; no records flow back through
        # this interface (see class docstring).
        return TransformResult(records=[])


__all__ = ["DbtTransformRunner"]
