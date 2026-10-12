# app/agents/deploy/engine.py
# Agent 5 — Deploy. Runs Connect (Agent 4) and the AWS steps for one app,
# recording every step on the Deployment row so the UI can show progress and a
# failed deploy can be retried from where it stopped.
#
#   request  -> prepare_deployment()  validate + bundle + store + row + job
#   worker   -> run_deployment()      upload, build, configure, ship, verify
#
# Without AWS configuration the engine still runs Connect and stores the
# bundle (status BUNDLED), so local development and CI never need an account.

import asyncio
import logging
import re
import secrets
from datetime import datetime, timezone
from typing import Any, Callable, Optional
from uuid import UUID

import httpx
from sqlmodel import Session, select

from app.models import engine as db_engine
from app.models.deployment import AppHealth, Deployment, DeploymentStatus
from app.services.artifacts import store
from app.services.outbox import emit

from .aws import AwsDeployer, DeployConfig, DeployStepError
from .bundle import Bundle, BundleError, app_slug, assemble

log = logging.getLogger("aakaario.deploy")

ENV_KEY = re.compile(r"^[A-Z][A-Z0-9_]{0,63}$")
RESERVED_ENV = {"DATABASE_URL", "PORT", "API_PORT", "NODE_ENV", "JWT_SECRET"}
MAX_ENV = 50


def deploy_configured() -> bool:
    return not DeployConfig.from_env().missing()


def _now() -> datetime:
    return datetime.now(timezone.utc)


def validate_env(env: dict[str, str] | None) -> dict[str, str]:
    env = env or {}
    if len(env) > MAX_ENV:
        raise BundleError(f"At most {MAX_ENV} environment variables")
    clean: dict[str, str] = {}
    for key, value in env.items():
        if not ENV_KEY.match(str(key)):
            raise BundleError(f"Invalid environment variable name: {key!r}")
        if key in RESERVED_ENV:
            raise BundleError(f"{key} is managed by the platform")
        value = str(value)
        if len(value) > 4096:
            raise BundleError(f"{key} is too long")
        clean[key] = value
    return clean


# ── request side ────────────────────────────────────────────────────────────
def prepare_deployment(*, user_id: str, project_id: str, app_name: str, files: list[dict],
                       env: dict[str, str] | None = None) -> tuple[Deployment, Bundle]:
    """Validate, bundle and store; create/refresh the Deployment row. Raises BundleError."""
    cfg = DeployConfig.from_env()
    slug = app_slug(app_name, user_id, project_id)
    host = f"{slug}.{cfg.apps_domain}" if cfg.apps_domain else f"{slug}.apps.localhost"
    bundle = assemble(files, slug=slug, host=host)
    user_env = validate_env(env)

    key = f"bundles/{slug}/{bundle.sha256}.zip"
    store.put(key, bundle.zip_bytes, content_type="application/zip")

    # User secrets go straight to Secrets Manager, never into our database or
    # the job queue. Without AWS they are not kept at all (nothing would use them).
    if user_env and not cfg.missing():
        AwsDeployer(cfg).ensure_secret(f"{slug}-user", user_env)

    with Session(db_engine) as session:
        dep = session.exec(select(Deployment).where(Deployment.app_slug == slug)).first()
        if dep is not None and dep.user_id != str(user_id):
            raise BundleError("This app name is taken")
        if dep is None:
            dep = Deployment(user_id=str(user_id), project_id=str(project_id), app_slug=slug)
        dep.app_name = (app_name or "app")[:120]
        dep.status = DeploymentStatus.PENDING.value
        dep.bundle_key = key
        dep.bundle_sha256 = bundle.sha256
        dep.region = cfg.region or None
        dep.error = None
        dep.steps = [{"name": "connect", "status": "done", "detail": bundle.notes,
                      "at": _now().isoformat()}]
        dep.resources = {**(dep.resources or {}), "user_env_keys": sorted(user_env),
                         "has_database": bundle.has_database}
        dep.updated_at = _now()
        session.add(dep)
        session.commit()
        session.refresh(dep)
    return dep, bundle


