"""Each TRANSFORM engine, run for real against in-memory records — no DB,
no Celery, matching every other pure-core-logic module this project tests.
"""

from __future__ import annotations

import pytest

from apps.databelt_api.transforms.base import TransformError
from apps.databelt_api.transforms.dbt_runner import _build_command
from apps.databelt_api.transforms.factory import build_runner
from apps.databelt_api.transforms.polars_runner import PolarsTransformRunner
from apps.databelt_api.transforms.python_runner import PythonTransformRunner
from apps.databelt_api.transforms.sql_runner import SqlTransformRunner


def test_sql_runner_transforms_records() -> None:
    runner = SqlTransformRunner()
    records = [{"id": 1, "amount": "9.99"}, {"id": 2, "amount": "19.99"}]
    result = runner.run(
        records, config={"sql": "SELECT id, CAST(amount AS DOUBLE) * 2 AS doubled FROM input"}
    )
    assert result.row_count == 2
    assert result.records[0]["doubled"] == pytest.approx(19.98)


def test_sql_runner_empty_batch_is_a_noop() -> None:
    result = SqlTransformRunner().run([], config={"sql": "SELECT * FROM input"})
    assert result.records == []


def test_sql_runner_missing_sql_raises() -> None:
    with pytest.raises(TransformError):
        SqlTransformRunner().run([{"id": 1}], config={})


def test_sql_runner_invalid_sql_raises() -> None:
    with pytest.raises(TransformError):
        SqlTransformRunner().run([{"id": 1}], config={"sql": "NOT VALID SQL"})


def test_polars_runner_transforms_records() -> None:
    runner = PolarsTransformRunner()
    records = [{"id": 1, "amount": 10.5}, {"id": 2, "amount": None}, {"id": 3, "amount": 20.0}]
    result = runner.run(
        records, config={"sql": "SELECT id, amount FROM input WHERE amount IS NOT NULL"}
    )
    assert result.row_count == 2
    assert {r["id"] for r in result.records} == {1, 3}


def test_polars_runner_missing_sql_raises() -> None:
    with pytest.raises(TransformError):
        PolarsTransformRunner().run([{"id": 1}], config={})


def test_python_runner_is_switched_off() -> None:
    # Security review F1: in-process tenant Python is escapable, so the engine
    # refuses to run until an isolated runner exists.
    code = "def transform(records):\n    return [r for r in records if r['amount'] > 10]\n"
    with pytest.raises(TransformError, match="switched off"):
        PythonTransformRunner().run([{"id": 1, "amount": 5}], config={"code": code})


def test_python_runner_rejects_missing_transform_function() -> None:
    with pytest.raises(TransformError):
        PythonTransformRunner().run([{"id": 1}], config={"code": "x = 1\n"})


def test_python_runner_cannot_import() -> None:
    code = "def transform(records):\n    import os\n    return records\n"
    with pytest.raises(TransformError):
        PythonTransformRunner().run([{"id": 1}], config={"code": code})


def test_python_runner_rejects_non_list_return() -> None:
    code = "def transform(records):\n    return 'not a list'\n"
    with pytest.raises(TransformError):
        PythonTransformRunner().run([{"id": 1}], config={"code": code})


def test_dbt_runner_command_construction_is_pure() -> None:
    """`_build_command` needs no dbt install and no ClickHouse server —
    proving the CLI wiring is correct independently of the environment
    dbt itself needs (see the module docstring)."""
    command = _build_command(project_dir="/proj", select="my_model")
    assert command == [
        "dbt",
        "run",
        "--project-dir",
        "/proj",
        "--select",
        "my_model",
        "--target",
        "orion",
    ]


def test_dbt_runner_raises_clearly_when_dbt_not_installed() -> None:
    from apps.databelt_api.transforms.dbt_runner import DbtTransformRunner

    # Without a provisioned project root, dbt refuses before anything runs (F1b).
    with pytest.raises(TransformError, match="dbt"):
        DbtTransformRunner().run([], config={"project_dir": "proj", "select": "my_model"})


def test_factory_builds_each_known_engine() -> None:
    for engine in ("sql", "python", "polars", "dbt"):
        assert build_runner(engine) is not None


def test_factory_rejects_unknown_engine() -> None:
    with pytest.raises(TransformError):
        build_runner("cobol")
