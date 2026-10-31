"""Tenant-chosen destinations and paths (security review F3, F4, F12, F25, F26).
No internet: a local HTTP server stands in for "public" hosts where needed."""

from __future__ import annotations

import ipaddress
import threading
import uuid
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

from apps.databelt_api.connectors.api_connector import ApiConnector
from apps.databelt_api.connectors.base import ConnectorError
from apps.databelt_api.connectors.http_connector import HttpCsvConnector
from apps.databelt_api.connectors.kaggle_connector import KaggleConnector
from apps.databelt_api.connectors.postgres_connector import PostgresConnector
from apps.databelt_api.connectors.s3_connector import S3Connector
from shared.net import egress
from shared.net.egress import EgressError, guarded_request


@pytest.fixture(autouse=True)
def _strict(monkeypatch):
    from shared.config.settings import get_settings

    monkeypatch.delenv("ORION_ALLOW_PRIVATE_EGRESS", raising=False)
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


class _Server:
    def __init__(self, handler):
        self.httpd = HTTPServer(("127.0.0.1", 0), handler)
        self.port = self.httpd.server_address[1]
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def close(self):
        self.httpd.shutdown()


def _handler(routes, seen):
    class H(BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            seen.append((self.path, dict(self.headers)))
            status, headers, body = routes(self.path)
            self.send_response(status)
            for k, v in headers.items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, *a):
            pass

    return H


@pytest.mark.parametrize("url", ["http://127.0.0.1/", "http://169.254.169.254/latest/meta-data/", "http://10.0.0.5/", "http://[::1]/",
                                 "http://100.64.0.1/", "http://0.0.0.0/", "file:///etc/passwd", "http://user:pw@example.com/"])
def test_private_metadata_and_odd_urls_are_refused(url):
    with pytest.raises(EgressError):
        guarded_request("GET", url, timeout=2)


def test_a_redirect_to_the_metadata_service_is_refused(monkeypatch):
    """Loopback stands in for a public host here; the hop it redirects to is still checked."""
    monkeypatch.setattr(egress, "_bad", lambda ip: not ip.is_loopback and (ip.is_link_local or ip.is_private))
    seen = []
    srv = _Server(_handler(lambda p: (302, {"Location": "http://169.254.169.254/latest/meta-data/"}, b""), seen))
    try:
        with pytest.raises(EgressError, match="private or reserved"):
            guarded_request("GET", f"http://127.0.0.1:{srv.port}/start", timeout=3)
    finally:
        srv.close()


def test_credentials_do_not_follow_a_redirect_to_another_host(monkeypatch):
    import socket

    monkeypatch.setattr(egress, "_bad", lambda ip: False)
    real = socket.getaddrinfo
    monkeypatch.setattr(socket, "getaddrinfo", lambda host, *a, **k: real("127.0.0.1", *a, **k) if host == "other-host.test" else real(host, *a, **k))
    seen = []

    def routes(path):
        if path == "/start":
            return 302, {"Location": f"http://other-host.test:{srv.port}/landing"}, b""
        return 200, {}, b"ok"

    srv = _Server(_handler(routes, seen))
    try:
        status, _, body = guarded_request("GET", f"http://127.0.0.1:{srv.port}/start", headers={"Authorization": "Bearer tenant-key"}, timeout=3)
    finally:
        srv.close()
    assert status == 200 and body == b"ok"
    assert seen[0][1].get("Authorization") == "Bearer tenant-key"
    assert "Authorization" not in seen[1][1]


def test_response_size_is_capped(monkeypatch):
    monkeypatch.setattr(egress, "_bad", lambda ip: False)
    srv = _Server(_handler(lambda p: (200, {}, b"x" * 50_000), []))
    try:
        with pytest.raises(EgressError, match="larger"):
            guarded_request("GET", f"http://127.0.0.1:{srv.port}/", max_bytes=1024, timeout=3)
    finally:
        srv.close()


# ── connectors ────────────────────────────────────────────────────────────
def test_http_source_cannot_reach_internal_hosts():
    r = HttpCsvConnector(url="http://169.254.169.254/latest/meta-data/iam/").test_connection()
    assert not r.ok and "private or reserved" in r.message


def test_api_source_cannot_reach_internal_hosts():
    with pytest.raises(ConnectorError, match="private or reserved"):
        list(ApiConnector(url="http://127.0.0.1:8000/admin").read_chunks(chunk_size=10))


