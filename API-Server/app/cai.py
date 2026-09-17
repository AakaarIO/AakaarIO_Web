from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware

from slowapi.errors import RateLimitExceeded
from sqlmodel import SQLModel

from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.middleware.sessions import SessionMiddleware

from app.models import engine
from app.core.config import (
    SECRET_KEY, limiter,
    rate_limit_handler
)
from app.api.user import userAPI
from app.api.design import designAPI
from app.api.backend import backendAPI
from app.api.generate_full import generateFullAPI
from app.api.blueprint import blueprintAPI
from os import mkdir



app: FastAPI = FastAPI(title="AI-Canvas")

# Initialize database
try:
    mkdir('./Database')
except FileExistsError:
    pass
SQLModel.metadata.create_all(engine)

#Security-Middleware Setup
app.add_middleware(SessionMiddleware, secret_key=SECRET_KEY)
app.add_middleware(CORSMiddleware, allow_origins=[
    "http://127.0.0.1:5173",
    "http://localhost:8080",
    "http://localhost:3000",        # ← ADD: Next.js dev server
    "http://127.0.0.1:3000",        # ← ADD: same, alternate format
    "https://*.ngrok-free.app",
    "https://quiet-pup-summary.ngrok-free.app"
],allow_credentials=True, allow_methods=["*"], allow_headers=["*"]
)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=[
    "127.0.0.1", "0.0.0.0",
    "localhost", "intelaicanvas.xyz",
    "quiet-pup-summary.ngrok-free.app"
])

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
app.include_router(blueprintAPI)