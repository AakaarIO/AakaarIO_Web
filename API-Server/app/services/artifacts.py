# app/services/artifacts.py
# P6 — artifact storage. Blueprints, generated code and deploy bundles are
# written by key to S3-compatible object storage, so they survive the pod, are
# shared by every replica and worker, and Orion's embedding worker can fetch
# them by key (IP-51). Local disk is only the dev fallback.
#
#   ARTIFACTS_BUCKET=aakaario-artifacts         -> S3 (or MinIO with ARTIFACTS_ENDPOINT_URL)
#   (unset)                                      -> API-Server/artifacts/

import hashlib
import logging
import os
import re
from pathlib import Path

log = logging.getLogger("aakaario.artifacts")

_KEY = re.compile(r"^[A-Za-z0-9_\-]+(/[A-Za-z0-9_\-.]+)+$")
LOCAL_ROOT = Path(__file__).resolve().parents[2] / "artifacts"


def _check_key(key: str) -> str:
    if not _KEY.match(key) or ".." in key.split("/"):
        raise ValueError(f"invalid artifact key {key!r}")
    return key


class ArtifactStore:
    def __init__(self) -> None:
        self.bucket = (os.getenv("ARTIFACTS_BUCKET") or "").strip()
        self._s3 = None

    @property
    def is_remote(self) -> bool:
        return bool(self.bucket)

    def _client(self):
        if self._s3 is None:
            import boto3

            endpoint = (os.getenv("ARTIFACTS_ENDPOINT_URL") or "").strip() or None
            self._s3 = boto3.client("s3", endpoint_url=endpoint,
                                    region_name=os.getenv("ARTIFACTS_REGION") or os.getenv("AWS_REGION"))
        return self._s3

    def put(self, key: str, data: bytes, *, content_type: str = "application/octet-stream") -> str:
        """Store bytes under key. Returns the key; IP-51 events carry key + sha256, never the body."""
        _check_key(key)
        if self.is_remote:
            self._client().put_object(Bucket=self.bucket, Key=key, Body=data, ContentType=content_type,
                                      ServerSideEncryption="AES256")
        else:
            root = LOCAL_ROOT.resolve()
            path = (root / key).resolve()
            if not path.is_relative_to(root):
                raise ValueError("artifact path escapes the artifact root")
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        return key

    def get(self, key: str) -> bytes:
        _check_key(key)
        if self.is_remote:
            return self._client().get_object(Bucket=self.bucket, Key=key)["Body"].read()
        root = LOCAL_ROOT.resolve()
        path = (root / key).resolve()
        if not path.is_relative_to(root):
            raise ValueError("artifact path escapes the artifact root")
        return path.read_bytes()


store = ArtifactStore()


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


__all__ = ["ArtifactStore", "sha256", "store"]
