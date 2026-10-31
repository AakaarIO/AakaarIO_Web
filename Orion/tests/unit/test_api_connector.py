"""REST API connector: auth placement, record extraction, pagination and
the failure paths that must never leak the key.

`httpx.get` is stubbed, so every real code path runs without a network.
"""

from __future__ import annotations

from typing import Any

import httpx
import pytest

from apps.databelt_api.connectors.api_connector import (
    ApiConnector,
    extract_records,
    flatten,
)
from apps.databelt_api.connectors.base import ConnectorError
from shared.security.vault import REDACTED_CREDENTIAL

URL = "https://api.example.gov/v1/datasets"
KEY = "super-secret-api-key"


@pytest.fixture(autouse=True)
def _route_guard_to_httpx_stub(monkeypatch: pytest.MonkeyPatch) -> None:
    """The connector fetches through shared.net.egress (tested on its own in
    test_egress_and_paths); here it is routed to the httpx.get stub these
    tests install, so they keep testing the connector's own behaviour."""
    import json as _json

    from apps.databelt_api.connectors import api_connector
    from shared.net.egress import EgressError

    def guarded(method: str, url: str, *, params=None, headers=None, timeout=None, max_bytes=None, **_: Any):
        try:
            r = httpx.get(url, params=params, headers=headers, timeout=timeout)
        except httpx.HTTPError as exc:
            raise EgressError(f"request failed: {exc}") from exc
        payload = getattr(r, "payload", None)
        body = _json.dumps(payload).encode() if payload is not None else str(getattr(r, "text", "")).encode()
        return r.status_code, {}, body

    monkeypatch.setattr(api_connector, "guarded_request", guarded)

PAGE = {
    "status": "ok",
    "response": {
        "docs": [
            {"id": 1, "name": "Alpha", "location": {"city": "Yangon", "code": 95}, "ok": True},
            {"id": 2, "name": "Beta", "location": {"city": "Berlin", "code": 49}, "ok": False},
        ]
    },
}


class _Stub:
    """Records what the connector asked for, and replays a canned response."""

    def __init__(self, payload: Any = None, status_code: int = 200, text: str = "") -> None:
        self.payload = payload
        self.status_code = status_code
        self.text = text or "response body"
        self.calls: list[dict[str, Any]] = []

    def __call__(self, url: str, **kwargs: Any) -> _Stub:
        self.calls.append({"url": url, **kwargs})
        return self

    def json(self) -> Any:
        if self.payload is None:
            raise ValueError("not json")
        return self.payload


def _connector(**overrides: Any) -> ApiConnector:
    kwargs: dict[str, Any] = {"url": URL}
    kwargs.update(overrides)
    return ApiConnector(**kwargs)


# ── helpers ──────────────────────────────────────────────────────────────


def test_flatten_uses_dotted_keys_and_keeps_lists_whole() -> None:
    flat = flatten({"a": 1, "b": {"c": 2, "d": {"e": 3}}, "tags": ["x", "y"]})
    assert flat == {"a": 1, "b.c": 2, "b.d.e": 3, "tags": ["x", "y"]}


def test_records_path_navigates_the_response() -> None:
    records = extract_records(PAGE, "response.docs")
    assert [r["name"] for r in records] == ["Alpha", "Beta"]
    assert records[0]["location.city"] == "Yangon"


def test_missing_records_path_is_reported_with_where_it_stopped() -> None:
    with pytest.raises(ConnectorError) as caught:
        extract_records(PAGE, "response.rows")
    assert "rows" in str(caught.value)


def test_without_a_path_the_first_list_is_found() -> None:
    assert len(extract_records(PAGE, None)) == 2


def test_a_bare_list_response_works() -> None:
    assert extract_records([{"a": 1}, {"a": 2}], None) == [{"a": 1}, {"a": 2}]


def test_a_single_object_is_a_one_row_dataset() -> None:
    assert extract_records({"a": 1, "b": {"c": 2}}, None) == [{"a": 1, "b.c": 2}]


