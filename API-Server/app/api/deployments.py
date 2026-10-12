"""Every person/agent uses these same authenticated, tenant-scoped contracts."""

import re
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Header, HTTPException, Request, Query
from fastapi.routing import APIRoute
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlmodel import select, func

from app.core.config import limiter
from app.core.deps import CurrentUser
from app.models import SessionDep
from app.deployer.contracts import (
    ApplicationCreate,
    BuildConfig,
    DNSConnect,
    DNSPlanCreate,
    DeploymentCreate,
    SecretPut,
    DomainCreate,
    EnvironmentName,
    Promotion,
)
from app.deployer.models import (
    Application,
    BuildProfile,
    DNSConnection,
    DNSChange,
    identifier,
    Deployment,
    DeploymentLog,
    DeploymentAudit,
    Domain,
    Environment,
    SecretReference,
    WorkerHeartbeat,
    RuntimeSample,
    now,
)
from app.deployer.dns_provider import (
    adapter,
    CloudflareDNS,
    DNSProviderError,
    check_record,
)
from app.deployer.security import encrypt
from app.deployer.service import (
    owned,
    release,
    public,
    enqueue,
    retry_body,
    audit,
    TERMINAL,
)
from app.deployer.settings import Settings


class DeploymentRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def bounded(request):
            data = bytearray()
            async for chunk in request.stream():
                if len(data) + len(chunk) > 2_200_000:
                    return JSONResponse(
                        status_code=413,
                        content={"detail": "Request exceeds deployment source limit"},
                    )
                data.extend(chunk)
            request._body = bytes(data)
            try:
                return await handler(request)
            except RequestValidationError as exc:
                # FastAPI normally echoes rejected input, including submitted secret values.
                return JSONResponse(
                    status_code=422,
                    content={
                        "detail": [
                            {
                                "loc": error["loc"],
                                "msg": error["msg"],
                                "type": error["type"],
                            }
                            for error in exc.errors()
                        ]
                    },
                )

        return bounded


deploymentAPI = APIRouter(
    prefix="/api/v1/app/deployer", tags=["Deployer v1"], route_class=DeploymentRoute
)
RequestKey = Annotated[str, Header(alias="Idempotency-Key")]


@deploymentAPI.get("/capabilities")
def capabilities(user: CurrentUser, session: SessionDep):
    result = Settings.load().public()
    worker = session.get(WorkerHeartbeat, "docker")
    result["worker_online"] = bool(
        worker and worker.checked_at > now() - timedelta(seconds=90)
    )
    result["worker_status"] = worker.status if result["worker_online"] else "offline"
    return result


@deploymentAPI.get("/applications")
def applications(user: CurrentUser, session: SessionDep):
    rows = session.exec(
        select(Application)
        .where(Application.owner_id == str(user["uid"]))
        .order_by(Application.created_at.desc())
        .limit(100)
    ).all()
    return rows


@deploymentAPI.post("/applications", status_code=201)
@limiter.limit("10/minute")
def create_application(
    request: Request, body: ApplicationCreate, user: CurrentUser, session: SessionDep
):
    # Per-user registration quota; callers cannot choose or claim another application's ID.
    count = session.exec(
        select(func.count())
        .select_from(Application)
        .where(Application.owner_id == str(user["uid"]))
    ).one()
    if count >= 20:
        raise HTTPException(429, "Application quota reached")
    row = Application(owner_id=str(user["uid"]), name=body.name)
    session.add(row)
    session.flush()
    for environment in ("preview", "staging", "production"):
        session.add(Environment(application_id=row.id, name=environment))
    audit(session, row.id, user["uid"], "application_created", row.id)
    session.commit()
    session.refresh(row)
    return row


