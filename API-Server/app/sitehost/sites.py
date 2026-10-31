# app/sitehost/sites.py
#
# Serving deployed sites.
#
# Hosting is by host name, not path:
#   <slug>.<sites domain>            the release that is live for that target
#   <dep8>.<slug>.<sites domain>     one specific release (first 8 characters
#                                    of its id) — used to verify a candidate
#                                    before it goes live, and for previews
#   <custom domain>                  a verified domain (domains.py): the live
#                                    release of the target it's connected to
#
# Why host-based: a deployed site is somebody else's code. On its own host
# name it is a different origin from the API and the app, so it can't read
# their storage or reach their cookies (cookies without a Domain attribute are
# host-only). SitesMiddleware sits outermost — requests for site hosts never
# touch the API's session, CORS or rate-limit machinery.
#
# Everything served comes from an immutable artifact directory. Request paths
# are normalised and confined to it; symlinks are never followed.

from __future__ import annotations

import hashlib
import json
import mimetypes
import re
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

from sqlmodel import Session, select
from starlette.concurrency import run_in_threadpool
from starlette.responses import PlainTextResponse, Response

from app.sitehost.models import Deployment, DeployStatus, DeployTarget
from app.sitehost.runtime import Context

LABEL = re.compile(r"^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\Z")
SERVABLE = {DeployStatus.LIVE.value, DeployStatus.SUPERSEDED.value, DeployStatus.VERIFYING.value, DeployStatus.ROLLING_BACK.value}
HASHED_ASSET = re.compile(r"[.\-_][0-9a-f]{8,}\.[a-z0-9]+$", re.I)
TEXT_TYPES = ("text/", "application/javascript", "application/json", "image/svg+xml", "application/xml", "application/manifest+json")

mimetypes.add_type("application/javascript", ".mjs")
mimetypes.add_type("application/wasm", ".wasm")
mimetypes.add_type("application/manifest+json", ".webmanifest")
mimetypes.add_type("font/woff2", ".woff2")


@dataclass(frozen=True)
class Release:
    deployment_id: str
    root: Path
    spa: bool
    env: str
    pinned: bool  # reached through the immutable <dep8> host
    target_id: str = ""  # for usage metering (monitor.record)


def artifact_dir(ctx: Context, deployment_id: str) -> Path:
    return ctx.data_dir / deployment_id / "site"


def manifest_path(ctx: Context, deployment_id: str) -> Path:
    return ctx.data_dir / deployment_id / "manifest.json"


class Resolver:
    """host labels → Release, with a very short cache (invalidated on activation)."""

    TTL = 2.0

    def __init__(self, ctx: Context):
        self.ctx = ctx
        self._cache: dict[tuple, tuple[float, Optional[Release]]] = {}
        self._manifests: dict[str, dict] = {}
        self._lock = threading.Lock()

    def invalidate(self) -> None:
        with self._lock:
            self._cache.clear()

    def manifest(self, deployment_id: str) -> Optional[dict]:
        with self._lock:
            cached = self._manifests.get(deployment_id)
        if cached is not None:
            return cached
        try:
            data = json.loads(manifest_path(self.ctx, deployment_id).read_text("utf-8"))
        except (OSError, ValueError):
            return None
        with self._lock:
            self._manifests[deployment_id] = data  # artifacts are immutable
        return data

    def resolve(self, labels: tuple[str, ...]) -> Optional[Release]:
        key = labels
        now = time.monotonic()
        with self._lock:
            hit = self._cache.get(key)
            if hit and now - hit[0] < self.TTL:
                return hit[1]
        release = self._lookup(labels)
        with self._lock:
            self._cache[key] = (now, release)
        return release

    def resolve_target(self, target_id: str) -> Optional[Release]:
        """The live release of a target (custom domains point at targets)."""
        key = ("target", target_id)
        now = time.monotonic()
        with self._lock:
            hit = self._cache.get(key)
            if hit and now - hit[0] < self.TTL:
                return hit[1]
        with Session(self.ctx.engine) as s:
            target = s.get(DeployTarget, target_id)
            dep = s.get(Deployment, target.active_deployment_id) if target and target.active_deployment_id else None
        release = None
        if dep and dep.status in SERVABLE:
            root = artifact_dir(self.ctx, dep.id)
            manifest = self.manifest(dep.id)
            if manifest is not None and root.is_dir():
                release = Release(dep.id, root, bool(manifest.get("spa")), dep.env, False, target_id)
        with self._lock:
            self._cache[key] = (now, release)
        return release

    def _lookup(self, labels: tuple[str, ...]) -> Optional[Release]:
        if len(labels) == 1:
            slug, pin = labels[0], None
        elif len(labels) == 2:
            pin, slug = labels
            if not re.fullmatch(r"[0-9a-f]{8}", pin):
                return None
        else:
            return None
        with Session(self.ctx.engine) as s:
            target = s.exec(select(DeployTarget).where(DeployTarget.slug == slug)).first()
            if not target:
                return None
            if pin is None:
                if not target.active_deployment_id:
                    return None
                dep = s.get(Deployment, target.active_deployment_id)
            else:
                dep = s.exec(select(Deployment).where(Deployment.target_id == target.id, Deployment.id.startswith(pin))).first()  # type: ignore[attr-defined]
            if not dep or dep.status not in SERVABLE:
                return None
            root = artifact_dir(self.ctx, dep.id)
            target_id = target.id
        manifest = self.manifest(dep.id)
        if manifest is None or not root.is_dir():
            return None
        return Release(dep.id, root, bool(manifest.get("spa")), dep.env, pin is not None, target_id)


