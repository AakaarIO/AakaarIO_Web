# app/sitehost/engine.py
#
# The Site Host engine: creating deployments, running the pipeline on a worker,
# verifying, activating, cancelling and rolling back.
#
# Lifecycle of a deployment (see models.VALID_TRANSITIONS):
#
#   QUEUED ─▶ BUILDING ─▶ VERIFYING ─▶ LIVE ─▶ SUPERSEDED ◀──┐
#      │          │            │                    │          │ (rollback fails)
#      ▼          ▼            ▼                    ▼          │
#   CANCELLED / FAILED     (terminal)           ROLLING_BACK ──┴─▶ LIVE
#
# BUILDING covers validate → scan → build → package. VERIFYING requests the
# candidate through the app's real routing on its own immutable host. Only if
# that passes is it activated — one transaction that moves the target's
# pointer and retires the previous release — so a release that failed to build
# or verify never replaces a working one.
#
# State lives in the database; the only in-memory state is the job queue.
# On startup recover() fails jobs a restart interrupted and re-queues the rest.
# An unexpected exception fails the deployment with a generic message to the
# user; the details go to the server log only.

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import os
import queue
import re
import shutil
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from typing import Any, Mapping, Optional
from urllib.parse import urljoin, urlparse

import httpx
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

import app.models.pipeline  # noqa: F401 - registers the audit table
from app.sitehost import scan as scanner
from app.sitehost import sourcefs
from app.sitehost import projectcfg, vault
from app.sitehost import monitor as _monitor
from app.sitehost import domains as _domains
from app.sitehost.build import BuildError, run_build
from app.sitehost.detect import Plan, detect
from app.sitehost.models import (
    ENVIRONMENTS,
    IN_PROGRESS,
    DeployLog,
    Deployment,
    DeployStatus,
    DeployTarget,
    InvalidTransition,
    check_transition,
    iso,
    new_id,
    utcnow,
)
from app.sitehost.runtime import ctx
from app.sitehost.sites import Resolver, SERVABLE, artifact_dir, manifest_path
from app.services.audit_service import AuditService

log = logging.getLogger("aakaario.sitehost")

MAX_ACTIVE_PER_OWNER = 5  # deployments queued or running at once, per account
MAX_LOG_LINE = 2000
resolver = Resolver(ctx)


# ── errors the API maps to responses ─────────────────────────────────────────
class DeployError(Exception):
    """A request-level problem. `status` is the HTTP status to answer with."""

    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


class _Failure(Exception):
    """A pipeline step failed in an expected, explainable way."""

    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code, self.message = code, message


class _Cancelled(Exception):
    pass


# ── small helpers ────────────────────────────────────────────────────────────
def _session() -> Session:
    return Session(ctx.engine)


def _audit(event: str, dep: Deployment, actor: str = "SYSTEM", **extra: Any) -> None:
    try:
        AuditService(ctx.engine).log(
            event, task_id=dep.id, project_id=dep.project_id, actor_type=actor,
            payload={"deployment_id": dep.id, "env": dep.env, "owner": dep.owner_uid, **extra},
        )
    except Exception:  # noqa: BLE001 — auditing must never break a deployment
        log.exception("audit write failed for %s", event)