@deploymentAPI.get("/applications/{app_id}")
def application(app_id: str, user: CurrentUser, session: SessionDep):
    row = owned(session, app_id, user["uid"])
    environments = session.exec(
        select(Environment).where(Environment.application_id == app_id)
    ).all()
    settings = Settings.load()
    return {
        **row.model_dump(),
        "environments": [
            {
                **env.model_dump(),
                "url": f"https://{app_id}-{env.name}.{settings.domain}"
                if settings.domain and env.name != "preview"
                else None,
            }
            for env in environments
        ],
    }


@deploymentAPI.get("/applications/{app_id}/deployments")
def history(
    app_id: str,
    user: CurrentUser,
    session: SessionDep,
    limit: int = Query(30, ge=1, le=100),
):
    owned(session, app_id, user["uid"])
    return [
        public(row)
        for row in session.exec(
            select(Deployment)
            .where(Deployment.application_id == app_id)
            .order_by(Deployment.created_at.desc(), Deployment.id)
            .limit(limit)
        )
    ]


@deploymentAPI.post("/applications/{app_id}/deployments", status_code=202)
@limiter.limit("10/minute")
def create_deployment(
    request: Request,
    app_id: str,
    body: DeploymentCreate,
    key: RequestKey,
    user: CurrentUser,
    session: SessionDep,
):
    return public(enqueue(session, Settings.load(), app_id, user["uid"], body, key))


@deploymentAPI.get("/applications/{app_id}/deployments/{deployment_id}")
def detail(app_id: str, deployment_id: str, user: CurrentUser, session: SessionDep):
    owned(session, app_id, user["uid"])
    return public(release(session, app_id, deployment_id))


@deploymentAPI.get("/applications/{app_id}/deployments/{deployment_id}/logs")
def logs(
    app_id: str,
    deployment_id: str,
    user: CurrentUser,
    session: SessionDep,
    after: int = Query(0, ge=0),
):
    owned(session, app_id, user["uid"])
    release(session, app_id, deployment_id)
    return session.exec(
        select(DeploymentLog)
        .where(DeploymentLog.deployment_id == deployment_id, DeploymentLog.id > after)
        .order_by(DeploymentLog.id)
        .limit(200)
    ).all()


@deploymentAPI.get("/applications/{app_id}/deployments/{deployment_id}/runtime")
def runtime(app_id: str, deployment_id: str, user: CurrentUser, session: SessionDep):
    owned(session, app_id, user["uid"])
    row = release(session, app_id, deployment_id)
    sample = session.get(RuntimeSample, deployment_id)
    return {"health": row.health, "checked_at": row.checked_at, "sample": sample}


@deploymentAPI.post(
    "/applications/{app_id}/deployments/{deployment_id}/cancel", status_code=202
)
@limiter.limit("30/minute")
def cancel(
    request: Request,
    app_id: str,
    deployment_id: str,
    user: CurrentUser,
    session: SessionDep,
):
    owned(session, app_id, user["uid"])
    release(session, app_id, deployment_id)
    result = session.execute(
        update(Deployment)
        .where(
            Deployment.id == deployment_id,
            Deployment.status.notin_(TERMINAL | {"activating"}),
        )
        .values(cancel_requested=True)
    )
    if result.rowcount != 1:
        raise HTTPException(
            409, "Release is terminal or activation has begun; use rollback"
        )
    audit(session, app_id, user["uid"], "cancel_requested", deployment_id)
    session.commit()
    return {"cancel_requested": True}


@deploymentAPI.post(
    "/applications/{app_id}/deployments/{deployment_id}/retry", status_code=202
)
@limiter.limit("10/minute")
def retry(
    request: Request,
    app_id: str,
    deployment_id: str,
    key: RequestKey,
    user: CurrentUser,
    session: SessionDep,
):
    owned(session, app_id, user["uid"])
    row = release(session, app_id, deployment_id)
    if row.status not in TERMINAL:
        raise HTTPException(409, "Wait for the current deployment to finish")
    return public(
        enqueue(session, Settings.load(), app_id, user["uid"], retry_body(row), key)
    )