def site_labels(host: str, domain: str) -> Optional[tuple[str, ...]]:
    """'a.b.localhost:8000' with domain 'localhost' → ('a','b'); not a site host → None."""
    host = host.split(":", 1)[0].strip().lower().rstrip(".")
    suffix = f".{domain}"
    if not host.endswith(suffix) or host == domain:
        return None
    labels = tuple(host[: -len(suffix)].split("."))
    if not 1 <= len(labels) <= 2 or not all(LABEL.match(l) for l in labels):
        return None
    return labels


def _safe_file(root: Path, url_path: str) -> Optional[Path]:
    """Map a request path onto a regular file inside root, or None."""
    if "\x00" in url_path or "\\" in url_path:
        return None
    parts = [p for p in url_path.split("/") if p not in ("", ".")]
    if any(p == ".." for p in parts):
        return None
    candidate = root.joinpath(*parts) if parts else root
    try:
        resolved_root = root.resolve()
        if candidate.is_dir():
            candidate = candidate / "index.html"
        # no symlinks anywhere on the way (artifacts are written by us, but be strict)
        probe = candidate
        while probe != root and probe != probe.parent:
            if probe.is_symlink():
                return None
            probe = probe.parent
        resolved = candidate.resolve()
        if resolved_root not in resolved.parents or not resolved.is_file():
            return None
        return resolved
    except (OSError, ValueError):
        return None


def _content_type(path: Path) -> str:
    ctype = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    return f"{ctype}; charset=utf-8" if ctype.startswith(TEXT_TYPES) else ctype


def _cache_control(rel: str, ctype: str) -> str:
    if ctype.startswith("text/html"):
        return "no-cache"
    if HASHED_ASSET.search(rel) or rel.startswith(("assets/", "_next/static/")):
        return "public, max-age=31536000, immutable"
    return "public, max-age=300"


def _serve(release: Release, method: str, url_path: str, if_none_match: Optional[str]) -> Response:
    rel_path = url_path.lstrip("/")
    file = _safe_file(release.root, url_path)
    status = 200
    if file is None:
        last = rel_path.rsplit("/", 1)[-1]
        if release.spa and "." not in last and (release.root / "index.html").is_file():
            file = _safe_file(release.root, "/index.html")  # client-side routing
        else:
            custom = _safe_file(release.root, "/404.html")
            if custom is not None:
                file, status = custom, 404
    if file is None:
        return PlainTextResponse("Not found", status_code=404, headers=_headers(release))
    data = file.read_bytes()
    ctype = _content_type(file)
    etag = '"' + hashlib.sha256(data).hexdigest()[:32] + '"'
    headers = _headers(release)
    headers.update({"Content-Type": ctype, "ETag": etag, "Cache-Control": _cache_control(file.relative_to(release.root.resolve()).as_posix(), ctype)})
    if status == 200 and if_none_match and etag in [t.strip() for t in if_none_match.split(",")]:
        return Response(status_code=304, headers={k: v for k, v in headers.items() if k != "Content-Type"})
    return Response(None if method == "HEAD" else data, status_code=status, headers={**headers, "Content-Length": str(len(data))})


def _headers(release: Release) -> dict[str, str]:
    h = {"X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin"}
    if release.env != "production" or release.pinned:
        h["X-Robots-Tag"] = "noindex, nofollow"  # previews and staging stay out of search
    return h


class SitesMiddleware:
    """Pure ASGI middleware: answers requests for site hosts, passes the rest on."""

    def __init__(self, app, ctx: Context, resolver: Resolver):
        self.app = app
        self.ctx = ctx
        self.resolver = resolver

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        host = next((v.decode("latin-1") for k, v in scope["headers"] if k == b"host"), "")
        labels = site_labels(host, self.ctx.sites_domain)
        target_id = None
        if labels is None:
            # A verified custom domain? (cached; the table is re-read at most every few seconds)
            from app.sitehost import domains

            name = host.split(":", 1)[0].strip().lower().rstrip(".")
            if not name or name == self.ctx.sites_domain:
                return await self.app(scope, receive, send)
            target_id = domains.cached_target(name) if domains.fresh() else await run_in_threadpool(domains.target_for, name)
            if target_id is None:
                return await self.app(scope, receive, send)

        method = scope["method"]
        if method not in ("GET", "HEAD"):
            response: Response = PlainTextResponse("Method not allowed", status_code=405, headers={"Allow": "GET, HEAD"})
        else:
            release = await run_in_threadpool(self.resolver.resolve_target, target_id) if target_id else await run_in_threadpool(self.resolver.resolve, labels)
            if release is None:
                response = PlainTextResponse("No site is published at this address.", status_code=404, headers={"X-Robots-Tag": "noindex"})
            else:
                inm = next((v.decode("latin-1") for k, v in scope["headers"] if k == b"if-none-match"), None)
                response = await run_in_threadpool(_serve, release, method, scope["path"], inm)
                if release.target_id:
                    from app.sitehost import monitor

                    monitor.record(release.target_id, len(getattr(response, "body", b"") or b""))
        await response(scope, receive, send)
