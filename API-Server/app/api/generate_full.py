# app/api/generate_full.py
# Unified endpoint — frontend canvas elements and backend TypeScript files,
# generated concurrently and returned together for canvas display.

import asyncio
import json
import logging
import time

from fastapi import Request
from fastapi.responses import JSONResponse

from app.api import generateFullAPI
from app.core.backend_gen.backend_code_parser import parse_backend_files, validate_files
from app.core.backend_gen.backend_guide_reader import read_section as read_backend_section
from app.core.backend_gen.backend_prompt_builder import build_backend_prompt
from app.core.config import limiter, user_or_ip
from app.core.deps import CurrentUser
from app.core.frontend_gen.canvas_prompt_builder import build_canvas_prompt
from app.core.frontend_gen.gemini_client import call_gemini
from app.forms.design import FullGenRequest
from app.services.credits import credit_charge
from app.services.outbox import emit_standalone

log = logging.getLogger("aakaario.api.generate_full")


async def _frontend(body: FullGenRequest) -> list:
    raw = (await call_gemini(build_canvas_prompt(prompt=body.description, template=body.niche or ""))).strip()
    if raw.startswith("```"):
        raw = raw.split("```")[1]
        if raw.startswith("json"):
            raw = raw[4:]
    parsed = json.loads(raw.strip())
    return parsed if isinstance(parsed, list) else []


async def _backend(body: FullGenRequest) -> list:
    niche = body.backend_niche or "REST CRUD API"
    prompt = build_backend_prompt(description=body.description, niche=niche,
                                  guide_section=read_backend_section(niche))
    files = parse_backend_files(await call_gemini(prompt, agent="backend_gen"))
    if not validate_files(files):
        files = parse_backend_files(await call_gemini(prompt, agent="backend_gen"))
    return files


@generateFullAPI.post("/generate-full")
@limiter.limit("10/minute", key_func=user_or_ip)
async def generate_full(request: Request, body: FullGenRequest, current: CurrentUser):
    started = time.monotonic()
    with credit_charge(current["uid"], "generate_full") as billing:
        # The two calls are independent; running them together halves latency.
        fe, be = await asyncio.gather(_frontend(body), _backend(body), return_exceptions=True)

        frontend_elements = fe if isinstance(fe, list) else []
        backend_files = be if isinstance(be, list) else []
        if isinstance(fe, BaseException):
            log.warning("generate-full frontend failed: %s", fe)
        if isinstance(be, BaseException):
            log.warning("generate-full backend failed: %s", be)

        if not frontend_elements and not backend_files:
            billing.refund()

    ok = bool(frontend_elements) and bool(backend_files)
    # IP-23: Deal -> Generated when FE + BE both succeed.
    emit_standalone("generation.completed", tenant_key=current["uid"], subject=("user", current["uid"]),
                    payload={"kind": "full", "ok": ok, "niche": body.niche or "General",
                             "frontend_elements": len(frontend_elements),
                             "backend_files": len(backend_files),
                             "latency_ms": int((time.monotonic() - started) * 1000)})

    return JSONResponse(
        status_code=200,
        content={
            "elements": frontend_elements,
            "files": backend_files,
            "metadata": {
                "description": body.description,
                "niche": body.niche or "General",
                "backend_niche": body.backend_niche or "REST CRUD API",
                "frontend_element_count": len(frontend_elements),
                "backend_file_count": len(backend_files),
                # Booleans only: raw exception text leaks internals.
                "frontend_error": None if frontend_elements else "Frontend generation failed",
                "backend_error": None if backend_files else "Backend generation failed",
            }
        }
    )