def _slugify(name: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", (name or "").lower()).strip("-")[:28].strip("-")
    return s or "site"


def _slug_for(owner_uid: str, project_id: str, project_name: str, env: str) -> str:
    h = hashlib.sha256(f"{owner_uid}:{project_id}".encode()).hexdigest()[:6]
    base = f"{_slugify(project_name)}-{h}"
    return base if env == "production" else f"{base}-{env}"


class Logger:
    """Appends ordered, redacted lines to a deployment's log.

    Several Logger instances can write to one deployment (the worker, and a
    cancel request arriving meanwhile). The (deployment_id, seq) unique
    constraint keeps numbering unique: a collision re-reads the highest number
    and retries, so cursors never see duplicates.
    """

    def __init__(self, deployment_id: str):
        self.id = deployment_id
        self._lock = threading.Lock()
        self._seq = self._last()

    def _last(self) -> int:
        with _session() as s:
            return s.exec(select(DeployLog.seq).where(DeployLog.deployment_id == self.id).order_by(DeployLog.seq.desc())).first() or 0  # type: ignore[attr-defined]

    def __call__(self, stream: str, line: str) -> None:
        line = scanner.redact(str(line))[:MAX_LOG_LINE]
        with self._lock:
            for _ in range(8):
                self._seq += 1
                try:
                    with _session() as s:
                        s.add(DeployLog(deployment_id=self.id, seq=self._seq, stream=stream, line=line))
                        s.commit()
                    return
                except IntegrityError:
                    self._seq = self._last()  # someone else wrote; continue after them
            log.error("could not write a log line for %s", self.id)


def _set_status(dep_id: str, to: DeployStatus, *, stage: Optional[str] = None, **fields: Any) -> Deployment:
    """Validated, persisted state change (plus an audit event)."""
    with _session() as s:
        dep = s.get(Deployment, dep_id)
        if dep is None:
            raise DeployError("NOT_FOUND", "Deployment not found.", 404)
        before = dep.status
        check_transition(before, to)  # raises InvalidTransition
        dep.status = to.value
        if stage is not None:
            dep.stage = stage
        for k, v in fields.items():
            setattr(dep, k, v)
        s.add(dep)
        s.commit()
        s.refresh(dep)
        snap = Deployment.model_validate(dep.model_dump())
    if before != to.value:
        _audit("SITEHOST_STATE", snap, from_status=before, to_status=to.value, stage=stage, error_code=fields.get("error_code"))
    return snap


def _fail(dep_id: str, code: str, message: str, logger: Logger) -> None:
    logger("system", f"✗ {message}")
    try:
        _set_status(dep_id, DeployStatus.FAILED, error_code=code, error_message=message, finished_at=utcnow())
    except InvalidTransition:
        log.warning("could not mark %s failed (already %s)", dep_id, _get(dep_id).status)
    else:
        try:
            from app.services import events

            with _session() as s:
                dep = s.get(Deployment, dep_id)
                target = s.get(DeployTarget, dep.target_id) if dep else None
                if target:
                    events.deploy_finished(s, target.owner_uid, deployment_id=dep_id, app=target.name or target.slug, ok=False,
                                           error=f"{code}: {message}")
                    s.commit()
        except Exception:  # noqa: BLE001 — telling ORION must never change a deploy's outcome
            log.exception("could not record deploy.failed for %s", dep_id)
    _cleanup(dep_id, keep_artifact=False)


def _get(dep_id: str) -> Deployment:
    with _session() as s:
        dep = s.get(Deployment, dep_id)
        if dep is None:
            raise DeployError("NOT_FOUND", "Deployment not found.", 404)
        return dep


def _cleanup(dep_id: str, keep_artifact: bool) -> None:
    root = ctx.data_dir / dep_id
    sourcefs.remove_tree(root / "source")
    sourcefs.remove_tree(root / "scratch")
    sourcefs.remove_tree(root / "site.tmp")
    if not keep_artifact:
        sourcefs.remove_tree(root)


# ── creating deployments ─────────────────────────────────────────────────────
def public(dep: Deployment, target: Optional[DeployTarget] = None) -> dict:
    """The API's view of a deployment. Never includes secrets or server paths."""
    with _session() as s:
        target = target or s.get(DeployTarget, dep.target_id)
    slug = target.slug if target else None
    is_active = bool(target and target.active_deployment_id == dep.id)
    servable = dep.status in SERVABLE and artifact_dir(ctx, dep.id).is_dir()
    return {
        "id": dep.id, "project_id": dep.project_id, "env": dep.env, "status": dep.status, "stage": dep.stage,
        "framework": dep.framework, "mode": dep.mode, "commit": dep.commit,
        "file_count": dep.file_count, "total_bytes": dep.total_bytes,
        "error": {"code": dep.error_code, "message": dep.error_message} if dep.error_code else None,
        "created_at": iso(dep.created_at), "started_at": iso(dep.started_at), "finished_at": iso(dep.finished_at), "live_at": iso(dep.live_at),
        "is_active": is_active,
        "url": ctx.site_url(slug) if slug and is_active and dep.status == DeployStatus.LIVE.value else None,
        "deployment_url": ctx.site_url(f"{dep.id[:8]}.{slug}") if slug and servable else None,
        "rollback_available": bool(dep.status == DeployStatus.SUPERSEDED.value and servable),
    }


def _get_or_create_target(s: Session, owner: str, project_id: str, project_name: str, env: str) -> DeployTarget:
    target = s.exec(select(DeployTarget).where(DeployTarget.project_id == project_id, DeployTarget.env == env)).first()
    if target:
        if target.owner_uid != owner:
            # Same wording as a project that doesn't exist: don't confirm to
            # another account that this id is in use.
            raise DeployError("PROJECT_UNAVAILABLE", "This project id can't be used. Reload the project and try again.", 409)
        clean = (project_name or "").strip()[:80]
        if clean and target.name != clean:
            target.name = clean
            target.updated_at = utcnow()
            s.add(target)
            s.commit()
            s.refresh(target)
        return target
    base = _slug_for(owner, project_id, project_name, env)
    for attempt in range(5):
        slug = base if attempt == 0 else f"{base}-{new_id()[:4]}"
        target = DeployTarget(owner_uid=owner, project_id=project_id, env=env, slug=slug, name=(project_name or "").strip()[:80])
        s.add(target)
        try:
            s.commit()
            s.refresh(target)
            return target
        except IntegrityError:
            s.rollback()
            again = s.exec(select(DeployTarget).where(DeployTarget.project_id == project_id, DeployTarget.env == env)).first()
            if again:  # a concurrent request created it
                if again.owner_uid != owner:
                    raise DeployError("PROJECT_UNAVAILABLE", "This project id can't be used. Reload the project and try again.", 409) from None
                return again
    raise DeployError("SLUG_UNAVAILABLE", "Couldn't reserve an address for this project.", 503)


def create_deployment(
    owner_uid: str, project_id: str, project_name: str, env: str, files: Mapping[str, Any],
    commit: Optional[str] = None, idempotency_key: Optional[str] = None, actor: str = "USER",
) -> tuple[Deployment, bool]:
    """Validate, store and queue a deployment. Returns (deployment, created).

    created=False means an existing deployment was returned instead: the same
    idempotency key, or an identical upload already queued / running.
    """
    if env not in ENVIRONMENTS:
        raise DeployError("INVALID_ENV", f"Environment must be one of: {', '.join(ENVIRONMENTS)}.")
    try:
        prepared = sourcefs.prepare(files, ctx)
    except sourcefs.SourceError as e:
        status = 413 if e.code in ("TOO_LARGE", "FILE_TOO_LARGE", "TOO_MANY_FILES") else 422
        raise DeployError(e.code, e.message, status) from None
    src_hash = sourcefs.digest(prepared)

    with _session() as s:
        if idempotency_key:
            prior = s.exec(select(Deployment).where(Deployment.owner_uid == owner_uid, Deployment.idempotency_key == idempotency_key)).first()
            if prior:
                if prior.source_sha256 != src_hash or prior.project_id != project_id or prior.env != env:
                    raise DeployError("IDEMPOTENCY_CONFLICT", "That idempotency key was already used for a different deployment.", 409)
                return prior, False
        busy = s.exec(select(Deployment).where(Deployment.owner_uid == owner_uid, Deployment.status.in_([st.value for st in IN_PROGRESS]))).all()  # type: ignore[attr-defined]
        target = _get_or_create_target(s, owner_uid, project_id, project_name, env)
        same = next((d for d in busy if d.target_id == target.id and d.source_sha256 == src_hash), None)
        if same:
            return same, False
        if len(busy) >= MAX_ACTIVE_PER_OWNER:
            raise DeployError("TOO_MANY_DEPLOYMENTS", f"You already have {len(busy)} deployments in progress. Wait for one to finish.", 429)
        over = _monitor.check_quota(owner_uid, sum(len(v) for v in prepared.values()))
        if over:
            raise DeployError(over[0], over[1], 429)
        dep = Deployment(
            target_id=target.id, owner_uid=owner_uid, project_id=project_id, env=env, commit=(commit or None) and commit[:64],
            file_count=len(prepared), total_bytes=sum(len(v) for v in prepared.values()), source_sha256=src_hash,
            idempotency_key=idempotency_key,
        )
        s.add(dep)
        try:
            s.commit()
        except IntegrityError:
            # a concurrent request with the same idempotency key won the race
            s.rollback()
            prior = s.exec(select(Deployment).where(Deployment.owner_uid == owner_uid, Deployment.idempotency_key == idempotency_key)).first() if idempotency_key else None
            if prior and prior.source_sha256 == src_hash:
                return prior, False
            raise DeployError("IDEMPOTENCY_CONFLICT", "That idempotency key was already used for a different deployment.", 409) from None
        s.refresh(dep)
        snap = Deployment.model_validate(dep.model_dump())

    try:
        sourcefs.write_tree(ctx.data_dir / snap.id / "source", prepared)
    except Exception:
        _cleanup(snap.id, keep_artifact=False)
        _set_status(snap.id, DeployStatus.FAILED, error_code="STORAGE_ERROR", error_message="Couldn't store the uploaded files.", finished_at=utcnow())
        raise DeployError("STORAGE_ERROR", "Couldn't store the uploaded files.", 500) from None
    Logger(snap.id)("system", f"Queued {snap.file_count} files ({snap.total_bytes // 1024} KB) for {env}.")
    _audit("SITEHOST_CREATED", snap, actor=actor, files=snap.file_count, source_sha256=snap.source_sha256)
    worker.submit(("deploy", snap.id))
    return snap, True


# ── the pipeline ─────────────────────────────────────────────────────────────
def _should_cancel_fn(dep_id: str):
    state = {"at": 0.0, "value": False}

    def check() -> bool:
        if state["value"]:
            return True
        now = time.monotonic()
        if now - state["at"] < 0.7:
            return False
        state["at"] = now
        with _session() as s:
            d = s.get(Deployment, dep_id)
            state["value"] = bool(d and (d.cancel_requested or d.status == DeployStatus.CANCELLED.value))
        return state["value"]

    return check


class _Refs(HTMLParser):
    """Local resources an HTML page loads (what verification fetches)."""

    CHECK_REL = {"stylesheet", "icon", "shortcut icon", "manifest", "modulepreload", "preload", "apple-touch-icon"}

    def __init__(self):
        super().__init__()
        self.refs: list[str] = []

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag in ("script", "img", "source") and a.get("src"):
            self.refs.append(a["src"])
        elif tag == "link" and a.get("href") and (a.get("rel") or "").lower() in self.CHECK_REL:
            self.refs.append(a["href"])


async def _verify_async(host: str, spa: bool) -> list[str]:
    app = ctx.asgi_app
    problems: list[str] = []
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url=f"http://{host}", timeout=20.0) as client:
        r = await client.get("/")
        if r.status_code != 200:
            return [f"GET / returned {r.status_code}"]
        if "text/html" not in r.headers.get("content-type", ""):
            problems.append(f"GET / is {r.headers.get('content-type', 'unknown')}, not HTML")
        if not r.content.strip():
            problems.append("GET / is empty")
        parser = _Refs()
        parser.feed(r.text)
        seen: set[str] = set()
        for ref in parser.refs:
            if re.match(r"^(?:[a-z][a-z0-9+.-]*:|//|#)", ref, re.I):
                continue  # external, data:, mailto:, fragment
            path = urlparse(urljoin("http://x/", ref)).path
            if path in seen or path.endswith("/"):
                continue
            seen.add(path)
            if len(seen) > 60:
                break
            rr = await client.get(path)
            if rr.status_code != 200:
                problems.append(f"{path} returned {rr.status_code}")
        if spa:
            rr = await client.get("/__aakaar_route_check__")
            if rr.status_code != 200 or "text/html" not in rr.headers.get("content-type", ""):
                problems.append("single-page-app routing didn't fall back to index.html")
    return problems


