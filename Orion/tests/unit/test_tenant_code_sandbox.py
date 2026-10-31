"""Tenant-authored transforms and quality checks must not reach the server
(security review F1, F1b, F2): no code execution, no file read/write, no
network — whatever the engine."""

from __future__ import annotations

import pytest

from apps.databelt_api.quality.checks import QualityCheckError, check_custom_sql
from apps.databelt_api.transforms.base import TransformError
from apps.databelt_api.transforms.dbt_runner import DbtTransformRunner
from apps.databelt_api.transforms.polars_runner import PolarsTransformRunner
from apps.databelt_api.transforms.python_runner import PythonTransformRunner
from apps.databelt_api.transforms.sql_runner import SqlTransformRunner

ROWS = [{"id": 1, "amount": 10.0}, {"id": 2, "amount": -5.0}]


@pytest.fixture
def secret(tmp_path):
    p = tmp_path / "server-secret.txt"
    p.write_text("TOP-SECRET-VALUE\n")
    return p.as_posix()


# ── F1: Python transform ──────────────────────────────────────────────────
ESCAPE = """
def transform(records):
    real = [c for c in ().__class__.__base__.__subclasses__() if c.__name__ == 'catch_warnings'][0]()._module.__builtins__
    real['open'](MARKER, 'w').write('escaped')
    return records
"""


def test_python_transform_cannot_escape(tmp_path):
    marker = tmp_path / "pwned"
    code = ESCAPE.replace("MARKER", repr(str(marker)))
    with pytest.raises(TransformError):
        PythonTransformRunner().run(ROWS, config={"code": code})
    assert not marker.exists()


# ── F2: SQL engines ───────────────────────────────────────────────────────
@pytest.mark.parametrize("sql", [
    "SELECT content AS id FROM read_text('{f}')",
    "SELECT * FROM read_csv('{f}')",
    "SELECT * FROM input; COPY (SELECT 'x') TO '{out}'",
    "COPY (SELECT * FROM input) TO '{out}'",
    "ATTACH '{out}.db' AS x",
    "SELECT * FROM input WHERE 1=(SELECT 1 FROM read_text('{f}'))",
])
def test_sql_transform_cannot_touch_server_files(secret, tmp_path, sql):
    out = (tmp_path / "written.csv").as_posix()
    with pytest.raises(TransformError):
        SqlTransformRunner().run(ROWS, config={"sql": sql.format(f=secret, out=out)})
    assert not (tmp_path / "written.csv").exists()


def test_sql_transform_still_works():
    out = SqlTransformRunner().run(ROWS, config={"sql": "SELECT id, amount * 2 AS doubled FROM input WHERE amount > 0"})
    assert out.records == [{"id": 1, "doubled": 20.0}]


@pytest.mark.parametrize("sql", ["SELECT * FROM read_csv('{f}')", "SELECT * FROM read_parquet('{f}')", "SELECT * FROM read_ndjson('{f}')"])
def test_polars_transform_cannot_read_server_files(secret, sql):
    with pytest.raises(TransformError):
        PolarsTransformRunner().run(ROWS, config={"sql": sql.format(f=secret)})


def test_polars_transform_still_works():
    out = PolarsTransformRunner().run(ROWS, config={"sql": "SELECT id FROM input WHERE amount > 0"})
    assert out.records == [{"id": 1}]


@pytest.mark.parametrize("sql", [
    "SELECT 0 AS row_index, content FROM read_text('{f}')",
    "COPY (SELECT 1) TO '{out}'",
])
def test_custom_sql_quality_check_cannot_touch_server_files(secret, tmp_path, sql):
    out = (tmp_path / "w.csv").as_posix()
    with pytest.raises(QualityCheckError):
        check_custom_sql(ROWS, sql=sql.format(f=secret, out=out))
    assert not (tmp_path / "w.csv").exists()


def test_custom_sql_quality_check_still_works():
    r = check_custom_sql(ROWS, sql="SELECT row_index FROM batch WHERE amount < 0")
    assert r.failed_row_indices == [1]


# ── F1b: dbt ──────────────────────────────────────────────────────────────
@pytest.mark.parametrize("cfg", [
    {"project_dir": "/etc", "select": "orders"},
    {"project_dir": "../../../../tmp/evil", "select": "orders"},
    {"project_dir": "shop", "select": "--profiles-dir=/tmp"},
])
def test_dbt_only_runs_provisioned_projects(cfg, monkeypatch):
    import importlib.util

    real_find = importlib.util.find_spec
    monkeypatch.setattr(importlib.util, "find_spec", lambda n, *a: object() if n.startswith("dbt") else real_find(n, *a))  # as if dbt were installed
    calls = []
    monkeypatch.setattr("subprocess.run", lambda *a, **k: calls.append(a) or type("P", (), {"returncode": 0, "stdout": "", "stderr": ""})())
    with pytest.raises(TransformError):
        DbtTransformRunner().run([], config=cfg)
    assert calls == []