@deploymentAPI.post(
    "/applications/{app_id}/deployments/{deployment_id}/rollback", status_code=202
)
@limiter.limit("5/minute")
def rollback(
    request: Request,
    app_id: str,
    deployment_id: str,
    key: RequestKey,
    user: CurrentUser,
    session: SessionDep,
):
    owned(session, app_id, user["uid"])
    row = release(session, app_id, deployment_id)
    return public(
        enqueue(
            session,
            Settings.load(),
            app_id,
            user["uid"],
            retry_body(row),
            key,
            rollback=row.id,
        )
    )


@deploymentAPI.get("/applications/{app_id}/secrets/{environment}")
def secrets(
    app_id: str, environment: EnvironmentName, user: CurrentUser, session: SessionDep
):
    owned(session, app_id, user["uid"])
    return [
        {
            "name": row.name,
            "updated_at": row.updated_at,
            "value": "••••••••",
            "scope": "runtime",
        }
        for row in session.exec(
            select(SecretReference).where(
                SecretReference.application_id == app_id,
                SecretReference.environment == environment,
            )
        )
    ]


@deploymentAPI.post(
    "/applications/{app_id}/deployments/{deployment_id}/promote", status_code=202
)
@limiter.limit("5/minute")
def promote(
    request: Request,
    app_id: str,
    deployment_id: str,
    body: Promotion,
    key: RequestKey,
    user: CurrentUser,
    session: SessionDep,
):
    owned(session, app_id, user["uid"])
    row = release(session, app_id, deployment_id)
    if row.environment == body.environment:
        raise HTTPException(409, "Select a different target environment")
    target = retry_body(row).model_copy(update={"environment": body.environment})
    return public(
        enqueue(
            session,
            Settings.load(),
            app_id,
            user["uid"],
            target,
            key,
            rollback=row.id,
            promotion=True,
        )
    )


@deploymentAPI.put("/applications/{app_id}/secrets/{environment}/{name}")
@limiter.limit("30/minute")
def put_secret(
    request: Request,
    app_id: str,
    environment: EnvironmentName,
    name: str,
    body: SecretPut,
    user: CurrentUser,
    session: SessionDep,
):
    owned(session, app_id, user["uid"])
    if not re.fullmatch(r"[A-Z_][A-Z0-9_]{0,99}", name) or name in {
        "PORT",
        "HOSTNAME",
        "NODE_ENV",
        "HOME",
    }:
        raise HTTPException(422, "Invalid or reserved variable name")
    if "\n" in body.value or "\r" in body.value:
        raise HTTPException(
            422, "Use single-line values; encode multiline keys before storing"
        )
    if not Settings.load().key:
        raise HTTPException(503, "Runtime secret encryption is not configured")
    row = session.exec(
        select(SecretReference).where(
            SecretReference.application_id == app_id,
            SecretReference.environment == environment,
            SecretReference.name == name,
        )
    ).first()
    if not row:
        row = SecretReference(
            application_id=app_id, environment=environment, name=name, ciphertext=""
        )
    row.ciphertext = encrypt({"value": body.value}, Settings.load().key)
    row.updated_at = now()
    session.add(row)
    audit(session, app_id, user["uid"], "secret_rotated", environment + "/" + name)
    session.commit()
    return {"name": name, "value": "••••••••", "scope": "runtime"}


@deploymentAPI.delete(
    "/applications/{app_id}/secrets/{environment}/{name}", status_code=204
)
@limiter.limit("30/minute")
def delete_secret(
    request: Request,
    app_id: str,
    environment: EnvironmentName,
    name: str,
    user: CurrentUser,
    session: SessionDep,
):
    owned(session, app_id, user["uid"])
    row = session.exec(
        select(SecretReference).where(
            SecretReference.application_id == app_id,
            SecretReference.environment == environment,
            SecretReference.name == name,
        )
    ).first()
    if row:
        session.delete(row)
        audit(session, app_id, user["uid"], "secret_deleted", environment + "/" + name)
        session.commit()


