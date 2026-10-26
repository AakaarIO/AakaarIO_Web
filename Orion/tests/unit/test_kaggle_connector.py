"""Kaggle connector: archive handling, column projection, and the failure
paths that must never leak the API key.

No network: the connector caches its download on disk and skips the HTTP
call when the archive is already there, so seeding the cache exercises the
real streaming code against a real ZIP. The download and auth paths get
their own tests with `httpx` stubbed.
"""

from __future__ import annotations

import io
import zipfile
from pathlib import Path
from typing import Any

import httpx
import pytest

from apps.databelt_api.connectors.base import ConnectorError
from apps.databelt_api.connectors.kaggle_connector import KaggleConnector
from shared.security.vault import REDACTED_CREDENTIAL

DATASET = "acme/retail-orders"
API_KEY = "kaggle-secret-key-value"

ORDERS_CSV = (
    "OrderID,Customer,Country,Quantity,UnitPrice,InternalNote\n"
    "1001,Zencart,United Kingdom,4,12.50,ignore-me\n"
    "1002,Northlane,Japan,2,61.40,ignore-me\n"
    "1003,Fuentes,Mexico,17,3.15,ignore-me\n"
    "1004,Brightform,United States,,18.70,ignore-me\n"
)


def _write_archive(cache_dir: Path, members: dict[str, str]) -> None:
    """Seed the connector's cache so no download is attempted."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    archive = cache_dir / f"{DATASET.replace('/', '__')}.zip"
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zip_file:
        for name, content in members.items():
            zip_file.writestr(name, content)
    archive.write_bytes(buffer.getvalue())


def _connector(cache_dir: Path, **overrides: Any) -> KaggleConnector:
    kwargs: dict[str, Any] = {
        "dataset": DATASET,
        "username": "ada",
        "api_key": API_KEY,
        "cache_dir": str(cache_dir),
    }
    kwargs.update(overrides)
    return KaggleConnector(**kwargs)


# ── construction ─────────────────────────────────────────────────────────


def test_dataset_must_be_owner_slug(tmp_path: Path) -> None:
    with pytest.raises(ConnectorError, match="owner/dataset-slug"):
        _connector(tmp_path, dataset="just-a-slug")


# ── schema ───────────────────────────────────────────────────────────────


def test_discover_schema_infers_types_from_the_archive(tmp_path: Path) -> None:
    _write_archive(tmp_path, {"orders.csv": ORDERS_CSV})
    schema = _connector(tmp_path).discover_schema()

    by_name = {column.name: column for column in schema}
    assert list(by_name) == [
        "OrderID",
        "Customer",
        "Country",
        "Quantity",
        "UnitPrice",
        "InternalNote",
    ]
    assert by_name["OrderID"].data_type == "integer"
    assert by_name["UnitPrice"].data_type == "float"
    assert by_name["Country"].data_type == "string"
    # One row has an empty Quantity, so the column is nullable.
    assert by_name["Quantity"].nullable is True
    assert by_name["Customer"].nullable is False


def test_columns_projection_narrows_the_schema(tmp_path: Path) -> None:
    _write_archive(tmp_path, {"orders.csv": ORDERS_CSV})
    connector = _connector(
        tmp_path, columns=["OrderID", "Customer", "Country", "Quantity", "UnitPrice"]
    )

    assert [column.name for column in connector.discover_schema()] == [
        "OrderID",
        "Customer",
        "Country",
        "Quantity",
        "UnitPrice",
    ]


def test_unknown_projected_column_is_reported_with_what_is_available(tmp_path: Path) -> None:
    _write_archive(tmp_path, {"orders.csv": ORDERS_CSV})
    connector = _connector(tmp_path, columns=["OrderID", "Revenue"])

    with pytest.raises(ConnectorError) as caught:
        connector.discover_schema()
    assert "Revenue" in str(caught.value)
    assert "OrderID" in str(caught.value)  # lists what the dataset does have


# ── reading ──────────────────────────────────────────────────────────────


def test_read_chunks_streams_in_bounded_batches(tmp_path: Path) -> None:
    _write_archive(tmp_path, {"orders.csv": ORDERS_CSV})
    batches = list(_connector(tmp_path).read_chunks(chunk_size=3))

    assert [batch.records_in_batch for batch in batches] == [3, 1]
    assert [batch.batch_index for batch in batches] == [0, 1]
    assert batches[0].records[0]["Customer"] == "Zencart"


def test_read_chunks_applies_the_projection(tmp_path: Path) -> None:
    _write_archive(tmp_path, {"orders.csv": ORDERS_CSV})
    connector = _connector(tmp_path, columns=["OrderID", "Customer", "Quantity"])

    record = next(iter(connector.read_chunks(chunk_size=10))).records[0]
    assert record == {"OrderID": "1001", "Customer": "Zencart", "Quantity": "4"}
    assert "InternalNote" not in record


def test_start_batch_resumes_without_replaying(tmp_path: Path) -> None:
    _write_archive(tmp_path, {"orders.csv": ORDERS_CSV})
    batches = list(_connector(tmp_path).read_chunks(chunk_size=2, start_batch=1))

    assert [batch.batch_index for batch in batches] == [1]
    assert batches[0].records[0]["OrderID"] == "1003"


def test_chunk_size_must_be_positive(tmp_path: Path) -> None:
    _write_archive(tmp_path, {"orders.csv": ORDERS_CSV})
    with pytest.raises(ValueError, match="chunk_size"):
        list(_connector(tmp_path).read_chunks(chunk_size=0))


# ── choosing a member ────────────────────────────────────────────────────


def test_several_csvs_without_a_choice_is_refused_not_guessed(tmp_path: Path) -> None:
    _write_archive(tmp_path, {"orders.csv": ORDERS_CSV, "returns.csv": ORDERS_CSV})

    with pytest.raises(ConnectorError) as caught:
        _connector(tmp_path).discover_schema()
    assert "config['file']" in str(caught.value)
    assert "returns.csv" in str(caught.value)


def test_named_file_selects_the_member(tmp_path: Path) -> None:
    other = "Ref,Label\n1,a\n"
    _write_archive(tmp_path, {"orders.csv": ORDERS_CSV, "lookup.csv": other})

    schema = _connector(tmp_path, file="lookup.csv").discover_schema()
    assert [column.name for column in schema] == ["Ref", "Label"]


def test_named_file_that_is_absent_lists_the_alternatives(tmp_path: Path) -> None:
    _write_archive(tmp_path, {"orders.csv": ORDERS_CSV})

    with pytest.raises(ConnectorError) as caught:
        _connector(tmp_path, file="missing.csv").discover_schema()
    assert "orders.csv" in str(caught.value)


def test_archive_without_a_csv_is_reported(tmp_path: Path) -> None:
    _write_archive(tmp_path, {"readme.txt": "nothing to see"})

    with pytest.raises(ConnectorError, match="no CSV"):
        _connector(tmp_path).discover_schema()


# ── network paths ────────────────────────────────────────────────────────


class _StubResponse:
    def __init__(self, status_code: int, body: bytes = b"") -> None:
        self.status_code = status_code
        self._body = body

    def __enter__(self) -> _StubResponse:
        return self

    def __exit__(self, *_: object) -> None:
        return None

    def iter_bytes(self, chunk_size: int = 0) -> Any:
        yield self._body

    def raise_for_status(self) -> None:
        if self.status_code >= 400:
            raise httpx.HTTPStatusError("boom", request=None, response=None)  # type: ignore[arg-type]


def test_forbidden_download_explains_the_terms_acceptance(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(httpx, "stream", lambda *a, **k: _StubResponse(403))

    with pytest.raises(ConnectorError) as caught:
        _connector(tmp_path).discover_schema()
    assert "terms" in str(caught.value)


def test_missing_dataset_is_reported(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(httpx, "stream", lambda *a, **k: _StubResponse(404))

    with pytest.raises(ConnectorError, match="not found"):
        _connector(tmp_path).discover_schema()


def test_transport_failure_never_leaks_the_api_key(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def explode(*_: object, **__: object) -> None:
        raise httpx.ConnectError(f"failed talking to kaggle with key {API_KEY}")

    monkeypatch.setattr(httpx, "stream", explode)

    with pytest.raises(ConnectorError) as caught:
        _connector(tmp_path).discover_schema()
    message = str(caught.value)
    assert API_KEY not in message
    assert REDACTED_CREDENTIAL in message


def test_download_writes_the_archive_once(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as zip_file:
        zip_file.writestr("orders.csv", ORDERS_CSV)
    payload = buffer.getvalue()

    calls = {"count": 0}

    def stream(*_: object, **__: object) -> _StubResponse:
        calls["count"] += 1
        return _StubResponse(200, payload)

    monkeypatch.setattr(httpx, "stream", stream)

    connector = _connector(tmp_path)
    connector.discover_schema()
    list(connector.read_chunks(chunk_size=100))

    # Second call reads the cached archive rather than downloading again.
    assert calls["count"] == 1


def test_test_connection_reports_rejected_credentials(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(httpx, "get", lambda *a, **k: _StubResponse(401))
    result = _connector(tmp_path).test_connection()

    assert result.ok is False
    assert "401" in result.message


def test_test_connection_succeeds_with_a_valid_token(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(httpx, "get", lambda *a, **k: _StubResponse(200))
    result = _connector(tmp_path).test_connection()

    assert result.ok is True
    assert "ada" in result.message