def get_deployment(dep_id: str) -> Optional[Deployment]:
    try:
        key = UUID(str(dep_id))
    except ValueError:
        return None
    with Session(db_engine) as session:
        return session.get(Deployment, key)


def list_deployments(user_id: str) -> list[Deployment]:
    with Session(db_engine) as session:
        stmt = (select(Deployment).where(Deployment.user_id == str(user_id))
                .where(Deployment.status != DeploymentStatus.DELETED.value)
                .order_by(Deployment.updated_at.desc()).limit(100))  # type: ignore[union-attr]
        return list(session.exec(stmt))


def deployment_view(dep: Deployment) -> dict[str, Any]:
    return {
        "id": str(dep.id), "project_id": dep.project_id, "app": dep.app_slug, "name": dep.app_name,
        "status": dep.status, "url": dep.url, "region": dep.region, "health": dep.health,
        "steps": dep.steps, "error": dep.error,
        "updated_at": dep.updated_at.isoformat() if dep.updated_at else None,
    }


# ── worker side ─────────────────────────────────────────────────────────────
class _Recorder:
    """Persists step progress so the UI can poll it and retries can resume."""

    def __init__(self, dep_id: UUID):
        self.dep_id = dep_id

    def update(self, **fields: Any) -> Deployment:
        with Session(db_engine) as session:
            dep = session.get(Deployment, self.dep_id)
            assert dep is not None
            for k, v in fields.items():
                setattr(dep, k, v)
            dep.updated_at = _now()
            session.add(dep)
            session.commit()
            session.refresh(dep)
            return dep

    def step(self, name: str, fn: Callable[[], Any]) -> Any:
        dep = get_deployment(str(self.dep_id))
        assert dep is not None
        steps = [s for s in (dep.steps or []) if s.get("name") != name]
        steps.append({"name": name, "status": "running", "at": _now().isoformat()})
        self.update(steps=steps)
        try:
            result = fn()
        except Exception as e:
            steps[-1] = {**steps[-1], "status": "failed", "finished": _now().isoformat()}
            self.update(steps=steps)
            raise e
        steps[-1] = {**steps[-1], "status": "done", "finished": _now().isoformat()}
        self.update(steps=steps)
        return result


def _run_sync(dep_id: UUID, deployer_factory: Callable[[DeployConfig], AwsDeployer]) -> dict[str, Any]:
    dep = get_deployment(str(dep_id))
    if dep is None:
        raise DeployStepError("Deployment not found")
    rec = _Recorder(dep_id)
    cfg = DeployConfig.from_env()

    if cfg.missing():
        rec.update(status=DeploymentStatus.BUNDLED.value,
                   error=None, url=None)
        return {"status": DeploymentStatus.BUNDLED.value, "bundle_key": dep.bundle_key,
                "note": "AWS is not configured on this server; the deployable bundle is ready.",
                "missing_config": cfg.missing()}

    aws = deployer_factory(cfg)
    slug = dep.app_slug
    host = f"{slug}.{cfg.apps_domain}"
    url = f"https://{host}"
    tag = (dep.bundle_sha256 or "latest")[:16]
    resources = dict(dep.resources or {})

    rec.update(status=DeploymentStatus.BUILDING.value)
    data = store.get(dep.bundle_key or "")
    source_key = rec.step("upload", lambda: aws.upload_source(slug, dep.bundle_sha256 or tag, data))
    repo = rec.step("repository", lambda: aws.ensure_repository(slug))
    image = rec.step("build", lambda: aws.build_image(repo, tag, source_key))
    rec.update(image_uri=image, status=DeploymentStatus.DEPLOYING.value)

    def _configure() -> tuple[str, list[str]]:
        values: dict[str, str] = {"JWT_SECRET": secrets.token_urlsafe(48)}
        if resources.get("has_database"):
            db_url = aws.ensure_database(slug)
            if db_url:
                values["DATABASE_URL"] = db_url
        arn = aws.ensure_secret(slug, values)
        return arn, sorted(values)

    secret_arn, secret_keys = rec.step("configure", _configure)
    task_def = rec.step("task", lambda: aws.register_task(slug, image, secret_arn, secret_keys, url))
    tg = rec.step("target_group", lambda: aws.ensure_target_group(slug))
    listener, rule = rec.step("route", lambda: aws.ensure_route(host, tg))
    rec.step("dns", lambda: aws.ensure_dns(host, listener))
    resources.update(secret_arn=secret_arn, task_definition_arn=task_def, target_group_arn=tg,
                     listener_arn=listener, rule_arn=rule)
    rec.update(resources=resources)
    service = rec.step("service", lambda: aws.ensure_service(slug, task_def, tg))
    resources["service_arn"] = service
    rec.update(resources=resources)
    rec.step("stabilise", lambda: aws.wait_stable(slug))
    rec.step("verify", lambda: _http_check(url))
    rec.update(status=DeploymentStatus.LIVE.value, url=url, error=None,
               health=AppHealth.UP.value, health_failures=0, health_changed_at=_now())
    return {"status": DeploymentStatus.LIVE.value, "url": url, "image": image}


