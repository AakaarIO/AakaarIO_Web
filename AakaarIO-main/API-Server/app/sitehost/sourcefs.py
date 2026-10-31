# app/sitehost/sourcefs.py
#
# Turning an uploaded {path: content} map into files on disk — safely.
#
# Everything here is untrusted input: file names, sizes, counts and contents.
# Paths are validated up front (no traversal, no absolute paths, no drive
# letters, no Windows-reserved names, no names that collide once case is
# ignored), limits are enforced, and every write is re-checked to resolve
# inside the destination directory.

from __future__ import annotations

import base64
import binascii
import hashlib
import re
import shutil
from pathlib import Path, PurePosixPath
from typing import Mapping, Union

from app.sitehost.runtime import Context

MAX_PATH_LEN = 200
MAX_SEGMENT_LEN = 100
_RESERVED = {"con", "prn", "aux", "nul", *(f"com{i}" for i in range(1, 10)), *(f"lpt{i}" for i in range(1, 10))}
_BAD_CHARS = re.compile(r'[\x00-\x1f<>:"|?*\\]')

FileValue = Union[str, Mapping[str, str]]  # text, or {"b64": "<base64>"} for binary


class SourceError(Exception):
    """The uploaded files are not acceptable. `code` is a stable machine value."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code
        self.message = message


def validate_path(raw: str) -> str:
    """Return the normalised relative POSIX path, or raise SourceError."""
    if not isinstance(raw, str) or not raw:
        raise SourceError("INVALID_PATH", "A file has an empty name.")
    if len(raw) > MAX_PATH_LEN:
        raise SourceError("INVALID_PATH", f"A file path is longer than {MAX_PATH_LEN} characters.")
    if raw.startswith(("/", "\\")) or re.match(r"^[A-Za-z]:", raw):
        raise SourceError("INVALID_PATH", f"“{raw[:60]}” is an absolute path; only relative paths are accepted.")
    if _BAD_CHARS.search(raw):
        raise SourceError("INVALID_PATH", f"“{raw[:60]}” contains characters that aren't allowed in file names.")
    parts = PurePosixPath(raw).parts
    for seg in parts:
        if seg in ("", ".", ".."):
            raise SourceError("INVALID_PATH", f"“{raw[:60]}” isn't a plain relative path.")
        if len(seg) > MAX_SEGMENT_LEN:
            raise SourceError("INVALID_PATH", f"A name in “{raw[:60]}” is too long.")
        if seg.endswith((".", " ")):
            raise SourceError("INVALID_PATH", f"“{raw[:60]}” has a name ending in a dot or space.")
        if seg.split(".")[0].lower() in _RESERVED:
            raise SourceError("INVALID_PATH", f"“{seg}” is a reserved name.")
    return "/".join(parts)


def _decode(path: str, value: FileValue) -> bytes:
    if isinstance(value, str):
        return value.encode("utf-8")
    if isinstance(value, Mapping) and isinstance(value.get("b64"), str):
        try:
            return base64.b64decode(value["b64"], validate=True)
        except (binascii.Error, ValueError):
            raise SourceError("INVALID_FILE", f"“{path}” isn't valid base64.") from None
    raise SourceError("INVALID_FILE", f"“{path}” must be text or {{\"b64\": \"…\"}}.")


def prepare(files: Mapping[str, FileValue], ctx: Context) -> dict[str, bytes]:
    """Validate a whole upload and return {normalised path: bytes}."""
    if not files:
        raise SourceError("NO_FILES", "There are no files to deploy.")
    if len(files) > ctx.max_files:
        raise SourceError("TOO_MANY_FILES", f"A deployment can have at most {ctx.max_files} files (this has {len(files)}).")
    out: dict[str, bytes] = {}
    seen_lower: dict[str, str] = {}
    total = 0
    for raw, value in files.items():
        path = validate_path(raw)
        if path.split("/")[0].lower() == "node_modules" or "/node_modules/" in f"/{path.lower()}":
            raise SourceError("NODE_MODULES", "Don't upload node_modules — dependencies are installed during the build.")
        key = path.lower()
        if key in seen_lower:
            raise SourceError("DUPLICATE_PATH", f"“{path}” and “{seen_lower[key]}” are the same file name once case is ignored.")
        seen_lower[key] = path
        data = _decode(path, value)
        if len(data) > ctx.max_file_bytes:
            raise SourceError("FILE_TOO_LARGE", f"“{path}” is {len(data) // 1024 // 1024} MB; the limit is {ctx.max_file_bytes // 1024 // 1024} MB per file.")
        total += len(data)
        if total > ctx.max_total_bytes:
            raise SourceError("TOO_LARGE", f"The upload is over the {ctx.max_total_bytes // 1024 // 1024} MB limit.")
        out[path] = data
    return out


def digest(files: Mapping[str, bytes]) -> str:
    """Stable SHA-256 over paths + contents (order-independent)."""
    h = hashlib.sha256()
    for path in sorted(files):
        h.update(path.encode("utf-8"))
        h.update(b"\0")
        h.update(hashlib.sha256(files[path]).digest())
    return h.hexdigest()


def write_tree(root: Path, files: Mapping[str, bytes]) -> None:
    """Write files under root, refusing anything that would land outside it."""
    root = root.resolve()
    root.mkdir(parents=True, exist_ok=True)
    for path, data in files.items():
        dest = (root / path).resolve()
        if root != dest and root not in dest.parents:
            raise SourceError("INVALID_PATH", "A file path escapes the project directory.")
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)


def read_tree(root: Path) -> dict[str, bytes]:
    """Read back a tree written by write_tree (never follows symlinks)."""
    root = root.resolve()
    out: dict[str, bytes] = {}
    for p in sorted(root.rglob("*")):
        if p.is_symlink() or not p.is_file():
            continue
        out[p.relative_to(root).as_posix()] = p.read_bytes()
    return out


def remove_tree(path: Path) -> None:
    shutil.rmtree(path, ignore_errors=True)
