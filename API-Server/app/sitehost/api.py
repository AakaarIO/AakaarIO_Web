# app/sitehost/api.py
#
# The Site Host engine's HTTP API, versioned under /api/v1/app/sitehost.
#
#   POST  /deployments                      create (202; 200 if it's a duplicate)
#   GET   /deployments/{id}                 status
#   GET   /deployments/{id}/logs?after=N    log lines after sequence N
#   POST  /deployments/{id}/cancel          cancel (queued → now; running → soon)
#   POST  /deployments/{id}/rollback        make an older release live again
#   GET   /projects/{project_id}/deployments?env=
#   GET   /projects/{project_id}/targets    what is live in each environment
#   GET   /capabilities                     what this server can deploy today
#   GET   /projects/{project_id}/domains    custom domains + the DNS records they need
#   POST  /projects/{project_id}/domains    connect a domain   {hostname, env}
#   POST  /domains/{id}/check               look the DNS records up now
#   DELETE /domains/{id}                    disconnect
#   GET   /domains/search?q=                availability + registrar comparison
#   GET   /domains/tls-ask?domain=          (no auth) for a front proxy's on-demand TLS
#   GET/PUT  /projects/{id}/settings        build settings (root, commands, output dir)
#   GET/PUT/DELETE /projects/{id}/env[/{var}]  environment variables & secrets
#   GET/POST/DELETE /providers[/{id}]       connected Cloudflare / GitHub accounts
#   POST  /domains/{id}/auto-dns            create the domain's records in Cloudflare
#   GET/PUT/DELETE /projects/{id}/git       repository link; POST …/git/deploy
#   GET   /git/branches?repo=               branches of a repository
#   POST  /hooks/github/{link_id}           (signature-verified) push → deploy
#   GET   /projects/{id}/health             uptime & response times; POST …/check
#   GET   /usage                            deployments, build minutes, storage, traffic
#   GET   /projects/{id}/activity           audit trail (deploys, rollbacks, alerts)
#
# Every route needs a signed-in user and only ever touches that user's own
# deployments; someone else's id answers 404, exactly like one that doesn't
# exist. Long work happens on the worker — requests return immediately.
#
# install(app) wires this router, the error handler, site hosting and the
# worker's start/stop into a FastAPI app. Call it AFTER the other middleware
# has been added: SitesMiddleware must be outermost so deployed-site traffic
# never passes through the API's session / CORS / rate-limit machinery.

from __future__ import annotations

from typing import Any, Literal, Optional, Union

from fastapi import FastAPI, Query, Request
from fastapi.responses import JSONResponse, PlainTextResponse
from pydantic import BaseModel, Field

from app.api import sitehostAPI
from app.core.config import limiter
from app.core.deps import CurrentUser
from app.sitehost import domains, engine, gitdeploy, monitor, projectcfg, providers
from app.sitehost.domains import DomainError
from app.sitehost.gitdeploy import GitError
from app.sitehost.projectcfg import ConfigError
from app.sitehost.providers import ProviderError
from app.sitehost.engine import DeployError
from app.sitehost.runtime import ctx
from app.sitehost.sites import SitesMiddleware

PROJECT_ID = r"^[A-Za-z0-9_.-]{1,64}$"


class DeployRequest(BaseModel):
    project_id: str = Field(pattern=PROJECT_ID)
    project_name: str = Field(default="site", max_length=80)
    env: Literal["preview", "staging", "production"]
    # {path: text} or {path: {"b64": "<base64>"}} for binary files
    files: dict[str, Union[str, dict[str, str]]]
    commit: Optional[str] = Field(default=None, max_length=64)
    idempotency_key: Optional[str] = Field(default=None, max_length=80, pattern=r"^[A-Za-z0-9_.:-]+$")


def _body_limit() -> int:
    # base64 + JSON escaping inflate the payload; allow headroom over the file limit
    return int(ctx.max_total_bytes * 1.6) + 1_000_000


class UploadLimit:
    """Pure ASGI middleware: refuse oversize deployment uploads BEFORE they're parsed.

    FastAPI reads and validates the whole body before a route handler runs, so
    a check inside the handler comes too late. This looks at the declared
    Content-Length and also counts the bytes of streamed bodies that declare
    none, so neither can make the server buffer an unbounded request.
    """

    PREFIXES = ("/api/v1/app/sitehost/deployments", "/api/v1/app/sitehost/analyze")

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] != "POST" or not scope["path"].startswith(self.PREFIXES):
            return await self.app(scope, receive, send)
        limit = _body_limit()
        too_large = JSONResponse({"error": {"code": "TOO_LARGE", "message": f"The upload is over the {ctx.max_total_bytes // 1024 // 1024} MB limit."}}, status_code=413)
        try:
            declared = int(next((v for k, v in scope["headers"] if k == b"content-length"), b"0"))
        except ValueError:
            declared = 0
        if declared > limit:
            return await too_large(scope, receive, send)

        seen = 0
        exceeded = False

        async def counting_receive():
            nonlocal seen, exceeded
            if exceeded:
                return {"type": "http.disconnect"}
            message = await receive()
            if message["type"] == "http.request":
                seen += len(message.get("body", b""))
                if seen > limit:
                    # Stop feeding the app: it sees the client "go away" and gives up
                    # reading. (An exception here would be turned into a generic 400.)
                    exceeded = True
                    return {"type": "http.disconnect"}
            return message

        async def guarded_send(message):
            if not exceeded:  # once over the limit, the app's own error response is replaced below
                await send(message)

        try:
            await self.app(scope, counting_receive, guarded_send)
        except Exception:
            if not exceeded:
                raise
        if exceeded:
            await too_large(scope, receive, send)


