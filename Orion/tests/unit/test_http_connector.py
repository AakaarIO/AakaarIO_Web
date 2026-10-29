"""HTTP connector: plain and zipped CSV bodies, projection, and failures.

The connector caches its download, so seeding the cache exercises the real
parsing path with no network; the fetch itself is tested with `httpx` stubbed.
"""

from __future__ import annotations

import hashlib
import io
import zipfile
from pathlib import Path
from typing import Any

import httpx
import pytest as _pytest


@_pytest.fixture(autouse=True)
def _route_guard_to_httpx_stub(monkeypatch: _pytest.MonkeyPatch) -> None:
    """The connector fetches through shared.net.egress (tested on its own in
    test_egress_and_paths); here it is routed to the httpx stubs these tests
    install, so they keep testing the connector's own behaviour."""
    from contextlib import contextmanager

    from apps.databelt_api.connectors import http_connector
    from shared.net.egress import EgressError

    @contextmanager
    def stream(method, url, **kw):
        try:
            ctx = httpx.stream(method, url, follow_redirects=True, timeout=kw.get("timeout"))
            with ctx as response:
                yield response
        except httpx.HTTPError as exc:
            raise EgressError(f"request failed: {exc}") from exc

    def request(method, url, *, headers=None, timeout=None, max_bytes=None, **_):
        try:
            r = (httpx.head(url, follow_redirects=True, timeout=timeout) if method == "HEAD"
                 else httpx.get(url, follow_redirects=True, timeout=timeout, headers=headers))
        except httpx.HTTPError as exc:
            raise EgressError(str(exc)) from exc
        return r.status_code, {}, b""

    monkeypatch.setattr(http_connector, "guarded_stream", stream)
    monkeypatch.setattr(http_connector, "guarded_request", request)
import pytest

from apps.databelt_api.connectors.base import ConnectorError
from apps.databelt_api.connectors.http_connector import HttpCsvConnector

URL = "https://example.com/data/sales.csv"

SALES_CSV = (
    "Invoice ID,City,Product line,Unit price,Quantity,Total\n"
    "750-67-8428,Yangon,Health and beauty,74.69,7,548.97\n"
    "226-31-3081,Naypyitaw,Electronic accessories,15.28,5,80.22\n"
    "631-41-3108,Yangon,Home and lifestyle,46.33,7,340.53\n"
    "123-19-1176,Mandalay,Sports and travel,58.22,8,489.05\n"
)


def _seed(cache_dir: Path, body: bytes, url: str = URL) -> None:
    """Write the cache entry the connector would have downloaded."""
    cache_dir.mkdir(parents=True, exist_ok=True)
    digest = hashlib.sha256(url.encode()).hexdigest()[:16]
    (cache_dir / f"{digest}.data").write_bytes(body)


def _zipped(members: dict[str, str]) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zip_file:
        for name, content in members.items():
            zip_file.writestr(name, content)
    return buffer.getvalue()


def _connector(cache_dir: Path, **overrides: Any) -> HttpCsvConnector:
    kwargs: dict[str, Any] = {"url": URL, "cache_dir": str(cache_dir)}
    kwargs.update(overrides)
    return HttpCsvConnector(**kwargs)


# ── construction ─────────────────────────────────────────────────────────


@pytest.mark.parametrize("bad", ["ftp://example.com/x.csv", "/local/path.csv", "example.com/x.csv"])
def test_url_must_be_http(tmp_path: Path, bad: str) -> None:
    with pytest.raises(ConnectorError, match="http"):
        _connector(tmp_path, url=bad)


# ── plain CSV ────────────────────────────────────────────────────────────


def test_discover_schema_types_a_plain_csv(tmp_path: Path) -> None:
    _seed(tmp_path, SALES_CSV.encode())
    by_name = {c.name: c for c in _connector(tmp_path).discover_schema()}

    assert list(by_name) == [
        "Invoice ID",
        "City",
        "Product line",
        "Unit price",
        "Quantity",
        "Total",
    ]
    assert by_name["Unit price"].data_type == "float"
    assert by_name["Quantity"].data_type == "integer"
    assert by_name["City"].data_type == "string"


def test_read_chunks_streams_in_batches(tmp_path: Path) -> None:
    _seed(tmp_path, SALES_CSV.encode())
    batches = list(_connector(tmp_path).read_chunks(chunk_size=3))

    assert [b.records_in_batch for b in batches] == [3, 1]
    assert batches[0].records[0]["City"] == "Yangon"