def domain_public(row, settings):
    return {
        **row.model_dump(),
        "records": [
            {
                "type": "TXT",
                "name": "_aakaar." + row.hostname,
                "value": "aakaar-verification=" + row.token,
            },
            {
                "type": "CNAME",
                "name": row.hostname,
                "value": f"{row.application_id}-production.{settings.domain}",
            },
        ],
    }


@deploymentAPI.get("/applications/{app_id}/domains")
def domains(app_id: str, user: CurrentUser, session: SessionDep):
    owned(session, app_id, user["uid"])
    return [
        domain_public(row, Settings.load())
        for row in session.exec(select(Domain).where(Domain.application_id == app_id))
    ]


@deploymentAPI.post("/applications/{app_id}/domains", status_code=201)
@limiter.limit("10/minute")
def create_domain(
    request: Request,
    app_id: str,
    body: DomainCreate,
    user: CurrentUser,
    session: SessionDep,
):
    owned(session, app_id, user["uid"])
    settings = Settings.load()
    if not settings.domain:
        raise HTTPException(503, "Deployment domain is not configured")
    if body.hostname == settings.domain or body.hostname.endswith(
        "." + settings.domain
    ):
        raise HTTPException(422, "Provider subdomains are reserved")
    count = session.exec(
        select(func.count()).select_from(Domain).where(Domain.application_id == app_id)
    ).one()
    if count >= 10:
        raise HTTPException(429, "Domain quota reached")
    row = Domain(application_id=app_id, hostname=body.hostname)
    session.add(row)
    audit(session, app_id, user["uid"], "domain_requested", row.hostname)
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        raise HTTPException(409, "Domain is already registered")
    session.refresh(row)
    return domain_public(row, settings)


@deploymentAPI.post(
    "/applications/{app_id}/domains/{domain_id}/verify", status_code=202
)
@limiter.limit("10/minute")
def verify_domain(
    request: Request,
    app_id: str,
    domain_id: str,
    user: CurrentUser,
    session: SessionDep,
):
    owned(session, app_id, user["uid"])
    row = session.get(Domain, domain_id)
    if not row or row.application_id != app_id:
        raise HTTPException(404, "Domain not found")
    if row.status == "removing":
        raise HTTPException(409, "Domain removal is pending")
    if row.status != "active":
        row.status = "checking"
    row.checked_at = None
    session.add(row)
    audit(session, app_id, user["uid"], "domain_verification_requested", row.hostname)
    session.commit()
    return {"status": "checking"}


@deploymentAPI.get("/applications/{app_id}/audit")
def audit_history(
    app_id: str, user: CurrentUser, session: SessionDep, after: int = Query(0, ge=0)
):
    owned(session, app_id, user["uid"])
    return session.exec(
        select(DeploymentAudit)
        .where(DeploymentAudit.application_id == app_id, DeploymentAudit.id > after)
        .order_by(DeploymentAudit.id)
        .limit(200)
    ).all()


@deploymentAPI.get("/applications/{app_id}/build-settings")
def build_settings(app_id: str, user: CurrentUser, session: SessionDep):
    owned(session, app_id, user["uid"])
    row = session.get(BuildProfile, app_id)
    return BuildConfig(**(row.config if row else {})).model_dump()


@deploymentAPI.put("/applications/{app_id}/build-settings")
@limiter.limit("30/minute")
def save_build_settings(
    request: Request,
    app_id: str,
    body: BuildConfig,
    user: CurrentUser,
    session: SessionDep,
):
    owned(session, app_id, user["uid"])
    row = session.get(BuildProfile, app_id) or BuildProfile(application_id=app_id)
    row.config, row.updated_at = body.model_dump(), now()
    session.add(row)
    audit(session, app_id, user["uid"], "build_settings_updated", app_id)
    session.commit()
    return row.config


