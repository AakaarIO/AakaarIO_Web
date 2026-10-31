# app/api/design.py

import json
import asyncio

from fastapi import Request
from fastapi.responses import JSONResponse, StreamingResponse

from app.core.ai_guard import AIUser
from app.ace.guard import metered, tokens as _tok
from app.ace.metering import mark_outcome
from app.core.ai.models import gemini_generate
from app.core.frontend_gen.design_guide_reader import read_section, VALID_NICHES
from app.core.frontend_gen.design_system_reader import (
    describe_theme, normalize_theme, VALID_THEMES,
)
from app.core.frontend_gen.prompt_builder import build_prompt
from app.core.frontend_gen.canvas_prompt_builder import build_canvas_prompt
from app.core.frontend_gen.gemini_client import call_gemini, stream_gemini
from app.core.llm.provider import TIER_MODELS, ModelTier
from app.core.frontend_gen.code_parser import parse_gemini_response, extract_jsx
from app.forms.design import DesignGenRequest, UIGenRequest, CanvasGenRequest, ArixRequest
from app.core.frontend_gen.arix_agent import run_arix, ArixError
from app.core.frontend_gen.arix_page import run_arix_page, is_page_request

from . import designAPI


# ── EXISTING ENDPOINT — AI Canvas chat  ─────────────
@designAPI.post("/generate")
@metered("design.generate", prompt=lambda kw: kw["body"].prompt, context=lambda kw: _tok(kw["body"].context))
async def generate_designs(request: Request, body: DesignGenRequest, user: AIUser):
    # Sign-in and rate limit: AIUser (app/core/ai_guard.py); credits: @metered (app/ace).
    gemini_gen_code = await gemini_generate(
        prompt=f'prompt: {body.prompt}\n context: {body.context}'
    )

    return JSONResponse(status_code=200, content={
        "message": "Design generated successfully",
        "elements": gemini_gen_code,
        "user": user,
    })


# ── ARIX — the canvas's frontend agent (OpenRouter) ──────────────
# Same gate as /generate (AIUser): the OpenRouter key lives only on this
# server, and only signed-in users with credits can spend it.
@designAPI.post("/arix")
@metered(lambda kw: "design.arix_page" if is_page_request(kw["body"].prompt or "") and kw["body"].catalog else "design.arix",
         prompt=lambda kw: kw["body"].prompt, context=lambda kw: _tok(kw["body"].context, kw["body"].history, kw["body"].state))
async def arix_chat(request: Request, body: ArixRequest, user: AIUser):
    if not body.prompt or not body.prompt.strip():
        return JSONResponse(status_code=400, content={"message": "Tell me what to change."})

    try:
        # "Create a landing page for …" → research the web, plan, build from
        # the template library. Anything else → edit the current page.
        if is_page_request(body.prompt) and body.catalog:
            result = await run_arix_page(body.prompt, body.catalog, body.project)
        else:
            result = await run_arix(body.prompt, body.context, body.history, body.state, body.catalog, body.kit)
    except ArixError as err:
        # A friendly failure, shown as Arix's reply; nothing on the canvas changes.
        mark_outcome("provider_failure")   # no usable result: not charged (app/ace)
        return JSONResponse(status_code=200, content={"message": str(err), "elements": [], "add": [], "remove": [], "actions": []})
    return JSONResponse(status_code=200, content=result)