def test_projection_narrows_rows_and_schema(tmp_path: Path) -> None:
    _seed(tmp_path, SALES_CSV.encode())
    connector = _connector(tmp_path, columns=["City", "Product line", "Quantity", "Total"])

    assert [c.name for c in connector.discover_schema()] == [
        "City",
        "Product line",
        "Quantity",
        "Total",
    ]
    record = next(iter(connector.read_chunks(chunk_size=10))).records[0]
    assert record == {
        "City": "Yangon",
        "Product line": "Health and beauty",
        "Quantity": "7",
        "Total": "548.97",
    }


def test_unknown_column_lists_what_exists(tmp_path: Path) -> None:
    _seed(tmp_path, SALES_CSV.encode())
    with pytest.raises(ConnectorError) as caught:
        _connector(tmp_path, columns=["Profit"]).discover_schema()
    assert "Profit" in str(caught.value)
    assert "City" in str(caught.value)


def test_start_batch_resumes(tmp_path: Path) -> None:
    _seed(tmp_path, SALES_CSV.encode())
    batches = list(_connector(tmp_path).read_chunks(chunk_size=2, start_batch=1))
    assert [b.batch_index for b in batches] == [1]


# ── zipped CSV ───────────────────────────────────────────────────────────


def test_zip_body_is_detected_from_its_bytes_not_the_url(tmp_path: Path) -> None:
    # The URL still ends in .csv — the content is what decides.
    _seed(tmp_path, _zipped({"sales.csv": SALES_CSV}))
    assert [c.name for c in _connector(tmp_path).discover_schema()][:2] == ["Invoice ID", "City"]


def test_ambiguous_archive_is_refused(tmp_path: Path) -> None:
    _seed(tmp_path, _zipped({"a.csv": SALES_CSV, "b.csv": SALES_CSV}))
    with pytest.raises(ConnectorError) as caught:
        _connector(tmp_path).discover_schema()
    assert "config['file']" in str(caught.value)


def test_named_member_is_selected(tmp_path: Path) -> None:
    _seed(tmp_path, _zipped({"a.csv": SALES_CSV, "b.csv": "X,Y\n1,2\n"}))
    schema = _connector(tmp_path, file="b.csv").discover_schema()
    assert [c.name for c in schema] == ["X", "Y"]


def test_archive_without_csv_is_reported(tmp_path: Path) -> None:
    _seed(tmp_path, _zipped({"notes.txt": "hello"}))
    with pytest.raises(ConnectorError, match="no CSV"):
        _connector(tmp_path).discover_schema()


# ── network ──────────────────────────────────────────────────────────────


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


def test_http_error_status_is_reported(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(httpx, "stream", lambda *a, **k: _StubResponse(404))
    with pytest.raises(ConnectorError, match="404"):
        _connector(tmp_path).discover_schema()


def test_transport_failure_is_reported(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    def explode(*_: object, **__: object) -> None:
        raise httpx.ConnectError("name resolution failed")

    monkeypatch.setattr(httpx, "stream", explode)
    with pytest.raises(ConnectorError, match="could not fetch"):
        _connector(tmp_path).discover_schema()


def test_download_happens_once(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    calls = {"n": 0}

    def stream(*_: object, **__: object) -> _StubResponse:
        calls["n"] += 1
        return _StubResponse(200, SALES_CSV.encode())

    monkeypatch.setattr(httpx, "stream", stream)
    connector = _connector(tmp_path)
    connector.discover_schema()
    list(connector.read_chunks(chunk_size=100))

    assert calls["n"] == 1


def test_test_connection_falls_back_to_get_when_head_is_refused(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(httpx, "head", lambda *a, **k: _StubResponse(405))
    monkeypatch.setattr(httpx, "get", lambda *a, **k: _StubResponse(206))

    result = _connector(tmp_path).test_connection()
    assert result.ok is True


def test_test_connection_reports_a_dead_url(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(httpx, "head", lambda *a, **k: _StubResponse(404))
    monkeypatch.setattr(httpx, "get", lambda *a, **k: _StubResponse(404))

    result = _connector(tmp_path).test_connection()
    assert result.ok is False
    assert "404" in result.message