@deploymentAPI.delete("/applications/{app_id}/domains/{domain_id}", status_code=202)
@limiter.limit("10/minute")
def remove_domain(
    request: Request,
    app_id: str,
    domain_id: str,
    user: CurrentUser,
    session: SessionDep,
):
    owned(session, app_id, user["uid"])
    dns_guard(session, app_id)
    row = session.get(Domain, domain_id)
    if not row or row.application_id != app_id:
        raise HTTPException(404, "Domain not found")
    row.status, row.checked_at = "removing", None
    row.diagnostic = "Waiting for the worker to remove the HTTPS route"
    session.add(row)
    audit(session, app_id, user["uid"], "domain_removal_requested", row.hostname)
    session.commit()
    return {"status": "removing"}


def dns_guard(session, app_id):
    # Serialize connection changes and approvals against pending work.
    session.exec(
        update(Application)
        .where(Application.id == app_id)
        .values(name=Application.name)
    )
    pending = session.exec(
        select(DNSChange).where(
            DNSChange.application_id == app_id,
            DNSChange.status.in_(["queued", "applying"]),
        )
    ).first()
    if pending:
        raise HTTPException(409, "A DNS change is pending; wait for its result")


@deploymentAPI.get("/applications/{app_id}/dns")
def dns_status(app_id: str, user: CurrentUser, session: SessionDep):
    owned(session, app_id, user["uid"])
    connection = session.get(DNSConnection, app_id)
    return {
        "connected": bool(connection),
        "provider": connection.provider if connection else None,
        "changes": session.exec(
            select(DNSChange)
            .where(DNSChange.application_id == app_id)
            .order_by(DNSChange.created_at.desc())
            .limit(25)
        ).all(),
        "supported": ["cloudflare"],
        "manual_providers": [
            "Route 53",
            "Google Cloud DNS",
            "Azure DNS",
            "DigitalOcean",
            "Namecheap",
            "GoDaddy",
        ],
    }


@deploymentAPI.put("/applications/{app_id}/dns/connection")
@limiter.limit("5/minute")
def dns_connect(
    request: Request,
    app_id: str,
    body: DNSConnect,
    user: CurrentUser,
    session: SessionDep,
):
    owned(session, app_id, user["uid"])
    settings = Settings.load()
    if not settings.key:
        raise HTTPException(503, "Credential encryption is not configured")
    dns_guard(session, app_id)
    try:
        zones = CloudflareDNS(body.token).zones()
    except DNSProviderError as exc:
        raise HTTPException(422, str(exc))
    connection = session.get(DNSConnection, app_id) or DNSConnection(
        application_id=app_id, ciphertext=""
    )
    connection.ciphertext = encrypt({"token": body.token}, settings.key)
    connection.version, connection.updated_at = identifier(), now()
    session.add(connection)
    audit(session, app_id, user["uid"], "dns_provider_connected", "cloudflare")
    session.commit()
    return {"connected": True, "provider": "cloudflare", "zones": zones}


@deploymentAPI.delete("/applications/{app_id}/dns/connection", status_code=204)
@limiter.limit("5/minute")
def dns_disconnect(
    request: Request, app_id: str, user: CurrentUser, session: SessionDep
):
    owned(session, app_id, user["uid"])
    dns_guard(session, app_id)
    connection = session.get(DNSConnection, app_id)
    if connection:
        session.delete(connection)
        audit(
            session,
            app_id,
            user["uid"],
            "dns_provider_disconnected",
            connection.provider,
        )
    session.commit()


@deploymentAPI.get("/applications/{app_id}/dns/zones")
@limiter.limit("10/minute")
def dns_zones(request: Request, app_id: str, user: CurrentUser, session: SessionDep):
    owned(session, app_id, user["uid"])
    connection = session.get(DNSConnection, app_id)
    if not connection:
        raise HTTPException(409, "Connect a DNS provider first")
    try:
        return adapter(connection, Settings.load()).zones()
    except DNSProviderError as exc:
        raise HTTPException(422, str(exc))


