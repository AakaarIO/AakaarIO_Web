"""A credential must never appear in a connector's output, even on a failed
connection test (global_rule 6, Phase 4 acceptance criterion).

`scrub_secret_values` itself is tested directly (deterministic, no I/O).
Each connector's failure path is then exercised against a *mocked* client
that raises an exception whose message embeds the real secret — exactly the
shape of a real driver/SDK error (a DSN or auth header echoed back) — and we
assert the secret is absent from everything the connector returns. Mocking
only the network I/O (not the redaction logic under test) keeps this
deterministic rather than depending on real Postgres/S3 being reachable.
"""

from __future__ import annotations

from unittest.mock import MagicMock, patch

import psycopg
import pytest
from botocore.exceptions import ClientError

from apps.databelt_api.connectors.postgres_connector import PostgresConnector
from apps.databelt_api.connectors.s3_connector import S3Connector
from shared.security.vault import REDACTED_CREDENTIAL, scrub_secret_values


@pytest.fixture(autouse=True)
def _public_db_host(monkeypatch: pytest.MonkeyPatch) -> None:
    # The egress check (tested in test_egress_and_paths) would refuse the
    # unresolvable test host; these tests are about redacting driver errors.
    monkeypatch.setattr("shared.net.egress.check_host", lambda host, port: "203.0.113.10")

# ── scrub_secret_values itself ─────────────────────────────────────────────


def test_scrub_replaces_every_occurrence() -> None:
    text = "connection failed for password=hunter2; retry with password=hunter2"
    scrubbed = scrub_secret_values(text, ["hunter2"])
    assert "hunter2" not in scrubbed
    assert scrubbed.count(REDACTED_CREDENTIAL) == 2


def test_scrub_handles_multiple_distinct_secrets() -> None:
    text = "user=admin key=AKIA1234 secret=wJalrXUtnFEMI"
    scrubbed = scrub_secret_values(text, ["AKIA1234", "wJalrXUtnFEMI"])
    assert "AKIA1234" not in scrubbed
    assert "wJalrXUtnFEMI" not in scrubbed


def test_scrub_ignores_empty_secrets() -> None:
    """An empty string secret must not replace every position in the text."""
    text = "ordinary message"
    assert scrub_secret_values(text, ["", "not-present"]) == text


def test_scrub_leaves_non_secret_text_untouched() -> None:
    text = "table 'customers' not found"
    assert scrub_secret_values(text, ["unrelated-secret"]) == text


# ── PostgresConnector ───────────────────────────────────────────────────


def _connector_with_password(password: str) -> PostgresConnector:
    return PostgresConnector(
        host="db.internal",
        port=5432,
        database="prod",
        user="admin",
        password=password,
        table="customers",
    )


def test_postgres_test_connection_failure_never_leaks_the_password() -> None:
    secret = "S3cr3t-Db-P@ssw0rd-99"
    connector = _connector_with_password(secret)

    # A real driver error frequently echoes the DSN, which contains the
    # password — simulate exactly that shape.
    fake_error = psycopg.OperationalError(
        f"connection to server failed: FATAL: password authentication failed; "
        f"dsn was postgresql://admin:{secret}@db.internal:5432/prod"
    )

    with patch(
        "apps.databelt_api.connectors.postgres_connector.psycopg.connect",
        side_effect=fake_error,
    ):
        result = connector.test_connection()

    assert result.ok is False
    assert secret not in result.message
    assert REDACTED_CREDENTIAL in result.message


def test_postgres_discover_schema_failure_never_leaks_the_password() -> None:
    secret = "another-s3cret-99"
    connector = _connector_with_password(secret)
    fake_error = psycopg.OperationalError(f"auth failed for password={secret}")

    with patch(
        "apps.databelt_api.connectors.postgres_connector.psycopg.connect",
        side_effect=fake_error,
    ):
        try:
            connector.discover_schema()
        except Exception as exc:  # ConnectorError, but assert on the message regardless
            assert secret not in str(exc)
            assert REDACTED_CREDENTIAL in str(exc)
        else:
            raise AssertionError("expected discover_schema to raise")


def test_postgres_read_chunks_failure_never_leaks_the_password() -> None:
    secret = "streaming-s3cret-77"
    connector = _connector_with_password(secret)
    fake_error = psycopg.OperationalError(f"server closed the connection, dsn had {secret}")

    with patch(
        "apps.databelt_api.connectors.postgres_connector.psycopg.connect",
        side_effect=fake_error,
    ):
        try:
            list(connector.read_chunks(chunk_size=10))
        except Exception as exc:
            assert secret not in str(exc)
        else:
            raise AssertionError("expected read_chunks to raise")


# ── S3Connector ─────────────────────────────────────────────────────────


def _connector_with_secret_key(secret_key: str) -> S3Connector:
    return S3Connector(
        bucket="orion-lakehouse",
        key="uploads/customers.csv",
        access_key="AKIAEXAMPLE",
        secret_key=secret_key,
    )


def _client_error(secret: str) -> ClientError:
    return ClientError(
        error_response={
            "Error": {
                "Code": "SignatureDoesNotMatch",
                # Some SDKs/proxies do echo back request auth details in
                # error bodies — simulate the worst case.
                "Message": f"The request signature does not match; secret used: {secret}",
            }
        },
        operation_name="HeadObject",
    )


def test_s3_test_connection_failure_never_leaks_the_secret_key() -> None:
    secret = "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"
    connector = _connector_with_secret_key(secret)

    mock_client = MagicMock()
    mock_client.head_object.side_effect = _client_error(secret)

    with patch.object(S3Connector, "_client", return_value=mock_client):
        result = connector.test_connection()

    assert result.ok is False
    assert secret not in result.message
    assert REDACTED_CREDENTIAL in result.message


def test_s3_discover_schema_failure_never_leaks_the_secret_key() -> None:
    secret = "another-s3-secret-key-value"
    connector = _connector_with_secret_key(secret)

    mock_client = MagicMock()
    mock_client.get_object.side_effect = _client_error(secret)

    with patch.object(S3Connector, "_client", return_value=mock_client):
        try:
            connector.discover_schema()
        except Exception as exc:
            assert secret not in str(exc)
            assert REDACTED_CREDENTIAL in str(exc)
        else:
            raise AssertionError("expected discover_schema to raise")


def test_s3_access_key_is_also_scrubbed_not_just_the_secret_key() -> None:
    """Both credential halves are secret-shaped; both must be scrubbed."""
    access_key = "AKIASUPERSECRETACCESSKEY"
    connector = S3Connector(
        bucket="orion-lakehouse",
        key="uploads/customers.csv",
        access_key=access_key,
        secret_key="unrelated-secret-value",
    )
    mock_client = MagicMock()
    mock_client.head_object.side_effect = _client_error(access_key)

    with patch.object(S3Connector, "_client", return_value=mock_client):
        result = connector.test_connection()

    assert access_key not in result.message
