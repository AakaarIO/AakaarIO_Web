"""Delta table URI layout for the Bronze/Silver/Gold medallion.

One Delta table per (workspace, dataset_key, layer). Forward slashes only —
this composes equally well onto a local filesystem path (dev/test) or an
`s3://bucket/...` URI (deployed), and `deltalake` accepts forward-slash
paths on every platform including Windows.
"""

from __future__ import annotations

import uuid

from shared.config.settings import get_settings

Layer = str  # "bronze" | "silver" | "gold"


def layer_path(workspace_id: uuid.UUID, dataset_key: str, layer: Layer) -> str:
    base = get_settings().lakehouse_base_uri.rstrip("/")
    return f"{base}/{layer}/{workspace_id}/{dataset_key}"


def bronze_path(workspace_id: uuid.UUID, dataset_key: str) -> str:
    return layer_path(workspace_id, dataset_key, "bronze")


def silver_path(workspace_id: uuid.UUID, dataset_key: str) -> str:
    return layer_path(workspace_id, dataset_key, "silver")


def gold_path(workspace_id: uuid.UUID, dataset_key: str) -> str:
    return layer_path(workspace_id, dataset_key, "gold")


__all__ = ["Layer", "bronze_path", "gold_path", "layer_path", "silver_path"]
