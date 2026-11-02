from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware

from slowapi.errors import RateLimitExceeded

from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.middleware.sessions import SessionMiddleware

from app.models import engine
import app.models.pipeline  # noqa: F401 - registers pipeline tables
import app.models.canvas_room  # noqa: F401 - registers the CanvasRoom table
import app.models.integration  # noqa: F401 - registers the integration outbox
import app.sitehost.models  # noqa: F401 - registers the Site Host engine tables
import app.maintenance.models  # noqa: F401 - registers the Maintenance IO tables
import app.deployer.models  # noqa: F401 - additive deployment tables
from app.core.config import (
    SECRET_KEY, IS_DEPLOYED, limiter, CORS_ORIGINS, TRUSTED_HOSTS,
    rate_limit_handler,
    database_file_path,
)
from app.api.user import userAPI
from app.api.design import designAPI
from app.api.backend import backendAPI
from app.api.generate_full import generateFullAPI
from app.api.agents import agentsAPI
import app.api.canvas_sync  # noqa: F401 - attaches routes to canvasAPI
from app.api import canvasAPI
from app.api.deployments import deploymentAPI

from os import makedirs
from os.path import dirname
from app.api.blueprint import blueprintAPI




# Interactive docs and the schema map every route: development only.
app: FastAPI = FastAPI(title="AI-Canvas",
                       docs_url=None if IS_DEPLOYED else "/docs",
                       redoc_url=None if IS_DEPLOYED else "/redoc",
                       openapi_url=None if IS_DEPLOYED else "/openapi.json")

# Database schema: Alembic migrations (app/core/migrate.py). Outside production
# start-up upgrades the database itself; production runs
# `python -m app.core.migrate` once before the replicas start (DB_AUTO_MIGRATE=0).
_db_path = database_file_path()
if _db_path:
    makedirs(dirname(_db_path) or '.', exist_ok=True)
from app.core.migrate import auto_migrate_enabled, migrate as migrate_schema
if auto_migrate_enabled():
    migrate_schema(engine)
# Ship outbox events to ORION from this process unless relays run on their own
# (OUTBOX_RELAY=external: python -m app.workers.outbox_relay).
from app.workers.outbox_relay import start_inline as start_outbox_relay
start_outbox_relay()
# Append-only triggers on the deployment audit table (idempotent).
from app.deployer.migrate import migrate as migrate_deployer
migrate_deployer(engine)
# ACE (credit engine): its tables, the ledger's new columns, the append-only
# guard on the ledger and the initial price book (app/ace/migrate.py).
from app.ace.db import ensure_ready as ace_ready
ace_ready(engine)

# Audit log must be append-only — enforced by a DB trigger, not app code.
from app.services.audit_service import install_immutability_trigger
install_immutability_trigger()

#Security-Middleware Setup
# The session cookie only carries the Google OAuth state: short-lived, and
# HTTPS-only once deployed. SameSite=lax still allows the OAuth redirect back.
app.add_middleware(SessionMiddleware, secret_key=SECRET_KEY, max_age=15 * 60,
                   same_site="lax", https_only=IS_DEPLOYED)
app.add_middleware(CORSMiddleware, allow_origins=CORS_ORIGINS,
    allow_credentials=True, allow_methods=["*"], allow_headers=["*"],
    expose_headers=["X-ACE-Task-Id", "X-Credits-Charged", "X-Credits-Reserved"])
# Host headers come from TRUSTED_HOSTS (security review F7). The Site Host
# engine adds its own sites' host names outside this list (app/sitehost/api.py).
app.add_middleware(TrustedHostMiddleware, allowed_hosts=TRUSTED_HOSTS)

#Http-Middleware Setup
@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-XSS-Protection"] = "1; mode=block"
    response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    return response

# Initialize rate limiting
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, rate_limit_handler)  # type: ignore


@app.get('/api/status')
def server_status():
    return JSONResponse({"status": "ok"})


# Initialize routers
app.include_router(userAPI)
app.include_router(designAPI)
app.include_router(backendAPI)
app.include_router(generateFullAPI)
app.include_router(agentsAPI)
app.include_router(blueprintAPI)
app.include_router(canvasAPI)
app.include_router(deploymentAPI)

# Templates & Gallery catalog: templates, gallery assets, favorites, usage (app/catalog).
from app.catalog.api import install as install_catalog
install_catalog(app)

# Pricing & billing: price book, entitlements, credit ledger, plan requests (app/billing).
from app.billing.api import install as install_billing
install_billing(app)

# Credits (ACE): wallet, usage, estimates, receipts, and operator controls (app/ace).
from app.ace.api import install as install_ace
install_ace(app)

# Boss Agent workflow: plan → specialists → quality gate → release → monitor (app/agents/boss/workflow.py).
from app.agents.boss.api import install as install_boss
install_boss(app)

# Maintenance IO: monitoring, incidents, diagnosis, Fix Center (app/maintenance).
from app.maintenance.api import install as install_maintenance
install_maintenance(app)

# ORION (the CRM) bridge: plan check and the single sign-on hand-off (app/api/orion.py).
from app.api.orion import install as install_orion
install_orion(app)

# Site Host engine: hosted sites, deployment API and worker. Must come last —
# it adds the outermost middleware (see app/sitehost/api.py).
from app.sitehost.api import install as install_sitehost
install_sitehost(app)