# ── CANVAS GENERATOR — called by PromptEntry + Editor chat ─────────
@designAPI.post("/generate-ui")
@metered("design.generate_ui", prompt=lambda kw: kw["body"].prompt, context=lambda kw: _tok(kw["body"].context))
async def generate_ui(body: CanvasGenRequest, user: AIUser):
    """
    Receives {prompt, template} from PromptEntry.jsx
    or {prompt, context} from Editor.jsx chat.
    Returns {elements: [...], message: "..."} for the canvas.
    """

    # Build prompt asking Gemini for canvas elements JSON
    prompt = build_canvas_prompt(
        prompt=body.prompt,
        template=body.template
    )

    # Call Gemini
    try:
        raw_response = await call_gemini(prompt)
    except Exception as e:
        return JSONResponse(status_code=503, content={
            "error": "Gemini unavailable",
            "detail": str(e)
        })

    # Parse the JSON array from Gemini's response
    try:
        # Strip any accidental markdown fences
        clean = raw_response.strip()
        if clean.startswith("```"):
            clean = clean.split("```")[1]
            if clean.startswith("json"):
                clean = clean[4:]
        clean = clean.strip()

        elements = json.loads(clean)

        # Validate it's actually an array
        if not isinstance(elements, list):
            raise ValueError("Response is not a JSON array")

    except Exception as e:
        # Retry with a stricter prompt
        print(f"[generate-ui] JSON parse failed, retrying: {e}")
        try:
            retry_prompt = build_canvas_prompt(
                prompt=f"Simple version: {body.prompt}",
                template=body.template
            )
            retry_response = await call_gemini(retry_prompt)
            clean = retry_response.strip().lstrip("```json").lstrip("```").rstrip("```").strip()
            elements = json.loads(clean)
        except Exception as retry_error:
            return JSONResponse(status_code=422, content={
                "error": "Could not generate valid canvas elements",
                "detail": str(retry_error)
            })

    return JSONResponse(status_code=200, content={
        "message": "Design generated successfully",
        "elements": elements
    })


# ── JSX GENERATOR — original sprint endpoint (kept for reference) ──
@designAPI.post("/generate-ui/jsx")
@metered("design.generate_ui_jsx", prompt=lambda kw: kw["body"].description)
async def generate_ui_jsx(body: UIGenRequest, user: AIUser):
    """Original JSX generator — kept for sprint reference."""
    if body.niche not in VALID_NICHES:
        return JSONResponse(status_code=400, content={
            "error": f"Unknown niche '{body.niche}'",
            "valid_niches": VALID_NICHES
        })
    design_context = read_section(body.niche)
    try:
        prompt = build_prompt(body.description, body.niche, design_context, body.theme)
        raw_response = await call_gemini(prompt)
    except Exception as e:
        return JSONResponse(status_code=503, content={"error": "Gemini unavailable", "detail": str(e)})

    clean_code, is_valid = parse_gemini_response(raw_response)
    if not is_valid:
        return JSONResponse(status_code=422, content={"error": "Could not generate valid JSX"})
    return JSONResponse(status_code=200, content={
        "code": clean_code,
        **describe_theme(body.theme),
    })


# ── STREAMING ENDPOINT ──────────────────────────────────────────────
@designAPI.post("/generate-ui/stream")
@metered("design.generate_ui_stream", prompt=lambda kw: kw["body"].description)
async def generate_ui_stream(body: UIGenRequest, user: AIUser):
    if body.niche not in VALID_NICHES:
        return JSONResponse(status_code=400, content={"error": f"Unknown niche '{body.niche}'"})

    design_context = read_section(body.niche)
    prompt = build_prompt(body.description, body.niche, design_context, body.theme)

    async def token_generator():
        accumulated = ""
        try:
            async for chunk in stream_gemini(prompt):
                accumulated += chunk
                yield f"data: {json.dumps({'token': chunk})}\n\n"
                await asyncio.sleep(0)
            clean_code, is_valid = parse_gemini_response(accumulated)
            if is_valid:
                yield f"data: {json.dumps({'done': True, 'code': clean_code})}\n\n"
            else:
                mark_outcome("provider_failure")   # unusable output: not charged (app/ace)
                yield f"data: {json.dumps({'error': 'Invalid JSX generated'})}\n\n"
        except Exception as e:
            mark_outcome("provider_failure")
            yield f"data: {json.dumps({'error': str(e)})}\n\n"

    return StreamingResponse(token_generator(), media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


# ── HEALTH CHECK ────────────────────────────────────────────────────
@designAPI.get("/health")
def health_check():
    return JSONResponse(status_code=200, content={
        "status": "ok",
        "model": TIER_MODELS[ModelTier.MID],
        "niches": len(VALID_NICHES),
        "niche_list": VALID_NICHES,
        "themes": list(VALID_THEMES),
        "design_systems": {
            "light": "Apple (apple-light.md)",
            "dark": "xAI (xai-dark.md)",
        },
    })

