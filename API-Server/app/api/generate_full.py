# app/api/generate_full.py
# Unified endpoint — calls Gemini twice:
# 1. Frontend canvas elements
# 2. Backend TypeScript files
# Returns both for canvas display

import json
from fastapi import Request
from fastapi.responses import JSONResponse

from app.core.frontend_gen.canvas_prompt_builder import build_canvas_prompt
from app.core.backend_gen.backend_prompt_builder import build_backend_prompt
from app.core.backend_gen.backend_guide_reader import read_section as read_backend_section
from app.core.frontend_gen.gemini_client import call_gemini
from app.core.backend_gen.backend_code_parser import parse_backend_files, validate_files
from app.core.config import limiter
from app.core.deps import CurrentUser, ai_key, ai_limit
from app.forms.design import FullGenRequest
from app.api import generateFullAPI


@generateFullAPI.post("/generate-full")
@limiter.limit(ai_limit, key_func=ai_key)
async def generate_full(request: Request, body: FullGenRequest, _user: CurrentUser):
    """
    Calls Gemini twice:
    Call 1 → frontend canvas elements
    Call 2 → backend TypeScript files
    Returns both together for canvas display.
    """

    # ── Call 1: Frontend Canvas Elements ───────────────────────────
    frontend_elements = []
    frontend_error = None

    try:
        canvas_prompt = build_canvas_prompt(
            prompt=body.description,
            template=body.niche
        )
        canvas_response = await call_gemini(canvas_prompt)

        clean = canvas_response.strip()
        if clean.startswith("```"):
            clean = clean.split("```")[1]
            if clean.startswith("json"):
                clean = clean[4:]
        clean = clean.strip()

        parsed = json.loads(clean)
        if isinstance(parsed, list):
            frontend_elements = parsed
        print(f"[generate-full] Frontend: {len(frontend_elements)} elements")

    except Exception as e:
        frontend_error = str(e)
        print(f"[generate-full] Frontend failed: {e}")

    # ── Call 2: Backend TypeScript Files ───────────────────────────
    backend_files = []
    backend_error = None

    try:
        backend_niche = body.backend_niche or "REST CRUD API"
        guide_section = read_backend_section(backend_niche)
        backend_prompt = build_backend_prompt(
            description=body.description,
            niche=backend_niche,
            guide_section=guide_section
        )
        backend_response = await call_gemini(backend_prompt)
        backend_files = parse_backend_files(backend_response)

        if not validate_files(backend_files):
            print(f"[generate-full] Backend retry triggered")
            retry_response = await call_gemini(backend_prompt)
            backend_files = parse_backend_files(retry_response)

        print(f"[generate-full] Backend: {len(backend_files)} files")

    except Exception as e:
        backend_error = str(e)
        print(f"[generate-full] Backend failed: {e}")

    # ── Return both ─────────────────────────────────────────────────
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
                "frontend_error": frontend_error,
                "backend_error": backend_error
            }
        }
    )