@sitehostAPI.post("/deployments", status_code=202)
@limiter.limit("20/minute")
def create(request: Request, body: DeployRequest, user: CurrentUser):
    dep, created = engine.create_deployment(
        str(user["uid"]), body.project_id, body.project_name, body.env, body.files, body.commit, body.idempotency_key,
    )
    payload = engine.public(dep)
    payload["created"] = created
    return JSONResponse(payload, status_code=202 if created else 200)


@sitehostAPI.get("/deployments/{deployment_id}")
def get_one(deployment_id: str, user: CurrentUser):
    return engine.get_deployment(str(user["uid"]), deployment_id)


@sitehostAPI.get("/deployments/{deployment_id}/logs")
def logs(deployment_id: str, user: CurrentUser, after: int = Query(0, ge=0), limit: int = Query(500, ge=1, le=2000)):
    return engine.read_logs(str(user["uid"]), deployment_id, after, limit)


@sitehostAPI.post("/deployments/{deployment_id}/cancel")
@limiter.limit("30/minute")
def cancel(request: Request, deployment_id: str, user: CurrentUser):
    return engine.cancel(str(user["uid"]), deployment_id)


@sitehostAPI.post("/deployments/{deployment_id}/rollback")
@limiter.limit("20/minute")
def rollback(request: Request, deployment_id: str, user: CurrentUser):
    return JSONResponse(engine.rollback(str(user["uid"]), deployment_id), status_code=202)


@sitehostAPI.get("/projects/{project_id}/deployments")
def project_deployments(project_id: str, user: CurrentUser, env: Optional[Literal["preview", "staging", "production"]] = None, limit: int = Query(50, ge=1, le=200)):
    return {"deployments": engine.list_deployments(str(user["uid"]), project_id, env, limit)}


@sitehostAPI.get("/projects/{project_id}/targets")
def project_targets(project_id: str, user: CurrentUser):
    return {"targets": engine.list_targets(str(user["uid"]), project_id)}


class AnalyzeRequest(BaseModel):
    files: dict[str, Union[str, dict[str, str]]]


@sitehostAPI.get("/projects")
def projects(user: CurrentUser, limit: int = Query(50, ge=1, le=200)):
    return {"projects": engine.list_projects(str(user["uid"]), limit)}


@sitehostAPI.post("/analyze")
@limiter.limit("30/minute")
def analyze(request: Request, body: AnalyzeRequest, user: CurrentUser):
    """Preview a deployment: framework, mode, secret findings, blockers. Stores and runs nothing."""
    return engine.analyze(body.files)


@sitehostAPI.get("/capabilities")
def capabilities(user: CurrentUser):
    return engine.capabilities()


class DomainRequest(BaseModel):
    hostname: str = Field(min_length=3, max_length=260)
    env: Literal["preview", "staging", "production"] = "production"


@sitehostAPI.get("/projects/{project_id}/domains")
def project_domains(project_id: str, user: CurrentUser):
    return {"domains": domains.list_domains(str(user["uid"]), project_id)}


@sitehostAPI.post("/projects/{project_id}/domains", status_code=201)
@limiter.limit("20/minute")
def add_domain(request: Request, project_id: str, body: DomainRequest, user: CurrentUser):
    dom, created = domains.add_domain(str(user["uid"]), project_id, body.hostname, body.env)
    return JSONResponse(dom, status_code=201 if created else 200)


@sitehostAPI.post("/domains/{domain_id}/check")
@limiter.limit("30/minute")
def check_domain(request: Request, domain_id: str, user: CurrentUser):
    return domains.check_domain(str(user["uid"]), domain_id)


@sitehostAPI.delete("/domains/{domain_id}", status_code=204)
def remove_domain(domain_id: str, user: CurrentUser):
    domains.remove_domain(str(user["uid"]), domain_id)


@sitehostAPI.get("/domains/search")
@limiter.limit("20/minute")
async def search_domains(request: Request, user: CurrentUser, q: str = Query(..., min_length=1, max_length=80)):
    return await domains.search(q)