def _verify(dep: Deployment, slug: str, spa: bool) -> list[str]:
    if ctx.asgi_app is None:
        raise _Failure("VERIFY_UNAVAILABLE", "This server isn't set up to verify releases, so it won't publish one.")
    host = f"{dep.id[:8]}.{slug}.{ctx.sites_domain}"
    return asyncio.run(_verify_async(host, spa))


def _manifest_and_artifact(dep: Deployment, plan: Plan, files: dict[str, bytes], source_root: Path, logger: Logger, cancelled, secret_values: Optional[list[str]] = None) -> tuple[dict, str]:
    """Copy the publishable files into an immutable artifact; return (manifest, sha)."""
    out_dir = (source_root / (plan.output_dir.strip("/") or ".")).resolve()
    src_resolved = source_root.resolve()
    if src_resolved != out_dir and src_resolved not in out_dir.parents:
        raise _Failure("BUILD_OUTPUT_MISSING", "The build output directory is outside the project.")
    if not out_dir.is_dir():
        raise _Failure("BUILD_OUTPUT_MISSING", f"The build finished but “{plan.output_dir}” wasn't created. Check the output directory in the build settings.")
    if not (out_dir / "index.html").is_file():
        raise _Failure("NO_INDEX", f"There's no index.html in “{plan.output_dir or '.'}”, so there's nothing to open at the site's address.")

    tmp = ctx.data_dir / dep.id / "site.tmp"
    sourcefs.remove_tree(tmp)
    tmp.mkdir(parents=True)
    entries: list[dict] = []
    total = 0
    published: dict[str, bytes] = {}
    for p in sorted(out_dir.rglob("*")):
        if cancelled():
            raise _Cancelled()
        rel = p.relative_to(out_dir).as_posix()
        top = rel.split("/")[0]
        if p.is_symlink() or not p.is_file() or top in (".git", "node_modules") or scanner.is_env_file(rel):
            continue
        data = p.read_bytes()
        total += len(data)
        if total > ctx.max_total_bytes:
            raise _Failure("TOO_LARGE", f"The site is over the {ctx.max_total_bytes // 1024 // 1024} MB limit.")
        dest = tmp / rel
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(data)
        published[rel] = data
        entries.append({"path": rel, "size": len(data), "sha256": hashlib.sha256(data).hexdigest()})

    logger("system", f"Packaged {len(entries)} files ({total // 1024} KB).")
    findings = scanner.scan(published)
    if findings:
        for f in findings[:20]:
            logger("system", f"  secret check: {f}")
        raise _Failure(
            "SECRETS_DETECTED",
            f"{len(findings)} possible secret{'s' if len(findings) != 1 else ''} found in files that would be public, e.g. {findings[0]}. "
            "Move them to server-side environment variables and remove them from the code, then deploy again.",
        )
    # A variable marked secret must never reach the public site (e.g. a build
    # that inlined it into a bundle). Name the file, never the value.
    leaked = [rel for rel, data in published.items() for v in (secret_values or []) if v.encode("utf-8") in data]
    if leaked:
        logger("system", f"  secret check: a secret environment variable's value appears in {leaked[0]}")
        raise _Failure(
            "SECRET_IN_OUTPUT",
            f"A secret environment variable ended up in the public files ({leaked[0]}). Only variables meant for the browser "
            "(e.g. VITE_…, NEXT_PUBLIC_…) should be used in frontend code — mark those as not secret, or stop using the secret there.",
        )
    artifact_sha = hashlib.sha256(json.dumps(entries, sort_keys=True).encode()).hexdigest()
    manifest = {
        "deployment_id": dep.id, "framework": plan.framework, "mode": plan.mode, "spa": plan.spa,
        "source_sha256": dep.source_sha256, "artifact_sha256": artifact_sha, "built_at": iso(utcnow()),
        "total_bytes": total, "files": entries,
    }
    (ctx.data_dir / dep.id / "manifest.json").write_text(json.dumps(manifest, indent=1), "utf-8")
    final = artifact_dir(ctx, dep.id)
    sourcefs.remove_tree(final)
    os.replace(tmp, final)  # the artifact appears all at once
    return manifest, artifact_sha


