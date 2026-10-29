"""REST API connector — pull records straight out of a JSON endpoint.

Most open-data publishers (data.gov, the UN, the World Bank, NASA, Kaggle's
own metadata API, and nearly every SaaS) expose JSON over HTTP and
authenticate with a single API key. They disagree about almost everything
else, so this connector is configuration over code:

  `auth_type`     where the key goes — `bearer` (Authorization: Bearer …),
                  `header` (a named header such as `X-API-Key`), `query` (a
                  query parameter such as data.gov's `api_key`), or `none`
                  for a genuinely open endpoint.
  `records_path`  a dotted path to the array inside the response, because
                  the rows are rarely at the top level: `data`, `results`,
                  `response.docs`, `value`. Left empty, the connector finds
                  the first list it can and uses that.
  `page_param`    the cursor/offset/page parameter, if the API paginates.
                  Without it, one request is made and that is the dataset.

Records are flattened to dotted keys (`address.city`) so a nested JSON
document lands as a flat row a SQL transform can select from.

global_rule 6: the key is a constructor argument, never logged, and every
error message is scrubbed of it before it can reach a Run row.
global_rule 8: pages are yielded as they arrive, so a paginated endpoint is
streamed rather than accumulated.
"""

from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import httpx

from shared.net.egress import EgressError, guarded_request

from apps.databelt_api.connectors.base import (
    ColumnSchema,
    ConnectionTestResult,
    Connector,
    ConnectorError,
    RecordBatch,
)
from apps.databelt_api.connectors.csv_connector import infer_column_type
from shared.security.vault import scrub_secret_values

REQUEST_TIMEOUT_SECONDS = 60.0
#: How many records to sample for type inference.
SCHEMA_SAMPLE_ROWS = 100
#: A hard stop, so a misconfigured cursor cannot loop forever.
MAX_PAGES_CEILING = 500

AuthType = str  # "none" | "bearer" | "header" | "query"


def flatten(record: Any, prefix: str = "") -> dict[str, Any]:
    """Flatten nested objects to dotted keys, leaving lists as-is.

    A list is kept whole (rather than exploded into `tags.0`, `tags.1`, …)
    because its length varies per record, and columns that appear for some
    rows and not others make a useless schema.
    """
    if not isinstance(record, dict):
        return {prefix or "value": record}
    flat: dict[str, Any] = {}
    for key, value in record.items():
        name = f"{prefix}.{key}" if prefix else str(key)
        if isinstance(value, dict):
            flat.update(flatten(value, name))
        else:
            flat[name] = value
    return flat


def _in_range(node: list[Any], part: str) -> bool:
    index = int(part)
    return -len(node) <= index < len(node)


def _first_list(payload: Any, depth: int = 0) -> list[Any] | None:
    """Find the first array in a response, for APIs whose shape is unknown."""
    if isinstance(payload, list):
        return payload
    if depth > 4 or not isinstance(payload, dict):
        return None
    for value in payload.values():
        found = _first_list(value, depth + 1)
        if found is not None:
            return found
    return None


def extract_records(payload: Any, records_path: str | None) -> list[dict[str, Any]]:
    """Pull the record array out of a decoded JSON response."""
    node: Any = payload
    if records_path:
        for part in records_path.split("."):
            if isinstance(node, dict) and part in node:
                node = node[part]
            # A numeric segment indexes a list: the World Bank, for one,
            # answers with [metadata, [rows]], where the rows are at "1".
            elif isinstance(node, list) and part.lstrip("-").isdigit() and _in_range(node, part):
                node = node[int(part)]
            else:
                raise ConnectorError(
                    f"records_path '{records_path}' does not exist in the response "
                    f"(stopped at '{part}')"
                )
    else:
        found = _first_list(payload)
        if found is None:
            # A single object is a perfectly good one-row dataset.
            return [flatten(payload)] if isinstance(payload, dict) else []
        node = found

    if isinstance(node, dict):
        return [flatten(node)]
    if not isinstance(node, list):
        raise ConnectorError(
            f"expected a list of records at '{records_path or 'the response root'}', "
            f"found {type(node).__name__}"
        )
    return [flatten(item) if isinstance(item, dict) else {"value": item} for item in node]


MAX_RESPONSE_BYTES = 50 * 1024 * 1024


class _Body:
    def __init__(self, status_code: int, content: bytes) -> None:
        self.status_code, self.content = status_code, content

    @property
    def text(self) -> str:
        return self.content.decode("utf-8", "replace")

    def json(self) -> Any:
        import json

        return json.loads(self.content)