# ── configuration ────────────────────────────────────────────────────────


def test_url_must_be_http() -> None:
    with pytest.raises(ConnectorError, match="http"):
        _connector(url="ftp://example.com/data")


def test_auth_type_is_validated() -> None:
    with pytest.raises(ConnectorError, match="auth_type"):
        _connector(auth_type="magic", api_key=KEY)


def test_named_auth_requires_a_name() -> None:
    with pytest.raises(ConnectorError, match="auth_name"):
        _connector(auth_type="header", api_key=KEY)


def test_auth_requires_a_key() -> None:
    with pytest.raises(ConnectorError, match="API key"):
        _connector(auth_type="bearer")


# ── where the key goes ───────────────────────────────────────────────────


def test_bearer_key_goes_in_the_authorization_header(monkeypatch: pytest.MonkeyPatch) -> None:
    stub = _Stub(PAGE)
    monkeypatch.setattr(httpx, "get", stub)
    _connector(api_key=KEY, auth_type="bearer", records_path="response.docs").test_connection()

    assert stub.calls[0]["headers"]["Authorization"] == f"Bearer {KEY}"


def test_header_key_goes_in_the_named_header(monkeypatch: pytest.MonkeyPatch) -> None:
    stub = _Stub(PAGE)
    monkeypatch.setattr(httpx, "get", stub)
    _connector(
        api_key=KEY, auth_type="header", auth_name="X-API-Key", records_path="response.docs"
    ).test_connection()

    assert stub.calls[0]["headers"]["X-API-Key"] == KEY


def test_query_key_goes_in_the_named_parameter(monkeypatch: pytest.MonkeyPatch) -> None:
    """data.gov's convention: ?api_key=…"""
    stub = _Stub(PAGE)
    monkeypatch.setattr(httpx, "get", stub)
    _connector(
        api_key=KEY, auth_type="query", auth_name="api_key", records_path="response.docs"
    ).test_connection()

    assert stub.calls[0]["params"]["api_key"] == KEY
    assert "Authorization" not in stub.calls[0]["headers"]


def test_open_endpoint_sends_no_credential(monkeypatch: pytest.MonkeyPatch) -> None:
    stub = _Stub(PAGE)
    monkeypatch.setattr(httpx, "get", stub)
    _connector(records_path="response.docs").test_connection()

    assert "Authorization" not in stub.calls[0]["headers"]
    assert stub.calls[0]["params"] == {}


# ── schema ───────────────────────────────────────────────────────────────