def _activate(dep_id: str, from_status: DeployStatus, rollback: bool, actor: str) -> None:
    """Make dep_id the live release. One transaction; the previous release is retired."""
    with _session() as s:
        dep = s.get(Deployment, dep_id)
        target = s.get(DeployTarget, dep.target_id) if dep else None
        if not dep or not target:
            raise _Failure("NOT_FOUND", "The deployment disappeared.")
        check_transition(dep.status, DeployStatus.LIVE)
        prev_id = target.active_deployment_id
        previous = s.get(Deployment, prev_id) if prev_id and prev_id != dep.id else None
        dep.status = DeployStatus.LIVE.value
        dep.stage = "release"
        dep.live_at = utcnow()
        dep.finished_at = dep.finished_at or utcnow()
        dep.error_code = dep.error_message = None
        dep.cancel_requested = False  # a stale flag mustn't cancel a later rollback
        s.add(dep)
        if previous and previous.status == DeployStatus.LIVE.value:
            previous.status = DeployStatus.SUPERSEDED.value
            s.add(previous)
        target.active_deployment_id = dep.id
        s.add(target)
        if not rollback:
            from app.services import events

            events.deploy_finished(s, target.owner_uid, deployment_id=dep.id, app=target.name or target.slug, ok=True,
                                   url=ctx.site_url(target.slug) or "")
        s.commit()  # pointer + both statuses change together
        s.refresh(dep)  # commit expired the rows; read them back before the session closes
        snap = Deployment.model_validate(dep.model_dump())
        prev_snap = None
        if previous:
            s.refresh(previous)
            prev_snap = Deployment.model_validate(previous.model_dump())
    resolver.invalidate()
    _audit("SITEHOST_ACTIVATED", snap, actor=actor, rollback=rollback, previous=prev_id)
    # Maintenance IO: register / re-verify the live app (best-effort, never blocks a release)
    try:
        from app.maintenance import integration as _maint

        if _maint.ACTIVE:
            _maint.on_release(snap)
    except Exception:  # noqa: BLE001
        log.exception("maintenance hook failed for %s", dep_id)
    if prev_snap is not None and prev_snap.status == DeployStatus.SUPERSEDED.value:
        _audit("SITEHOST_STATE", prev_snap, from_status=DeployStatus.LIVE.value, to_status=DeployStatus.SUPERSEDED.value, superseded_by=dep_id)


def _prune(target_id: str) -> None:
    """Delete artifacts of old releases, keeping the live one and recent history (≥ 2)."""
    keep = max(2, ctx.keep_releases)
    with _session() as s:
        target = s.get(DeployTarget, target_id)
        if not target:
            return
        old = s.exec(
            select(Deployment).where(Deployment.target_id == target_id, Deployment.status == DeployStatus.SUPERSEDED.value).order_by(Deployment.created_at.desc())  # type: ignore[attr-defined]
        ).all()
        for dep in old[keep - 1 :]:
            if dep.id != target.active_deployment_id and (ctx.data_dir / dep.id).exists():
                sourcefs.remove_tree(ctx.data_dir / dep.id)
                dep.stage = "pruned"
                s.add(dep)
        s.commit()


