"""Delta table URI layout for the Bronze/Silver/Gold medallion.

One Delta table per (workspace, dataset_key, layer). Forward slashes only —
this composes equally well onto a local filesystem path (dev/test) or an
`s3://bucket/...` URI (deployed), and `deltalake` accepts forward-slash
paths on every platform including Windows.
"""

from __future__ import annotations

import re
import uuid

from shared.config.settings import get_settings

Layer = str  # "bronze" | "silver" | "gold"


_LAYERS = ("bronze", "silver", "gold")
_KEY = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.:-]{0,199}(/[A-Za-z0-9_][A-Za-z0-9_.:-]{0,199}){0,3}")


def layer_path(workspace_id: uuid.UUID, dataset_key: str, layer: Layer) -> str:
    # dataset_key reaches here from pipeline node config: it must stay a plain
    # relative key inside this workspace's folder — no "..", no absolute path,
    # no backslashes (security review F25).
    if layer not in _LAYERS:
        raise ValueError(f"unknown layer {layer!r}")
    if not _KEY.fullmatch(dataset_key or "") or ".." in dataset_key:
        raise ValueError(f"invalid dataset key {dataset_key!r}")
    base = get_settings().lakehouse_base_uri.rstrip("/")
    return f"{base}/{layer}/{workspace_id}/{dataset_key}"


def bronze_path(workspace_id: uuid.UUID, dataset_key: str) -> str:
    return layer_path(workspace_id, dataset_key, "bronze")


def silver_path(workspace_id: uuid.UUID, dataset_key: str) -> str:
    return layer_path(workspace_id, dataset_key, "silver")


def gold_path(workspace_id: uuid.UUID, dataset_key: str) -> str:
    return layer_path(workspace_id, dataset_key, "gold")


__all__ = ["Layer", "bronze_path", "gold_path", "layer_path", "silver_path"]