def test_schema_uses_real_json_types(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(httpx, "get", _Stub(PAGE))
    schema = {c.name: c for c in _connector(records_path="response.docs").discover_schema()}

    assert schema["id"].data_type == "integer"
    assert schema["name"].data_type == "string"
    assert schema["ok"].data_type == "boolean"
    assert schema["location.code"].data_type == "integer"


def test_schema_is_the_union_of_keys_across_the_sample(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # JSON APIs omit keys rather than sending nulls.
    monkeypatch.setattr(httpx, "get", _Stub([{"a": 1}, {"a": 2, "b": "x"}]))
    schema = {c.name: c for c in _connector().discover_schema()}

    assert set(schema) == {"a", "b"}
    assert schema["b"].nullable is True
    assert schema["a"].nullable is False


def test_unknown_projected_field_lists_what_exists(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(httpx, "get", _Stub(PAGE))
    with pytest.raises(ConnectorError) as caught:
        _connector(records_path="response.docs", columns=["nope"]).discover_schema()
    assert "nope" in str(caught.value)
    assert "name" in str(caught.value)


def test_empty_response_has_no_schema(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(httpx, "get", _Stub([]))
    with pytest.raises(ConnectorError, match="no records"):
        _connector().discover_schema()


# ── reading ──────────────────────────────────────────────────────────────


def test_read_chunks_projects_and_batches(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(httpx, "get", _Stub(PAGE))
    batches = list(
        _connector(records_path="response.docs", columns=["id", "location.city"]).read_chunks(
            chunk_size=1
        )
    )

    assert [b.records_in_batch for b in batches] == [1, 1]
    assert batches[0].records[0] == {"id": 1, "location.city": "Yangon"}


def test_pagination_stops_at_the_first_empty_page(monkeypatch: pytest.MonkeyPatch) -> None:
    pages = [[{"id": 1}], [{"id": 2}], []]
    calls: list[int] = []

    class Paged(_Stub):
        def __call__(self, url: str, **kwargs: Any) -> Paged:
            calls.append(kwargs["params"]["page"])
            self.payload = pages[min(len(calls) - 1, len(pages) - 1)]
            return self

    monkeypatch.setattr(httpx, "get", Paged())
    records = [
        record
        for batch in _connector(page_param="page", max_pages=10).read_chunks(chunk_size=50)
        for record in batch.records
    ]

    assert [r["id"] for r in records] == [1, 2]
    assert calls == [1, 2, 3]  # stopped after the empty third page


def test_max_pages_caps_the_walk(monkeypatch: pytest.MonkeyPatch) -> None:
    stub = _Stub([{"id": 1}])  # never returns an empty page
    monkeypatch.setattr(httpx, "get", stub)
    list(_connector(page_param="page", max_pages=3).read_chunks(chunk_size=50))

    assert len(stub.calls) == 3


def test_page_size_parameter_is_sent(monkeypatch: pytest.MonkeyPatch) -> None:
    stub = _Stub([])
    monkeypatch.setattr(httpx, "get", stub)
    list(
        _connector(page_param="page", page_size_param="per_page", page_size=250).read_chunks(
            chunk_size=10
        )
    )

    assert stub.calls[0]["params"]["per_page"] == 250


def test_chunk_size_must_be_positive() -> None:
    with pytest.raises(ValueError, match="chunk_size"):
        list(_connector().read_chunks(chunk_size=0))


# ── failures ─────────────────────────────────────────────────────────────


def test_rejected_credentials_are_explained(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(httpx, "get", _Stub(status_code=401))
    result = _connector(api_key=KEY, auth_type="bearer").test_connection()

    assert result.ok is False
    assert "401" in result.message


def test_server_error_includes_the_status(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(httpx, "get", _Stub(status_code=500, text="boom"))
    with pytest.raises(ConnectorError, match="500"):
        _connector().discover_schema()


def test_non_json_response_points_at_the_http_connector(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(httpx, "get", _Stub(payload=None))
    with pytest.raises(ConnectorError, match="not JSON"):
        _connector().discover_schema()


def test_transport_failure_never_leaks_the_key(monkeypatch: pytest.MonkeyPatch) -> None:
    def explode(*_: object, **__: object) -> None:
        raise httpx.ConnectError(f"tls failure while sending key {KEY}")

    monkeypatch.setattr(httpx, "get", explode)
    with pytest.raises(ConnectorError) as caught:
        _connector(api_key=KEY, auth_type="bearer").discover_schema()

    assert KEY not in str(caught.value)
    assert REDACTED_CREDENTIAL in str(caught.value)


def test_error_body_never_leaks_the_key(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(httpx, "get", _Stub(status_code=500, text=f"bad key: {KEY}"))
    with pytest.raises(ConnectorError) as caught:
        _connector(api_key=KEY, auth_type="bearer").discover_schema()

    assert KEY not in str(caught.value)


def test_numeric_path_segment_indexes_a_list() -> None:
    """The World Bank answers with [metadata, [rows]]."""
    payload = [{"page": 1, "total": 2}, [{"id": "ABW", "name": "Aruba"}]]
    assert extract_records(payload, "1") == [{"id": "ABW", "name": "Aruba"}]


def test_out_of_range_index_is_reported() -> None:
    with pytest.raises(ConnectorError, match="records_path"):
        extract_records([{"a": 1}], "5")