def run_deploy(dep_id: str) -> None:
    """Execute one deployment end to end. Never raises."""
    logger = Logger(dep_id)
    cancelled = _should_cancel_fn(dep_id)
    try:
        dep = _get(dep_id)
        if dep.status != DeployStatus.QUEUED.value:
            return  # cancelled while it waited
        dep = _set_status(dep_id, DeployStatus.BUILDING, stage="validate", started_at=utcnow())
        with _session() as s:
            target = s.get(DeployTarget, dep.target_id)
            slug = target.slug
        root = ctx.data_dir / dep_id
        logger("system", f"Deploying to {dep.env}.")

        # 1. validate: what is this and can we host it? (the project's build
        #    settings override what detection guessed)
        files = sourcefs.read_tree(root / "source")
        try:
            plan, cfg_notes = projectcfg.plan_for(files, dep.owner_uid, dep.project_id)
            build_vars, secret_values = projectcfg.build_env(dep.owner_uid, dep.project_id, dep.env)
        except projectcfg.ConfigError as e:
            raise _Failure(e.code, e.message) from None
        except vault.VaultError as e:
            raise _Failure("VAULT_UNAVAILABLE", str(e)) from None
        redact = projectcfg.redactor(secret_values)
        for note in plan.notes + cfg_notes:
            logger("system", note)
        if build_vars:
            names = ", ".join(sorted(build_vars))
            logger("system", f"Environment ({dep.env}): {len(build_vars)} variable{'s' if len(build_vars) != 1 else ''} — {names[:300]}")
        with _session() as s:
            row = s.get(Deployment, dep_id)
            row.framework, row.mode = plan.framework, plan.mode
            s.add(row)
            s.commit()
        logger("system", f"Detected: {plan.framework} ({plan.mode}).")
        if not plan.supported:
            raise _Failure("UNSUPPORTED_RUNTIME" if plan.mode == "runtime" else "UNRECOGNISED_PROJECT", plan.reason)
        if cancelled():
            raise _Cancelled()

        # 2. scan: nothing secret may end up in a public site
        _set_status(dep_id, DeployStatus.BUILDING, stage="scan")
        paths = list(files) if plan.mode == "static" else [p for p in files if scanner.is_env_file(p)]
        findings = scanner.scan(files, paths)
        if findings:
            for f in findings[:20]:
                logger("system", f"  secret check: {f}")
            raise _Failure(
                "SECRETS_DETECTED",
                f"{len(findings)} possible secret{'s' if len(findings) != 1 else ''} found in the project, e.g. {findings[0]}. "
                "Move them to server-side environment variables and remove them from the code, then deploy again.",
            )
        logger("system", "No secrets found in the files to publish.")
        if cancelled():
            raise _Cancelled()

        # 3. build
        source_root = root / "source" / plan.root.rstrip("/") if plan.root else root / "source"
        if plan.mode == "build":
            _set_status(dep_id, DeployStatus.BUILDING, stage="build")
            run_build(
                plan, source_root, root / "scratch", ctx=ctx, log=lambda stream, line: logger(stream, redact(line)),
                should_cancel=cancelled, sandbox=ctx.sandbox, extra_env=build_vars,
            )
        else:
            _set_status(dep_id, DeployStatus.BUILDING, stage="build")
            logger("system", "Static site — no build step.")
        if cancelled():
            raise _Cancelled()

        # 4. package: an immutable, checksummed artifact
        _set_status(dep_id, DeployStatus.BUILDING, stage="package")
        manifest, artifact_sha = _manifest_and_artifact(dep, plan, files, source_root, logger, cancelled, secret_values)
        sourcefs.remove_tree(root / "source")  # the artifact is what matters now
        sourcefs.remove_tree(root / "scratch")
        if cancelled():
            raise _Cancelled()

        # 5. verify the candidate through the app's real routing, before it can go live
        dep = _set_status(dep_id, DeployStatus.VERIFYING, stage="verify", artifact_sha256=artifact_sha)
        logger("verify", f"Checking {ctx.site_url(f'{dep_id[:8]}.{slug}')} …")
        problems = _verify(dep, slug, plan.spa)
        if problems:
            for p in problems[:15]:
                logger("verify", f"  ✗ {p}")
            raise _Failure("VERIFY_FAILED", f"The site didn't pass its checks ({problems[0]}). It was not published; your live site is unchanged.")
        logger("verify", "✓ The page and the files it loads respond correctly.")
        if cancelled():
            raise _Cancelled()

        # 6. go live
        _activate(dep_id, DeployStatus.VERIFYING, rollback=False, actor="SYSTEM")
        logger("system", f"✓ Live at {ctx.site_url(slug)}")
        _cleanup(dep_id, keep_artifact=True)
        _prune(dep.target_id)
    except _Cancelled:
        logger("system", "Cancelled.")
        try:
            _set_status(dep_id, DeployStatus.CANCELLED, finished_at=utcnow())
        except (InvalidTransition, DeployError):
            pass
        _cleanup(dep_id, keep_artifact=False)
    except _Failure as f:
        _fail(dep_id, f.code, f.message, logger)
    except BuildError as b:
        if b.code == "CANCELLED":
            logger("system", "Cancelled.")
            try:
                _set_status(dep_id, DeployStatus.CANCELLED, finished_at=utcnow())
            except (InvalidTransition, DeployError):
                pass
            _cleanup(dep_id, keep_artifact=False)
        else:
            _fail(dep_id, b.code, b.message, logger)
    except InvalidTransition as e:
        log.warning("deployment %s: %s", dep_id, e)  # e.g. cancelled underneath us
    except Exception:  # noqa: BLE001
        log.exception("deployment %s crashed", dep_id)
        _fail(dep_id, "INTERNAL_ERROR", "Something went wrong on our side. Nothing was published — please try again.", logger)