@deploymentAPI.post("/applications/{app_id}/dns/plans", status_code=201)
@limiter.limit("10/minute")
def dns_plan(
    request: Request,
    app_id: str,
    body: DNSPlanCreate,
    user: CurrentUser,
    session: SessionDep,
):
    owned(session, app_id, user["uid"])
    dns_guard(session, app_id)
    connection = session.get(DNSConnection, app_id)
    domain = session.get(Domain, body.domain_id)
    if (
        not connection
        or not domain
        or domain.application_id != app_id
        or domain.status == "removing"
    ):
        raise HTTPException(
            404, "Connected provider and available application domain required"
        )
    count = session.exec(
        select(func.count())
        .select_from(DNSChange)
        .where(DNSChange.application_id == app_id)
    ).one()
    if count >= 200:
        raise HTTPException(429, "DNS change history quota reached")
    try:
        provider = adapter(connection, Settings.load())
        zone = next((z for z in provider.zones() if z["id"] == body.zone_id), None)
        if not zone or not domain.hostname.endswith("." + zone["name"]):
            raise HTTPException(
                422,
                "Select the authoritative zone containing this subdomain; apex mapping is not supported",
            )
        records = domain_public(domain, Settings.load())["records"]
        for record in records:
            record["action"] = check_record(
                provider.records(zone["id"], record["name"]), record
            )
    except DNSProviderError as exc:
        raise HTTPException(409, str(exc))
    job = DNSChange(
        application_id=app_id,
        domain_id=domain.id,
        connection_version=connection.version,
        zone_id=zone["id"],
        zone_name=zone["name"],
        records=records,
    )
    session.add(job)
    audit(session, app_id, user["uid"], "dns_plan_created", job.id)
    session.commit()
    session.refresh(job)
    return job


@deploymentAPI.post(
    "/applications/{app_id}/dns/plans/{plan_id}/approve", status_code=202
)
@limiter.limit("10/minute")
def dns_approve(
    request: Request, app_id: str, plan_id: str, user: CurrentUser, session: SessionDep
):
    owned(session, app_id, user["uid"])
    job = session.get(DNSChange, plan_id)
    if not job or job.application_id != app_id:
        raise HTTPException(404, "DNS plan not found")
    if job.status in {"queued", "applying", "applied"}:
        return {"status": job.status}
    dns_guard(session, app_id)
    connection = session.get(DNSConnection, app_id)
    if (
        job.status != "review"
        or not connection
        or connection.version != job.connection_version
        or job.created_at < now() - timedelta(minutes=10)
    ):
        raise HTTPException(
            409, "DNS plan expired or changed; generate and review a new plan"
        )
    job.status, job.approved_at = "queued", now()
    job.diagnostic = "Authorized; waiting for DNS worker"
    session.add(job)
    audit(session, app_id, user["uid"], "dns_plan_authorized", job.id)
    session.commit()
    return {"status": "queued"}


@deploymentAPI.post("/applications/{app_id}/analyze")
@limiter.limit("20/minute")
def analyze_source(request: Request, app_id: str, body: DeploymentCreate,
                   user: CurrentUser, session: SessionDep):
    """Deterministic preflight. No source execution or infrastructure mutation."""
    from app.deployer.frameworks import plan
    owned(session, app_id, user["uid"])
    try:
        recipe = plan(body.files, body.config, Settings.load())
    except (ValueError, TypeError) as exc:
        raise HTTPException(422, str(exc))
    return {"framework": recipe.framework, "root_directory": body.config.root_directory,
            "build_command": recipe.build, "start_command": recipe.start,
            "port": recipe.port, "message": "Source plan validated. Build, security scan and health checks still run on the worker."}