def test_postgres_source_cannot_reach_internal_hosts():
    r = PostgresConnector(host="127.0.0.1", port=5432, database="x", user="u", password="s3cret-pw", table="t").test_connection()
    assert not r.ok and "private or reserved" in r.message


@pytest.mark.parametrize("endpoint", ["http://169.254.169.254", "https://127.0.0.1:9000", "ftp://example.com"])
def test_s3_endpoint_must_be_public_https(endpoint):
    with pytest.raises(ConnectorError):
        S3Connector(bucket="b", key="k", access_key="a", secret_key="s", endpoint_url=endpoint)


def test_kaggle_never_sends_the_platform_token_elsewhere():
    with pytest.raises(ConnectorError):
        KaggleConnector(dataset="owner/data", username="u", api_key="platform-key", api_base="https://evil.example.com/api/v1")
    for bad in ("..\\..\\x/y", "owner/../../x", "/etc/passwd"):
        with pytest.raises(ConnectorError):
            KaggleConnector(dataset=bad, username="u", api_key="k")


def test_csv_sources_read_only_this_workspaces_uploads(tmp_path, monkeypatch):
    from apps.databelt_api.connectors.factory import csv_path
    from shared.config.settings import get_settings

    monkeypatch.setenv("ORION_CSV_IMPORTS_ROOT", str(tmp_path))
    get_settings.cache_clear()
    ws = uuid.uuid4()
    for bad in ("/etc/passwd", "../other/x.csv", "..", "C:\\Windows\\win.ini", "sub/dir.csv", ".env"):
        with pytest.raises(ConnectorError):
            csv_path(ws, bad)
    assert csv_path(ws, "abc123-orders.csv").startswith(str((tmp_path / str(ws)).resolve()))


def test_dataset_keys_cannot_leave_the_workspace(tmp_path, monkeypatch):
    from apps.databelt_api.lakehouse.paths import layer_path

    ws = uuid.uuid4()
    for bad in ("../other-ws/x", "a/../../b", "/abs", "x\\..\\y", "", "a//b"):
        with pytest.raises(ValueError):
            layer_path(ws, bad, "bronze")
    with pytest.raises(ValueError):
        layer_path(ws, "orders", "../gold")
    assert layer_path(ws, "shop/orders", "silver").endswith(f"/silver/{ws}/shop/orders")


def test_webhook_send_is_pinned_and_refuses_private_hosts():
    from shared.webhooks.sender import HttpSender, WebhookDeliveryError

    with pytest.raises(WebhookDeliveryError):
        HttpSender(timeout=2).post("http://127.0.0.1:9/hook", content=b"{}", headers={})


def test_ipv4_mapped_ipv6_is_checked_as_ipv4():
    assert egress._bad(ipaddress.ip_address("::ffff:169.254.169.254"))


def test_shared_clickhouse_is_not_used_for_tenants(monkeypatch, tmp_path):
    """F5: a configured ClickHouse is ignored unless the deployment is single-tenant."""
    from apps.databelt_api.warehouse.duckdb_adapter import DuckDBWarehouseAdapter
    from apps.databelt_api.warehouse.factory import build_adapter
    from shared.config.settings import get_settings

    monkeypatch.setenv("ORION_CLICKHOUSE_HOST", "clickhouse.internal")
    monkeypatch.setenv("ORION_LAKEHOUSE_BASE_URI", tmp_path.as_posix())
    get_settings.cache_clear()
    adapter = build_adapter(uuid.uuid4())
    try:
        assert isinstance(adapter, DuckDBWarehouseAdapter)
    finally:
        adapter.close()


def test_stream_topic_names_cannot_leave_the_broker_directory(tmp_path):
    """F22: topic and group names become file names in the file broker."""
    from shared.streaming.broker import BrokerError
    from shared.streaming.file_broker import FileStreamBroker

    broker = FileStreamBroker(str(tmp_path / "streams"))
    ws = uuid.uuid4().hex
    for bad in (f"cdc.{ws}.x/../../../evil", "..", "../x", "a\b", "", "x\n"):
        with pytest.raises(BrokerError):
            broker.publish(bad, key="k", payload={})
    with pytest.raises(BrokerError):
        broker.commit(f"cdc.{ws}.orders", group="../g", offset=1)
    broker.publish(f"cdc.{ws}.orders.dlq", key="k", payload={"a": 1})
    assert [m.payload for m in broker.read_from(f"cdc.{ws}.orders.dlq", offset=0)] == [{"a": 1}]
    assert not (tmp_path / "evil.ndjson").exists()