def run_rollback(dep_id: str, actor: str = "USER") -> None:
    """Re-verify an older release and, if it passes, make it live again."""
    logger = Logger(dep_id)
    cancelled = _should_cancel_fn(dep_id)
    try:
        dep = _get(dep_id)
        if dep.status != DeployStatus.ROLLING_BACK.value:
            return
        with _session() as s:
            slug = s.get(DeployTarget, dep.target_id).slug
        manifest = resolver.manifest(dep_id)
        if manifest is None or not artifact_dir(ctx, dep_id).is_dir():
            raise _Failure("ARTIFACT_MISSING", "The files for this release were removed, so it can't be restored.")
        logger("verify", f"Rolling back: checking {ctx.site_url(f'{dep_id[:8]}.{slug}')} …")
        problems = _verify(dep, slug, bool(manifest.get("spa")))
        if problems:
            for p in problems[:15]:
                logger("verify", f"  ✗ {p}")
            raise _Failure("VERIFY_FAILED", f"This release didn't pass its checks ({problems[0]}), so the live site was left as it is.")
        if cancelled():
            raise _Cancelled()
        _activate(dep_id, DeployStatus.ROLLING_BACK, rollback=True, actor=actor)
        logger("system", f"✓ Rolled back — live at {ctx.site_url(slug)}")
    except (_Failure, _Cancelled, BuildError) as e:
        message = getattr(e, "message", "Cancelled.")
        logger("system", f"✗ Rollback stopped: {message}")
        try:
            _set_status(dep_id, DeployStatus.SUPERSEDED, error_code=getattr(e, "code", "CANCELLED"), error_message=message)
        except (InvalidTransition, DeployError):
            pass
    except InvalidTransition as e:
        log.warning("rollback %s: %s", dep_id, e)
    except Exception:  # noqa: BLE001
        log.exception("rollback %s crashed", dep_id)
        logger("system", "✗ Rollback failed on our side. The live site was not changed.")
        try:
            _set_status(dep_id, DeployStatus.SUPERSEDED, error_code="INTERNAL_ERROR", error_message="The rollback failed on our side; the live site wasn't changed.")
        except (InvalidTransition, DeployError):
            pass


# ── user actions ─────────────────────────────────────────────────────────────
def _owned(owner_uid: str, dep_id: str) -> Deployment:
    """A deployment the caller owns — otherwise indistinguishable from a missing one."""
    with _session() as s:
        dep = s.get(Deployment, dep_id)
        if not dep or dep.owner_uid != owner_uid:
            raise DeployError("NOT_FOUND", "Deployment not found.", 404)
        return dep


def get_deployment(owner_uid: str, dep_id: str) -> dict:
    return public(_owned(owner_uid, dep_id))


def read_logs(owner_uid: str, dep_id: str, after: int = 0, limit: int = 500) -> dict:
    dep = _owned(owner_uid, dep_id)
    with _session() as s:
        rows = s.exec(
            select(DeployLog).where(DeployLog.deployment_id == dep_id, DeployLog.seq > after).order_by(DeployLog.seq).limit(max(1, min(limit, 2000)))  # type: ignore[arg-type]
        ).all()
    return {
        "status": dep.status, "stage": dep.stage,
        "logs": [{"seq": r.seq, "ts": iso(r.ts), "stream": r.stream, "line": r.line} for r in rows],
        "next": rows[-1].seq if rows else after,
    }


def list_deployments(owner_uid: str, project_id: str, env: Optional[str] = None, limit: int = 50) -> list[dict]:
    with _session() as s:
        q = select(Deployment).where(Deployment.owner_uid == owner_uid, Deployment.project_id == project_id)
        if env:
            q = q.where(Deployment.env == env)
        rows = s.exec(q.order_by(Deployment.created_at.desc()).limit(max(1, min(limit, 200)))).all()  # type: ignore[attr-defined]
        targets = {t.id: t for t in s.exec(select(DeployTarget).where(DeployTarget.owner_uid == owner_uid, DeployTarget.project_id == project_id)).all()}
    return [public(d, targets.get(d.target_id)) for d in rows]


def list_targets(owner_uid: str, project_id: str) -> list[dict]:
    with _session() as s:
        targets = s.exec(select(DeployTarget).where(DeployTarget.owner_uid == owner_uid, DeployTarget.project_id == project_id)).all()
        out = []
        for t in targets:
            active = s.get(Deployment, t.active_deployment_id) if t.active_deployment_id else None
            out.append({
                "env": t.env, "url": ctx.site_url(t.slug) if active else None,
                "active_deployment_id": t.active_deployment_id, "commit": active.commit if active else None,
                "live_at": iso(active.live_at) if active else None,
            })
    return sorted(out, key=lambda r: ENVIRONMENTS.index(r["env"]))


def list_target_ids(owner_uid: str, project_id: str) -> list[str]:
    with _session() as s:
        return [t.id for t in s.exec(select(DeployTarget).where(DeployTarget.owner_uid == owner_uid, DeployTarget.project_id == project_id)).all()]


ACTIVITY_LABELS = {
    "SITEHOST_CREATED": "Deployment queued",
    "SITEHOST_ACTIVATED": "Went live",
    "SITEHOST_CANCEL_REQUESTED": "Cancel requested",
    "SITEHOST_ROLLBACK_REQUESTED": "Rollback requested",
    "SITEHOST_HEALTH_DOWN": "Site down",
    "SITEHOST_HEALTH_UP": "Site back up",
}