def _http_check(url: str, attempts: int = 6) -> None:
    import time

    last = None
    for i in range(attempts):
        try:
            r = httpx.get(url, timeout=10, follow_redirects=True)
            if r.status_code < 500:
                return
            last = f"HTTP {r.status_code}"
        except httpx.HTTPError as e:
            last = type(e).__name__
        time.sleep(min(2 ** i, 15))
    raise DeployStepError(f"The app is deployed but not answering ({last}).")


async def run_deployment(dep_id: str, *, deployer_factory: Callable[[DeployConfig], AwsDeployer] = AwsDeployer
                         ) -> dict[str, Any]:
    key = UUID(str(dep_id))
    dep = get_deployment(dep_id)
    assert dep is not None
    try:
        # boto3 is blocking; keep it off the event loop.
        result = await asyncio.to_thread(_run_sync, key, deployer_factory)
    except Exception as e:
        message = str(e) if isinstance(e, (DeployStepError, BundleError)) else "Deployment failed unexpectedly."
        if not isinstance(e, (DeployStepError, BundleError)):
            log.exception("deployment %s crashed", dep_id)
        _Recorder(key).update(status=DeploymentStatus.FAILED.value, error=message[:1000])
        _emit(dep.user_id, dep, "deploy.failed", {"error": message[:300]})
        raise DeployStepError(message) from e

    final = get_deployment(dep_id)
    assert final is not None
    if result["status"] == DeploymentStatus.LIVE.value:
        # IP-31: the key milestone — Deal moves to "Live" in Orion.
        _emit(final.user_id, final, "deploy.succeeded", {"app_id": final.app_slug, "url": final.url,
                                                          "region": final.region})
    return {**result, "deployment": deployment_view(final)}


def _emit(user_id: str, dep: Deployment, event_type: str, payload: dict) -> None:
    with Session(db_engine) as session:
        emit(session, event_type, tenant_key=str(user_id), subject=("project", dep.project_id),
             agent=5, payload={"deployment_id": str(dep.id), "app": dep.app_slug, **payload})
        session.commit()


def destroy_deployment(dep_id: str, *, deployer_factory: Callable[[DeployConfig], AwsDeployer] = AwsDeployer) -> None:
    dep = get_deployment(dep_id)
    if dep is None:
        return
    cfg = DeployConfig.from_env()
    if not cfg.missing() and dep.status != DeploymentStatus.BUNDLED.value:
        deployer_factory(cfg).destroy(dep.app_slug, dep.resources or {})
    _Recorder(dep.id).update(status=DeploymentStatus.DELETED.value, url=None, health=AppHealth.UNKNOWN.value)
    _emit(dep.user_id, dep, "deploy.deleted", {})


__all__ = ["BundleError", "deploy_configured", "deployment_view", "destroy_deployment",
           "get_deployment", "list_deployments", "prepare_deployment", "run_deployment"]