class ApiConnector(Connector):
    def __init__(
        self,
        *,
        url: str,
        api_key: str | None = None,
        auth_type: AuthType = "none",
        auth_name: str | None = None,
        records_path: str | None = None,
        params: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
        page_param: str | None = None,
        page_size_param: str | None = None,
        page_size: int = 100,
        start_page: int = 1,
        max_pages: int = 20,
        columns: list[str] | None = None,
    ) -> None:
        if not url.lower().startswith(("http://", "https://")):
            raise ConnectorError(f"url must be http(s), got {url!r}")
        if auth_type not in ("none", "bearer", "header", "query"):
            raise ConnectorError(
                f"auth_type must be none, bearer, header or query — got {auth_type!r}"
            )
        if auth_type in ("header", "query") and not auth_name:
            raise ConnectorError(
                f"auth_type '{auth_type}' needs auth_name (the header or parameter the API expects)"
            )
        if auth_type != "none" and not api_key:
            raise ConnectorError(f"auth_type '{auth_type}' needs an API key")

        self._url = url
        self._api_key = api_key or ""
        self._auth_type = auth_type
        self._auth_name = auth_name
        self._records_path = records_path or None
        self._params = dict(params or {})
        self._headers = dict(headers or {})
        self._page_param = page_param or None
        self._page_size_param = page_size_param or None
        self._page_size = max(1, page_size)
        self._start_page = start_page
        self._max_pages = max(1, min(max_pages, MAX_PAGES_CEILING))
        self._columns = columns or None

    # ── plumbing ──────────────────────────────────────────────────────────

    def _scrub(self, text: str) -> str:
        return scrub_secret_values(text, [self._api_key]) if self._api_key else text

    def _request_args(self, page: int | None) -> tuple[dict[str, Any], dict[str, str]]:
        params: dict[str, Any] = dict(self._params)
        headers: dict[str, str] = dict(self._headers)

        if self._auth_type == "bearer":
            headers["Authorization"] = f"Bearer {self._api_key}"
        elif self._auth_type == "header" and self._auth_name:
            headers[self._auth_name] = self._api_key
        elif self._auth_type == "query" and self._auth_name:
            params[self._auth_name] = self._api_key

        if page is not None and self._page_param:
            params[self._page_param] = page
        if self._page_size_param:
            params[self._page_size_param] = self._page_size
        return params, headers

    def _fetch(self, page: int | None) -> Any:
        params, headers = self._request_args(page)
        # Through the egress guard (security review F4): public addresses only,
        # DNS-pinned, redirects re-checked and stripped of credentials, size capped.
        try:
            status_code, _, body_bytes = guarded_request(
                "GET", self._url, params=params, headers=headers, timeout=REQUEST_TIMEOUT_SECONDS, max_bytes=MAX_RESPONSE_BYTES,
            )
        except EgressError as exc:
            raise ConnectorError(self._scrub(f"could not reach {self._url}: {exc}")) from exc
        response = _Body(status_code, body_bytes)

        if response.status_code in (401, 403):
            raise ConnectorError(
                f"the API rejected the credentials (HTTP {response.status_code}). "
                "Check the key, and that auth_type matches how this API expects it."
            )
        if response.status_code >= 400:
            body = self._scrub(response.text[:200])
            raise ConnectorError(f"{self._url} returned HTTP {response.status_code}: {body}")

        try:
            return response.json()
        except ValueError as exc:
            raise ConnectorError(
                "the response was not JSON — use the HTTP connector for a CSV endpoint"
            ) from exc

    def _project(self, record: dict[str, Any]) -> dict[str, Any]:
        if self._columns is None:
            return record
        return {name: record.get(name) for name in self._columns}

    def _pages(self) -> Iterator[list[dict[str, Any]]]:
        """Yield one page of records at a time."""
        if not self._page_param:
            yield extract_records(self._fetch(None), self._records_path)
            return

        for offset in range(self._max_pages):
            page = self._start_page + offset
            records = extract_records(self._fetch(page), self._records_path)
            if not records:
                return  # an empty page is the end of the data
            yield records

    # ── Connector ─────────────────────────────────────────────────────────

    def test_connection(self) -> ConnectionTestResult:
        try:
            records = extract_records(
                self._fetch(self._start_page if self._page_param else None),
                self._records_path,
            )
        except ConnectorError as exc:
            return ConnectionTestResult(ok=False, message=self._scrub(str(exc)))

        if not records:
            return ConnectionTestResult(
                ok=True, message="Reached the API, but it returned no records"
            )
        return ConnectionTestResult(
            ok=True,
            message=f"{len(records)} records in the first page, {len(records[0])} fields each",
        )

    def discover_schema(self) -> list[ColumnSchema]:
        sample = extract_records(
            self._fetch(self._start_page if self._page_param else None), self._records_path
        )[:SCHEMA_SAMPLE_ROWS]
        if not sample:
            raise ConnectorError("the API returned no records, so there is no schema to read")

        # A JSON API may omit keys rather than send nulls, so the column set
        # is the union across the sample, not just the first record's keys.
        names: list[str] = []
        for record in sample:
            for key in record:
                if key not in names:
                    names.append(key)

        wanted = self._columns or names
        missing = [name for name in wanted if name not in names]
        if missing:
            raise ConnectorError(
                f"fields not present in the response: {', '.join(missing)}. "
                f"Available: {', '.join(names)}"
            )

        columns: list[ColumnSchema] = []
        for name in wanted:
            values = [record.get(name) for record in sample]
            present = [value for value in values if value is not None]
            columns.append(
                ColumnSchema(
                    name=name,
                    data_type=_json_column_type(present),
                    nullable=len(present) < len(values),
                )
            )
        return columns

    def read_chunks(self, *, chunk_size: int, start_batch: int = 0) -> Iterator[RecordBatch]:
        if chunk_size < 1:
            raise ValueError("chunk_size must be at least 1")

        batch: list[dict[str, Any]] = []
        batch_index = 0
        for page in self._pages():
            for record in page:
                batch.append(self._project(record))
                if len(batch) >= chunk_size:
                    if batch_index >= start_batch:
                        yield RecordBatch(records=list(batch), batch_index=batch_index)
                    batch = []
                    batch_index += 1

        if batch and batch_index >= start_batch:
            yield RecordBatch(records=batch, batch_index=batch_index)


def _json_column_type(values: list[Any]) -> str:
    """JSON carries real types, so use them — falling back to the CSV
    inference only for values that arrived as strings."""
    if not values:
        return "string"
    if all(isinstance(value, bool) for value in values):
        return "boolean"
    if all(isinstance(value, int) and not isinstance(value, bool) for value in values):
        return "integer"
    if all(isinstance(value, int | float) and not isinstance(value, bool) for value in values):
        return "float"
    if all(isinstance(value, str) for value in values):
        return infer_column_type([str(value) for value in values])
    return "string"


__all__ = ["ApiConnector", "extract_records", "flatten"]