@sitehostAPI.get("/domains/tls-ask")
def tls_ask(domain: str = Query("", max_length=260)):
    """Caddy `on_demand_tls { ask … }`: 200 only for connected, verified domains."""
    return PlainTextResponse("ok") if domains.tls_allowed(domain) else PlainTextResponse("unknown domain", status_code=404)


# ── project settings & environment variables ─────────────────────────────────
class SettingsRequest(BaseModel):
    root_dir: str = Field(default="", max_length=200)
    install_command: str = Field(default="", max_length=300)
    build_command: str = Field(default="", max_length=300)
    output_dir: str = Field(default="", max_length=200)


@sitehostAPI.get("/projects/{project_id}/settings")
def get_settings(project_id: str, user: CurrentUser):
    return projectcfg.get_settings(str(user["uid"]), project_id)


@sitehostAPI.put("/projects/{project_id}/settings")
@limiter.limit("30/minute")
def put_settings(request: Request, project_id: str, body: SettingsRequest, user: CurrentUser):
    return projectcfg.save_settings(str(user["uid"]), project_id, body.model_dump())


class EnvVarRequest(BaseModel):
    key: str = Field(min_length=1, max_length=64)
    value: str = Field(default="", max_length=projectcfg.MAX_VALUE)
    env: Literal["all", "preview", "staging", "production"] = "all"
    secret: Optional[bool] = None


@sitehostAPI.get("/projects/{project_id}/env")
def list_env(project_id: str, user: CurrentUser):
    return {"variables": projectcfg.list_vars(str(user["uid"]), project_id)}


@sitehostAPI.put("/projects/{project_id}/env")
@limiter.limit("60/minute")
def put_env(request: Request, project_id: str, body: EnvVarRequest, user: CurrentUser):
    return projectcfg.set_var(str(user["uid"]), project_id, body.key, body.value, body.env, body.secret)


@sitehostAPI.delete("/projects/{project_id}/env/{var_id}", status_code=204)
def delete_env(project_id: str, var_id: int, user: CurrentUser):
    projectcfg.delete_var(str(user["uid"]), project_id, var_id)


# ── provider accounts & DNS automation ──────────────────────────────────────
class ProviderRequest(BaseModel):
    provider: Literal["cloudflare", "github"]
    token: str = Field(min_length=10, max_length=400)
    label: str = Field(default="", max_length=80)


@sitehostAPI.get("/providers")
def list_providers(user: CurrentUser):
    return {"accounts": providers.list_accounts(str(user["uid"]))}


@sitehostAPI.post("/providers", status_code=201)
@limiter.limit("10/minute")
def add_provider(request: Request, body: ProviderRequest, user: CurrentUser):
    return providers.add_account(str(user["uid"]), body.provider, body.token, body.label)


@sitehostAPI.delete("/providers/{account_id}", status_code=204)
def remove_provider(account_id: str, user: CurrentUser):
    providers.remove_account(str(user["uid"]), account_id)


class AutoDnsRequest(BaseModel):
    account_id: str
    replace: bool = False


@sitehostAPI.post("/domains/{domain_id}/auto-dns")
@limiter.limit("10/minute")
def auto_dns(request: Request, domain_id: str, body: AutoDnsRequest, user: CurrentUser):
    return providers.auto_dns(str(user["uid"]), domain_id, body.account_id, body.replace)


# ── Git ──────────────────────────────────────────────────────────────────────
class GitLinkRequest(BaseModel):
    repo: str = Field(min_length=3, max_length=200)
    production_branch: str = Field(default="main", max_length=200)
    preview_branches: bool = True
    subdir: str = Field(default="", max_length=200)
    account_id: Optional[str] = None
    project_name: str = Field(default="", max_length=80)


class GitDeployRequest(BaseModel):
    ref: Optional[str] = Field(default=None, max_length=200)
    env: Optional[Literal["preview", "staging", "production"]] = None


@sitehostAPI.get("/projects/{project_id}/git")
def get_git(project_id: str, user: CurrentUser):
    return {"link": gitdeploy.get_link(str(user["uid"]), project_id)}


@sitehostAPI.put("/projects/{project_id}/git")
@limiter.limit("10/minute")
def put_git(request: Request, project_id: str, body: GitLinkRequest, user: CurrentUser):
    return gitdeploy.save_link(str(user["uid"]), project_id, body.model_dump())


@sitehostAPI.delete("/projects/{project_id}/git", status_code=204)
def delete_git(project_id: str, user: CurrentUser):
    gitdeploy.remove_link(str(user["uid"]), project_id)


