"""Maps a TRANSFORM node's `config["engine"]` to a concrete `TransformRunner`
— the one place engine-name strings become classes, same role
`connectors.factory.build_connector` plays for Data Sources."""

from __future__ import annotations

import uuid

from apps.databelt_api.transforms.base import TransformError, TransformRunner
from apps.databelt_api.transforms.dbt_runner import DbtTransformRunner
from apps.databelt_api.transforms.polars_runner import PolarsTransformRunner
from apps.databelt_api.transforms.python_runner import PythonTransformRunner
from apps.databelt_api.transforms.sql_runner import SqlTransformRunner

_ENGINES: dict[str, type[TransformRunner]] = {
    "sql": SqlTransformRunner,
    "python": PythonTransformRunner,
    "polars": PolarsTransformRunner,
    "dbt": DbtTransformRunner,
}


def build_runner(engine: str, workspace_id: uuid.UUID | None = None) -> TransformRunner:
    runner_cls = _ENGINES.get(engine)
    if runner_cls is None:
        raise TransformError(
            f"unknown transform engine '{engine}' (expected one of {sorted(_ENGINES)})"
        )
    if runner_cls is DbtTransformRunner:
        return DbtTransformRunner(workspace_id)
    return runner_cls()


__all__ = ["build_runner"]
