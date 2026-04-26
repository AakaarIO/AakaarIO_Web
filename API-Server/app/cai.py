import os
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.middleware.sessions import SessionMiddleware

from slowapi.errors import RateLimitExceeded
from sqlmodel import SQLModel

# Internal Imports
from app.models import engine
from app.core.config import (
    SECRET_KEY, limiter,
    rate_limit_handler
)
from app.api.user import userAPI
from app.api.design import designAPI

# --- LIFESPAN EVENT (Startup/Shutdown) ---
@asynccontextmanager
async def lifespan(app: FastAPI):
    print("🚀 Connecting to MySQL Database...")
    try:
        # Tables create karega (agar pehle se nahi hain)
        SQLModel.metadata.create_all(engine)
        print("✅ MySQL Connection Established & Tables Ready.")
    except Exception as e:
        print(f"❌ MySQL Connection Failed: {e}")
    yield

# --- APP INITIALIZATION ---
app: FastAPI = FastAPI(
    title="AI-Canvas",
    description="AakaarIO Multi-Agent Platform",
    lifespan=lifespan
)

# --- MIDDLEWARE SETUP ---
app.add_middleware(SessionMiddleware, secret_key=SECRET_KEY)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:8080",
    "http://127.0.0.1:8080",
    "https://*.ngrok-free.app",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.add_middleware(
    TrustedHostMiddleware, 
    allowed_hosts=["127.0.0.1", "localhost", "0.0.0.0", "*.ngrok-free.app"]
)

# --- SECURITY HEADERS ---
@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["X-XSS-Protection"] = "1; mode=block"
    return response

# --- RATE LIMITING ---
app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, rate_limit_handler)

# --- ROUTES ---
@app.get('/api/status')
def server_status():
    return JSONResponse({
        "status": "ok",
        "version": "Phase-1-Test",
        "quality_gate": "QG2-Active"
    })

app.include_router(userAPI)
app.include_router(designAPI)