@sitehostAPI.post("/projects/{project_id}/git/deploy", status_code=202)
@limiter.limit("20/minute")
def git_deploy(request: Request, project_id: str, body: GitDeployRequest, user: CurrentUser):
    dep, created, info = gitdeploy.deploy(str(user["uid"]), project_id, body.ref, body.env)
    payload = engine.public(dep)
    payload.update(created=created, git=info)
    return JSONResponse(payload, status_code=202 if created else 200)


@sitehostAPI.get("/git/branches")
@limiter.limit("30/minute")
def git_branches(request: Request, user: CurrentUser, repo: str = Query(..., max_length=200), account_id: Optional[str] = None):
    token = providers.token_for(str(user["uid"]), account_id, "github") if account_id else None
    return {"repo": gitdeploy.parse_repo(repo), "branches": gitdeploy.branches(repo, token)}


@sitehostAPI.post("/hooks/github/{link_id}")
@limiter.limit("60/minute")
async def github_hook(request: Request, link_id: str):
    """GitHub push webhook. Authenticated by the HMAC signature, not a user session."""
    body = await request.body()
    if len(body) > 5 * 1024 * 1024:
        return JSONResponse({"error": {"code": "TOO_LARGE", "message": "Webhook body too large."}}, status_code=413)
    from starlette.concurrency import run_in_threadpool

    result = await run_in_threadpool(
        gitdeploy.handle_webhook, link_id, body, request.headers.get("x-hub-signature-256", ""), request.headers.get("x-github-event", ""),
    )
    return JSONResponse(result, status_code=202 if result.get("deployment_id") else 200)


# ── operations ───────────────────────────────────────────────────────────────
@sitehostAPI.get("/projects/{project_id}/health")
def health(project_id: str, user: CurrentUser):
    return monitor.summary(str(user["uid"]), project_id)


@sitehostAPI.post("/projects/{project_id}/health/check")
@limiter.limit("12/minute")
def health_check_now(request: Request, project_id: str, user: CurrentUser):
    uid = str(user["uid"])
    for t in engine.list_target_ids(uid, project_id):
        monitor.check_target(t)
    return monitor.summary(uid, project_id)


@sitehostAPI.get("/usage")
def usage(user: CurrentUser):
    return monitor.usage(str(user["uid"]))


@sitehostAPI.get("/projects/{project_id}/activity")
def activity(project_id: str, user: CurrentUser, limit: int = Query(100, ge=1, le=300)):
    return {"events": engine.activity(str(user["uid"]), project_id, limit)}


def _domain_error(_: Request, exc: DomainError) -> JSONResponse:
    return JSONResponse({"error": {"code": exc.code, "message": exc.message, **getattr(exc, "extra", {})}}, status_code=exc.status)


def _deploy_error(_: Request, exc: DeployError) -> JSONResponse:
    return JSONResponse({"error": {"code": exc.code, "message": exc.message}}, status_code=exc.status)


def install(app: FastAPI, *, start_worker: bool = True) -> None:
    """Wire the engine into `app` (call after other middleware is added)."""
    app.include_router(sitehostAPI)
    app.add_exception_handler(DeployError, _deploy_error)  # type: ignore[arg-type]
    app.add_exception_handler(DomainError, _domain_error)  # type: ignore[arg-type]
    for exc_type in (ConfigError, ProviderError, GitError):
        app.add_exception_handler(exc_type, _domain_error)  # type: ignore[arg-type]  # same {error: {code, message}} shape
    ctx.asgi_app = app  # releases are verified through this app's real routing

    if start_worker:
        import logging
        import threading

        from app.sitehost import models as _models
        from app.sitehost import monitor as _mon
        from app.sitehost.worker import mode as _mode

        stop_monitor = threading.Event()

        def _start() -> None:
            lg = logging.getLogger("aakaario.sitehost")
            try:
                added = _models.migrate(ctx.engine)
                if added:
                    lg.info("database: added columns %s", ", ".join(added))
            except Exception:  # noqa: BLE001
                lg.exception("sitehost migration failed")
            if _mode() == "external":
                # builds, rollbacks and health checks run in `python -m app.sitehost.worker`
                lg.info("deployment worker: external (this API only queues jobs)")
                return
            threading.Thread(target=domains.warm_prices, name="sitehost-prices", daemon=True).start()
            counts = engine.recover()
            engine.worker.start()
            threading.Thread(target=_mon.loop, args=(stop_monitor,), name="sitehost-monitor", daemon=True).start()
            if any(counts.values()):
                lg.info("recovered deployments: %s", counts)

        def _stop() -> None:
            stop_monitor.set()
            engine.worker.stop()
            _mon.flush()

        # Starlette 1.x dropped add_event_handler; FastAPI keeps on_event.
        app.on_event("startup")(_start)
        app.on_event("shutdown")(_stop)

    app.add_middleware(UploadLimit)
    # Outermost, so it must be added last.
    app.add_middleware(SitesMiddleware, ctx=ctx, resolver=engine.resolver)
