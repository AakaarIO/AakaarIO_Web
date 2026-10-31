"""S3 (and MinIO, via `endpoint_url`) source connector.

Reads one CSV object at a given bucket/key. Streams the object body directly
from the HTTP response (`iter_lines`) rather than calling `.read()` — the
whole point being that a multi-GB object never lands in memory at once
(global_rule 8).

global_rule 6: the secret access key is scrubbed from every failure path,
same contract as the other connectors.
"""

from __future__ import annotations

import csv
import io
from collections.abc import Iterator
from typing import Any

import boto3
from botocore.exceptions import BotoCoreError, ClientError

from apps.databelt_api.connectors.base import (
    ColumnSchema,
    ConnectionTestResult,
    Connector,
    ConnectorError,
    RecordBatch,
)
from apps.databelt_api.connectors.csv_connector import SCHEMA_SAMPLE_ROWS, infer_column_type
from shared.security.vault import scrub_secret_values


class S3Connector(Connector):
    def __init__(
        self,
        *,
        bucket: str,
        key: str,
        access_key: str,
        secret_key: str,
        region: str = "us-east-1",
        endpoint_url: str | None = None,
    ) -> None:
        self._bucket = bucket
        self._key = key
        self._access_key = access_key
        self._secret_key = secret_key
        self._region = region
        if endpoint_url:
            # Security review F4: a custom endpoint (MinIO, R2, …) must be https on
            # a public address — not the metadata service or an internal host.
            from urllib.parse import urlsplit

            from shared.net.egress import EgressError, check_host

            parts = urlsplit(endpoint_url)
            if parts.scheme != "https" or not parts.hostname:
                raise ConnectorError("endpoint_url must be an https:// URL")
            try:
                check_host(parts.hostname, parts.port or 443)
            except EgressError as exc:
                raise ConnectorError(str(exc)) from exc
        self._endpoint_url = endpoint_url

    def _secrets(self) -> list[str]:
        return [self._secret_key, self._access_key]

    def _client(self) -> Any:
        # boto3 ships no type stubs; its client is dynamically constructed
        # from a service model, so there is no static type to annotate here.
        return boto3.client(
            "s3",
            aws_access_key_id=self._access_key,
            aws_secret_access_key=self._secret_key,
            region_name=self._region,
            endpoint_url=self._endpoint_url,
        )

    def test_connection(self) -> ConnectionTestResult:
        try:
            self._client().head_object(Bucket=self._bucket, Key=self._key)
        except (BotoCoreError, ClientError) as exc:
            return ConnectionTestResult(
                ok=False, message=scrub_secret_values(str(exc), self._secrets())
            )
        return ConnectionTestResult(ok=True, message="Object is reachable")

    def discover_schema(self) -> list[ColumnSchema]:
        try:
            response = self._client().get_object(
                Bucket=self._bucket,
                Key=self._key,
                # Only the header plus a small sample — full-object range
                # requests keep schema discovery itself bounded-memory too.
                Range="bytes=0-65535",
            )
            body = response["Body"].read().decode("utf-8", errors="replace")
        except (BotoCoreError, ClientError) as exc:
            raise ConnectorError(scrub_secret_values(str(exc), self._secrets())) from exc

        lines = body.splitlines()
        if not lines:
            raise ConnectorError(f"object s3://{self._bucket}/{self._key} is empty")

        reader = csv.reader(io.StringIO("\n".join(lines)))
        header = next(reader)
        sample_rows = [row for row, _ in zip(reader, range(SCHEMA_SAMPLE_ROWS), strict=False)]

        columns: list[ColumnSchema] = []
        for index, name in enumerate(header):
            values = [row[index] for row in sample_rows if index < len(row)]
            columns.append(
                ColumnSchema(
                    name=name,
                    data_type=infer_column_type(values),
                    nullable=any(value == "" for value in values) or not values,
                )
            )
        return columns

    def read_chunks(self, *, chunk_size: int, start_batch: int = 0) -> Iterator[RecordBatch]:
        if chunk_size < 1:
            raise ValueError("chunk_size must be at least 1")

        try:
            response = self._client().get_object(Bucket=self._bucket, Key=self._key)
        except (BotoCoreError, ClientError) as exc:
            raise ConnectorError(scrub_secret_values(str(exc), self._secrets())) from exc

        # StreamingBody.iter_lines() reads from the HTTP socket incrementally;
        # csv.reader over that iterator never buffers more than one line.
        line_stream = (line.decode("utf-8") for line in response["Body"].iter_lines())
        reader = csv.DictReader(line_stream)

        batch: list[dict[str, Any]] = []
        batch_index = 0
        for row in reader:
            batch.append(row)
            if len(batch) >= chunk_size:
                if batch_index >= start_batch:
                    yield RecordBatch(records=list(batch), batch_index=batch_index)
                batch = []
                batch_index += 1

        if batch and batch_index >= start_batch:
            yield RecordBatch(records=batch, batch_index=batch_index)


__all__ = ["S3Connector"]
