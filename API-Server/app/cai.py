import logging
import time
from os import getenv

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from slowapi.errors import RateLimitExceeded
from sqlalchemy import text
from starlette.middleware.sessions import SessionMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

import app.models.canvas_room  # noqa: F401 - registers the CanvasRoom table
import app.deployer.models  # noqa: F401 - single-host deployer tables (deploy_*)
import app.models.integration  # noqa: F401 - registers the outbox table
import app.models.pipeline  # noqa: F401 - registers pipeline tables
import app.sitehost.models  # noqa: F401 - registers the Site Host engine tables
from app.core.config import (
    CORS_ORIGINS, IS_PRODUCTION, SECRET_KEY, TRUSTED_HOSTS, limiter, rate_limit_handler,
)
from app.models import engine

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("aakaario")

# Schema: Alembic, not create_all (P2). Locally the app migrates itself on
# boot; in staging/production the deploy's pre-start job runs
# `python -m app.core.migrate` once, so N replicas never race on DDL.
if not IS_PRODUCTION or getenv("AUTO_MIGRATE", "").lower() == "true":
    from app.core.migrate import migrate

    migrate()

# Audit log must be append-only — enforced by a DB trigger, not app code.
from app.services.audit_service import install_immutability_trigger  # noqa: E402

install_immutability_trigger()

from app.api import canvasAPI  # noqa: E402
import app.api.canvas_sync  # noqa: E402,F401 - attaches routes to canvasAPI
from app.api.agents import agentsAPI  # noqa: E402
from app.api.backend import backendAPI  # noqa: E402
from app.api.billing import billingAPI  # noqa: E402
from app.api.blueprint import blueprintAPI  # noqa: E402
from app.api.deploy import deployAPI  # noqa: E402
from app.api.deployments import deploymentAPI  # noqa: E402
from app.api.design import designAPI  # noqa: E402
from app.api.generate_full import generateFullAPI  # noqa: E402
from app.api.orion import orionAPI  # noqa: E402
from app.api.user import userAPI  # noqa: E402

app: FastAPI = FastAPI(
    title="AakaarIO API",
    # Interactive docs are a discovery surface; keep them out of production.
    docs_url=None if IS_PRODUCTION else "/docs",
    redoc_url=None if IS_PRODUCTION else "/redoc",
    openapi_url=None if IS_PRODUCTION else "/openapi.json",
)

# Security middleware. The signed session cookie carries only the OAuth
# `state` between /auth/google and its callback (CSRF protection for Google
# sign-in); sessions themselves are bearer tokens.
app.add_middleware(
    SessionMiddleware,
    secret_key=SECRET_KEY,
    session_cookie="aakaario_oauth",
    max_age=600,
    same_site="lax",
    https_only=IS_PRODUCTION,
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,          # explicit list from env, never "*"
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "Idempotency-Key"],
    max_age=600,
)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=TRUSTED_HOSTS)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    started = time.monotonic()
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    # The API only serves JSON/SSE: nothing it returns should ever execute.
    response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
    if IS_PRODUCTION:
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    response.headers["Server-Timing"] = f"app;dur={(time.monotonic() - started) * 1000:.1f}"
    return response


app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, rate_limit_handler)  # type: ignore[arg-type]


@app.exception_handler(Exception)
async def unhandled_error(request: Request, exc: Exception):
    # Never leak stack traces or driver messages to clients.
    log.exception("unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"message": "Internal server error"})


@app.get('/api/status')
def server_status():
    """Liveness: the process is up. Deliberately touches nothing else."""
    return JSONResponse({"status": "ok"})


@app.get('/api/ready')
def server_ready():
    """Readiness: the database answers. Load balancers gate traffic on this."""
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception as e:  # noqa: BLE001
        log.warning("readiness check failed: %s", e)
        return JSONResponse(status_code=503, content={"status": "unavailable"})
    return JSONResponse({"status": "ready"})


app.include_router(userAPI)
app.include_router(designAPI)
app.include_router(backendAPI)
app.include_router(generateFullAPI)
app.include_router(agentsAPI)
app.include_router(blueprintAPI)
app.include_router(canvasAPI)
app.include_router(deployAPI)
app.include_router(deploymentAPI)
app.include_router(orionAPI)
app.include_router(billingAPI)

# Site Host engine: hosted sites, deployment API and worker. Must come last —
# it adds the outermost middleware (see app/sitehost/api.py).
from app.sitehost.api import install as install_sitehost
install_sitehost(app)
