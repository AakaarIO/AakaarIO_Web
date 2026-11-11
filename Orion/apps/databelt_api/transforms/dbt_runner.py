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

import re
import subprocess
import uuid
from pathlib import Path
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


_NAME = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}")
_DBT_TIMEOUT_SECONDS = 1800  # 30 minutes
_SELECT = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.+:*@ -]{0,199}")


def resolve_project(workspace_id: uuid.UUID | None, name: str) -> Path:
    """A dbt project may run Python models and macros, so a tenant can only
    pick one an operator provisioned for its workspace: <ORION_DBT_PROJECTS_ROOT>/
    <workspace id>/<name> — never an arbitrary server path (security review F1b)."""
    from shared.config.settings import get_settings

    root = get_settings().dbt_projects_root
    if not root:
        raise TransformError("dbt isn't set up on this server (ORION_DBT_PROJECTS_ROOT is unset)")
    if workspace_id is None:
        raise TransformError("dbt transforms run only inside a workspace pipeline")
    if not _NAME.fullmatch(name or ""):
        raise TransformError("project_dir must be the name of a provisioned dbt project (letters, digits, - and _)")
    base = (Path(root) / str(workspace_id)).resolve()
    project = (base / name).resolve()
    if project.parent != base or not (project / "dbt_project.yml").is_file():
        raise TransformError(f"no dbt project named '{name}' is provisioned for this workspace")
    return project


class DbtTransformRunner(TransformRunner):
    """Runs a named dbt model. `records` is ignored — a dbt model reads its
    own sources from the warehouse — accepted only to satisfy the shared
    `TransformRunner` interface every engine implements."""

    def __init__(self, workspace_id: uuid.UUID | None = None) -> None:
        self._workspace_id = workspace_id

    def run(self, records: list[dict[str, Any]], *, config: dict[str, Any]) -> TransformResult:
        project_dir = config.get("project_dir")
        select = config.get("select")
        if not project_dir or not select:
            raise TransformError(
                "dbt transform requires config['project_dir'] and config['select']"
            )
        if not _SELECT.fullmatch(str(select)):
            raise TransformError("select must be a dbt selector (model names, tags, +, *), not a command-line option")
        project = resolve_project(self._workspace_id, str(project_dir))

        try:
            import importlib.util

            if importlib.util.find_spec("dbt.cli.main") is None:
                raise ModuleNotFoundError("dbt.cli.main")
        except ModuleNotFoundError as exc:
            raise TransformError(
                "dbt-core is not installed in this worker image; "
                "install the 'dbt' optional extra to run dbt transforms"
            ) from exc

        command = _build_command(project_dir=str(project), select=str(select))
        try:
            # A stuck dbt run must not hold a worker forever.
            completed = subprocess.run(
                command, capture_output=True, text=True, check=False, timeout=_DBT_TIMEOUT_SECONDS
            )
        except subprocess.TimeoutExpired as exc:
            raise TransformError(f"dbt run took longer than {_DBT_TIMEOUT_SECONDS} seconds and was stopped") from exc
        except OSError as exc:
            raise TransformError(f"failed to invoke dbt: {exc}") from exc

        if completed.returncode != 0:
            raise TransformError(f"dbt run failed: {completed.stderr or completed.stdout}")

        # dbt writes directly to the warehouse; no records flow back through
        # this interface (see class docstring).
        return TransformResult(records=[])


__all__ = ["DbtTransformRunner"]
