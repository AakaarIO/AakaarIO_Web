"""Shared FastAPI app factory.

Both services are assembled the same way — identical lifespan, error handling
and health surface — so the differences between them stay limited to which
routers they mount.
"""

from __future__ import annotations

import asyncio
import time
from collections.abc import AsyncIterator, Callable, Coroutine, Sequence
from contextlib import AbstractAsyncContextManager, asynccontextmanager
from typing import Any

from fastapi import APIRouter, FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest

from shared.config.settings import get_settings
from shared.db.session import dispose_engine
from shared.monitoring.metrics import (
    HTTP_REQUEST_DURATION_SECONDS,
    HTTP_REQUEST_ERRORS_TOTAL,
    HTTP_REQUESTS_TOTAL,
    REGISTRY,
)


def _lifespan_with(
    background: Sequence[Callable[[], Coroutine[Any, Any, None]]],
) -> Callable[[FastAPI], AbstractAsyncContextManager[None]]:
    @asynccontextmanager
    async def _lifespan(_app: FastAPI) -> AsyncIterator[None]:
        tasks = [asyncio.create_task(start()) for start in background]
        yield
        for task in tasks:
            task.cancel()
        # Return pooled connections on shutdown so reloads do not leak them.
        await dispose_engine()

    return _lifespan


def create_app(
    *,
    title: str,
    description: str,
    routers: Sequence[APIRouter],
    service: str,
    port: int,
    version: str = "0.1.0",
    background: Sequence[Callable[[], Coroutine[Any, Any, None]]] = (),
) -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=title,
        description=description,
        version=version,
        lifespan=_lifespan_with(background),
        # Interactive docs are a discovery surface; keep them out of prod.
        docs_url=None if settings.is_production else "/docs",
        redoc_url=None if settings.is_production else "/redoc",
    )

    from apps.crm_api.services.duplicates import DuplicateRecordError
    from shared.db.references import ForeignReferenceError

    @app.exception_handler(DuplicateRecordError)
    async def _duplicate(_request: Request, exc: DuplicateRecordError) -> JSONResponse:
        # The existing record comes back so the page can offer to open it.
        return JSONResponse(status_code=409, content=exc.body())

    @app.exception_handler(ForeignReferenceError)
    async def _foreign_reference(_request: Request, exc: ForeignReferenceError) -> JSONResponse:
        # Same answer whether the id is in another workspace or nowhere (F15).
        return JSONResponse(status_code=422, content={"detail": str(exc)})

    @app.middleware("http")
    async def _prometheus_middleware(request: Request, call_next):  # type: ignore[no-untyped-def]
        # Label by the matched route TEMPLATE (/api/v1/leads/{lead_id}), not
        # the raw path: one time series per id would grow without bound and
        # take Prometheus down long before a million users. Unmatched paths
        # (404 scans) collapse into one label for the same reason.
        method = request.method
        started = time.monotonic()
        response = await call_next(request)
        duration = time.monotonic() - started
        route = request.scope.get("route")
        path = getattr(route, "path", None) or "<unmatched>"
        HTTP_REQUESTS_TOTAL.labels(
            service=service, method=method, path=path, status=str(response.status_code)
        ).inc()
        HTTP_REQUEST_DURATION_SECONDS.labels(service=service, method=method, path=path).observe(
            duration
        )
        if response.status_code >= 500:
            HTTP_REQUEST_ERRORS_TOTAL.labels(service=service, method=method, path=path).inc()
        return response

    @app.get("/metrics", tags=["health"], summary="Prometheus scrape endpoint")
    async def metrics(request: Request) -> Response:
        # Metrics reveal traffic shape and internals. With a token configured
        # the scraper must send it; in production without one, not served.
        token = settings.metrics_token.get_secret_value() if settings.metrics_token else None
        if token:
            import hmac

            sent = request.headers.get("authorization", "").removeprefix("Bearer ").strip()
            if not hmac.compare_digest(sent, token):
                return Response(status_code=401)
        elif settings.is_production:
            return Response(status_code=404)
        return Response(content=generate_latest(REGISTRY), media_type=CONTENT_TYPE_LATEST)

    @app.get("/health", tags=["health"], summary="Liveness probe")
    async def health() -> dict[str, object]:
        """Process liveness. Deliberately does not touch the database — a
        readiness check that fails on DB blips would cause pointless restarts.
        """
        return {
            "status": "ok",
            "service": service,
            "port": port,
            "version": version,
            "environment": settings.environment,
        }

    # The web app calls both services straight from the browser with a Bearer
    # token, so the allowed origins are listed explicitly rather than "*" — a
    # wildcard would also silently disable credentialed requests.
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    for router in routers:
        app.include_router(router)

    return app


__all__ = ["create_app"]