def activity(owner_uid: str, project_id: str, limit: int = 100) -> list[dict]:
    """The project's audit trail (only this owner's events), newest first."""
    from app.models.pipeline import AuditEvent

    with _session() as s:
        rows = s.exec(
            select(AuditEvent).where(AuditEvent.project_id == project_id, AuditEvent.event_type.startswith("SITEHOST_"))  # type: ignore[attr-defined]
            .order_by(AuditEvent.created_at.desc()).limit(limit * 3)  # type: ignore[attr-defined]
        ).all()
    out = []
    for r in rows:
        p = r.payload or {}
        if p.get("owner") != owner_uid:
            continue
        if r.event_type == "SITEHOST_STATE":
            to = p.get("to_status")
            if to not in ("FAILED", "CANCELLED", "SUPERSEDED", "LIVE") or to == "LIVE":
                continue  # the in-between steps are in the deployment's log; LIVE is SITEHOST_ACTIVATED
            label = {"FAILED": "Deployment failed", "CANCELLED": "Deployment cancelled", "SUPERSEDED": "Replaced by a newer release"}[to]
        else:
            label = ACTIVITY_LABELS.get(r.event_type, r.event_type.replace("SITEHOST_", "").replace("_", " ").title())
        out.append({
            "type": r.event_type, "label": label, "at": iso(r.created_at), "actor": r.actor_type,
            "env": p.get("env"), "deployment_id": p.get("deployment_id"), "error_code": p.get("error_code"),
            "detail": p.get("error") or (f"rollback from {p['previous'][:8]}" if p.get("rollback") and p.get("previous") else None),
        })
        if len(out) >= limit:
            break
    return out


def list_projects(owner_uid: str, limit: int = 50) -> list[dict]:
    """The caller's projects: name, what's live where, and the latest deployment."""
    with _session() as s:
        targets = s.exec(select(DeployTarget).where(DeployTarget.owner_uid == owner_uid)).all()
        by_project: dict[str, list[DeployTarget]] = {}
        for t in targets:
            by_project.setdefault(t.project_id, []).append(t)
        out = []
        for project_id, ts in by_project.items():
            latest = s.exec(
                select(Deployment).where(Deployment.owner_uid == owner_uid, Deployment.project_id == project_id).order_by(Deployment.created_at.desc())  # type: ignore[attr-defined]
            ).first()
            live = {}
            for t in ts:
                if t.active_deployment_id:
                    live[t.env] = ctx.site_url(t.slug)
            name = next((t.name for t in sorted(ts, key=lambda t: t.updated_at or t.created_at, reverse=True) if t.name), "") or project_id
            out.append({
                "project_id": project_id, "name": name, "live": live,
                "latest": {"id": latest.id, "env": latest.env, "status": latest.status, "created_at": iso(latest.created_at)} if latest else None,
                "updated_at": iso(latest.created_at if latest else max(t.created_at for t in ts)),
            })
    out.sort(key=lambda p: p["updated_at"] or "", reverse=True)
    return out[: max(1, min(limit, 200))]


def analyze(files: Mapping[str, Any]) -> dict:
    """What a deployment of these files would do — without storing or running anything."""
    try:
        prepared = sourcefs.prepare(files, ctx)
    except sourcefs.SourceError as e:
        return {"ok": False, "error": {"code": e.code, "message": e.message}}
    plan = detect(prepared)
    paths = list(prepared) if plan.mode == "static" else [p for p in prepared if scanner.is_env_file(p)]
    findings = scanner.scan(prepared, paths) if plan.supported else []
    needs_build = plan.mode == "build"
    blockers = []
    if not plan.supported:
        blockers.append({"code": "UNSUPPORTED_RUNTIME" if plan.mode == "runtime" else "UNRECOGNISED_PROJECT", "message": plan.reason})
    elif needs_build and not ctx.allow_local_builds and ctx.sandbox is None:
        blockers.append({"code": "BUILD_SANDBOX_UNAVAILABLE", "message": "This project needs a build step, and builds are turned off on this server (set SITEHOST_ALLOW_LOCAL_BUILDS=true on a machine where you trust the code)."})
    if findings:
        blockers.append({"code": "SECRETS_DETECTED", "message": f"{len(findings)} possible secret(s) would be published, e.g. {findings[0]}."})
    return {
        "ok": not blockers,
        "plan": plan.public(),
        "files": len(prepared),
        "total_bytes": sum(len(v) for v in prepared.values()),
        "has_index": any(p == f"{plan.root}index.html" for p in prepared),
        "findings": [str(f) for f in findings[:20]],
        "blockers": blockers,
    }


def cancel(owner_uid: str, dep_id: str) -> dict:
    dep = _owned(owner_uid, dep_id)
    st = DeployStatus(dep.status)
    if st is DeployStatus.QUEUED:
        _set_status(dep_id, DeployStatus.CANCELLED, finished_at=utcnow())
        Logger(dep_id)("system", "Cancelled before it started.")
        _cleanup(dep_id, keep_artifact=False)
    elif st in (DeployStatus.BUILDING, DeployStatus.VERIFYING, DeployStatus.ROLLING_BACK):
        with _session() as s:
            row = s.get(Deployment, dep_id)
            row.cancel_requested = True
            s.add(row)
            s.commit()
        Logger(dep_id)("system", "Cancel requested…")
    else:
        raise DeployError("NOT_CANCELLABLE", f"A {st.value.lower()} deployment can't be cancelled.", 409)
    _audit("SITEHOST_CANCEL_REQUESTED", dep, actor="USER")
    return public(_get(dep_id))


def rollback(owner_uid: str, dep_id: str) -> dict:
    """Make an older release live again (after re-verifying it)."""
    dep = _owned(owner_uid, dep_id)
    st = DeployStatus(dep.status)
    if st is DeployStatus.LIVE:
        raise DeployError("ALREADY_LIVE", "This release is already live.", 409)
    if st is not DeployStatus.SUPERSEDED:
        raise DeployError("NOT_ROLLBACK_TARGET", "Only a release that was live before can be restored.", 409)
    if not artifact_dir(ctx, dep_id).is_dir() or resolver.manifest(dep_id) is None:
        raise DeployError("ARTIFACT_MISSING", "The files for this release were removed, so it can't be restored.", 410)
    _set_status(dep_id, DeployStatus.ROLLING_BACK, stage="rollback", error_code=None, error_message=None, cancel_requested=False)
    Logger(dep_id)("system", "Rollback requested.")
    _audit("SITEHOST_ROLLBACK_REQUESTED", dep, actor="USER")
    worker.submit(("rollback", dep_id))
    return public(_get(dep_id))


