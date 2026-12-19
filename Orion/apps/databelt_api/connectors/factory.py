"""Builds the right `Connector` instance for a `DataSource` row.

The one place that knows how `ConnectorType` maps to a concrete class — every
caller (the sources router, the ingestion worker) depends on `build_connector`
and never imports a concrete connector directly, so adding a fourth connector
type later is a one-function change, not a caller-touching one.
"""

from __future__ import annotations

import re
import uuid
from pathlib import Path

from apps.databelt_api.connectors.api_connector import ApiConnector
from apps.databelt_api.connectors.base import Connector, ConnectorError
from apps.databelt_api.connectors.csv_connector import CsvConnector
from apps.databelt_api.connectors.http_connector import HttpCsvConnector
from apps.databelt_api.connectors.kaggle_connector import DEFAULT_API_BASE, KaggleConnector
from apps.databelt_api.connectors.postgres_connector import PostgresConnector
from apps.databelt_api.connectors.s3_connector import S3Connector
from apps.databelt_api.models.data_source import ConnectorType, DataSource
from shared.config.settings import get_settings


def csv_root(workspace_id: uuid.UUID) -> Path:
    """Where a workspace's CSV files live: uploaded through the API (or placed
    by an operator). A CSV source can read nothing else (security review F3)."""
    return (Path(get_settings().csv_imports_root) / str(workspace_id)).resolve()


def csv_path(workspace_id: uuid.UUID, name: str) -> str:
    root = csv_root(workspace_id)
    candidate = (root / str(name)).resolve()
    if candidate.parent != root or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,199}", str(name)):
        raise ConnectorError(
            "a CSV source reads a file uploaded to this workspace — give the upload's file name, not a path"
        )
    return str(candidate)


def _cache_dir(workspace_id: uuid.UUID, kind: str) -> str:
    # Per workspace, and never from client config (security review F3).
    return str(
        Path(get_settings().lakehouse_base_uri).parent
        / "connector-cache"
        / str(workspace_id)
        / kind
    )


def build_connector(data_source: DataSource, *, plaintext_credential: str | None) -> Connector:
    """`plaintext_credential` is already decrypted by the caller via
    `shared.security.vault.CredentialVault` — this function never touches
    the vault itself, keeping connector construction and decryption as two
    separately-testable concerns."""
    config = data_source.config

    if data_source.connector_type is ConnectorType.CSV:
        return CsvConnector(
            file_path=csv_path(
                data_source.workspace_id, _require(config, "file_path", data_source)
            ),
            encoding=config.get("encoding", "utf-8"),
            delimiter=config.get("delimiter", ","),
        )

    if data_source.connector_type is ConnectorType.POSTGRES:
        if not plaintext_credential:
            raise ConnectorError("PostgreSQL data source has no configured credential")
        return PostgresConnector(
            host=_require(config, "host", data_source),
            port=int(config.get("port", 5432)),
            database=_require(config, "database", data_source),
            user=_require(config, "user", data_source),
            password=plaintext_credential,
            table=_require(config, "table", data_source),
            sslmode=config.get("sslmode", "prefer"),
        )

    if data_source.connector_type is ConnectorType.S3:
        if not plaintext_credential:
            raise ConnectorError("S3 data source has no configured credential")
        return S3Connector(
            bucket=_require(config, "bucket", data_source),
            key=_require(config, "key", data_source),
            access_key=_require(config, "access_key", data_source),
            secret_key=plaintext_credential,
            region=config.get("region", "us-east-1"),
            endpoint_url=config.get("endpoint_url"),
        )

    if data_source.connector_type is ConnectorType.API:
        # The API key is the credential; how the endpoint wants it presented
        # is configuration, because every publisher chose differently.
        raw_api_columns = config.get("columns")
        raw_params = config.get("params")
        raw_headers = config.get("headers")
        return ApiConnector(
            url=_require(config, "url", data_source),
            api_key=plaintext_credential,
            auth_type=str(config.get("auth_type", "none")),
            auth_name=str(config["auth_name"]) if config.get("auth_name") else None,
            records_path=str(config["records_path"]) if config.get("records_path") else None,
            params=dict(raw_params) if isinstance(raw_params, dict) else None,
            headers=(
                {str(k): str(v) for k, v in raw_headers.items()}
                if isinstance(raw_headers, dict)
                else None
            ),
            page_param=str(config["page_param"]) if config.get("page_param") else None,
            page_size_param=(
                str(config["page_size_param"]) if config.get("page_size_param") else None
            ),
            page_size=int(config.get("page_size", 100)),
            start_page=int(config.get("start_page", 1)),
            max_pages=int(config.get("max_pages", 20)),
            columns=(
                [str(name) for name in raw_api_columns]
                if isinstance(raw_api_columns, list)
                else None
            ),
        )

    if data_source.connector_type is ConnectorType.HTTP:
        # No credential: this is the connector for data that is simply public.
        raw_http_columns = config.get("columns")
        return HttpCsvConnector(
            url=_require(config, "url", data_source),
            columns=(
                [str(name) for name in raw_http_columns]
                if isinstance(raw_http_columns, list)
                else None
            ),
            file=str(config["file"]) if config.get("file") else None,
            cache_dir=_cache_dir(data_source.workspace_id, "http"),
            encoding=str(config.get("encoding", "utf-8")),
            delimiter=str(config.get("delimiter", ",")),
        )

    if data_source.connector_type is ConnectorType.KAGGLE:
        # The API key is the credential; the username is not secret and so
        # lives in config. Both fall back to the deployment-wide settings, so
        # a workspace can register public datasets without each source
        # carrying its own copy of the platform's Kaggle token.
        settings = get_settings()
        username = str(config.get("username") or settings.kaggle_username or "")
        api_key = plaintext_credential or (
            settings.kaggle_key.get_secret_value() if settings.kaggle_key else ""
        )
        if not username or not api_key:
            raise ConnectorError(
                "Kaggle data source needs a username and API key — set them on the source, "
                "or set ORION_KAGGLE_USERNAME and ORION_KAGGLE_KEY."
            )
        raw_columns = config.get("columns")
        return KaggleConnector(
            dataset=_require(config, "dataset", data_source),
            username=username,
            api_key=api_key,
            file=str(config["file"]) if config.get("file") else None,
            columns=[str(name) for name in raw_columns] if isinstance(raw_columns, list) else None,
            cache_dir=_cache_dir(data_source.workspace_id, "kaggle"),
            api_base=DEFAULT_API_BASE,  # never from config (security review F26)
        )

    # Exhaustive over ConnectorType by construction; this is a defensive
    # guard against a future member added without updating this factory.
    raise ConnectorError(f"unsupported connector type: {data_source.connector_type}")


#: What each required setting is called on the screen.
SETTING_NAMES = {
    "file_path": "a CSV file",
    "host": "the database host",
    "database": "the database name",
    "user": "the database user",
    "table": "the table to read",
    "bucket": "the S3 bucket",
    "key": "the file's key in the bucket",
    "access_key": "the access key",
    "url": "the web address",
    "dataset": "the Kaggle dataset",
}


def _require(config: dict[str, object], key: str, data_source: DataSource) -> str:
    value = config.get(key)
    if not value:
        what = SETTING_NAMES.get(key, f"the {key.replace('_', ' ')} setting")
        raise ConnectorError(f"“{data_source.name}” needs {what}. Open it and add that.")
    return str(value)


__all__ = ["build_connector"]