def capabilities() -> dict:
    return {
        "environments": list(ENVIRONMENTS),
        "supported": [
            {"mode": "static", "frameworks": ["Plain HTML/CSS/JS"], "needs_build": False},
            {"mode": "build", "frameworks": ["Vite", "Create React App", "Next.js static export"], "needs_build": True, "enabled": ctx.allow_local_builds},
        ],
        # Honest: what the platform can't do on this server yet.
        "not_yet": [
            "Backend / full-stack runtime",
            "Isolated build containers (Docker)",
            "Route 53 and other DNS-provider APIs (manual records work with any provider)",
            "Email / Slack alert delivery (alerts are in each project's Activity)",
            "CDN in front of hosted sites",
        ],
        "platform": {
            "worker": _worker_mode(),
            "git": True,
            "env_vars": True,
            "build_settings": True,
            "monitoring": True,
            "usage_and_quotas": True,
            "dns_providers": ["cloudflare"],
        },
        "builds_enabled": ctx.allow_local_builds,
        "limits": {"max_files": ctx.max_files, "max_file_mb": ctx.max_file_bytes // 1024 // 1024, "max_total_mb": ctx.max_total_bytes // 1024 // 1024, "kept_releases": max(2, ctx.keep_releases)},
        "hosting": {"domain": ctx.sites_domain},
        "domains": {
            "enabled": True,
            "public_ip": ctx.public_ip or None,
            "cname_target": ctx.cname_target or None,
            "https": ctx.tls_mode == "on-demand",
            "registrars": [{"id": r["id"], "name": r["name"], "dns_url": r["dns_url"]} for r in _domains.REGISTRARS],
            # localhost hosting can't be reached from the internet: DNS can be
            # verified, but visitors only arrive once the platform runs on a public server
            "internet_reachable": ctx.sites_domain not in ("localhost", "127.0.0.1") and bool(ctx.public_ip or ctx.cname_target or ctx.sites_domain),
        },
    }


# ── worker & recovery ────────────────────────────────────────────────────────
def _worker_mode() -> str:
    from app.sitehost.worker import mode

    return mode()


class Worker:
    """Runs jobs on background threads. `inline=True` runs them in the caller (tests)."""

    def __init__(self, threads: int = 2, inline: bool = False):
        self.inline = inline
        self._q: "queue.Queue[tuple[str, str]]" = queue.Queue()
        self._threads: list[threading.Thread] = []
        self._n = threads
        self._locks: dict[str, threading.Lock] = {}
        self._guard = threading.Lock()
        self._stop = threading.Event()

    def _target_lock(self, dep_id: str) -> threading.Lock:
        with _session() as s:
            dep = s.get(Deployment, dep_id)
            key = dep.target_id if dep else dep_id
        with self._guard:
            return self._locks.setdefault(key, threading.Lock())

    def _run(self, job: tuple[str, str]) -> None:
        kind, dep_id = job
        try:
            with self._target_lock(dep_id):  # one release at a time per environment
                (run_deploy if kind == "deploy" else run_rollback)(dep_id)
        except Exception:  # noqa: BLE001
            log.exception("worker job %s failed", job)

    def submit(self, job: tuple[str, str]) -> None:
        if self.inline:
            self._run(job)
        elif _worker_mode() == "external":
            return  # the job is the database row; a lease worker (worker.py) claims it
        else:
            self._q.put(job)

    def _loop(self) -> None:
        while not self._stop.is_set():
            try:
                job = self._q.get(timeout=0.5)
            except queue.Empty:
                continue
            self._run(job)

    def start(self) -> None:
        if self.inline or self._threads:
            return
        self._stop.clear()
        for i in range(self._n):
            t = threading.Thread(target=self._loop, name=f"deployer-{i}", daemon=True)
            t.start()
            self._threads.append(t)

    def stop(self) -> None:
        self._stop.set()
        for t in self._threads:
            t.join(timeout=2)
        self._threads.clear()


worker = Worker()


def recover() -> dict:
    """After a restart: fail what was interrupted, re-queue what was waiting."""
    counts = {"failed": 0, "requeued": 0, "restored": 0}
    with _session() as s:
        rows = s.exec(select(Deployment).where(Deployment.status.in_([st.value for st in IN_PROGRESS]))).all()  # type: ignore[attr-defined]
        rows = [Deployment.model_validate(r.model_dump()) for r in rows]
    for dep in rows:
        st = DeployStatus(dep.status)
        logger = Logger(dep.id)
        if st is DeployStatus.QUEUED and (ctx.data_dir / dep.id / "source").is_dir():
            logger("system", "Server restarted — re-queued.")
            worker.submit(("deploy", dep.id))
            counts["requeued"] += 1
        elif st is DeployStatus.ROLLING_BACK:
            logger("system", "Server restarted during a rollback — the live site was not changed.")
            _set_status(dep.id, DeployStatus.SUPERSEDED, error_code="SERVER_RESTARTED", error_message="The server restarted during the rollback; the live site wasn't changed.")
            counts["restored"] += 1
        else:
            logger("system", "✗ The server restarted while this was running.")
            _set_status(dep.id, DeployStatus.FAILED, error_code="SERVER_RESTARTED", error_message="The server restarted while this deployment was running. Please deploy again.", finished_at=utcnow())
            _cleanup(dep.id, keep_artifact=False)
            counts["failed"] += 1
    return counts
