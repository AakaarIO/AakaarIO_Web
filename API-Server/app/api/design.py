# app/api/design.py

import asyncio
import json
import logging

from fastapi import Request
from fastapi.responses import JSONResponse, StreamingResponse

from app.core.ai.models import gemini_generate
from app.core.config import limiter, user_or_ip
from app.core.deps import CurrentUser
from app.core.frontend_gen.canvas_prompt_builder import build_canvas_prompt
from app.core.frontend_gen.code_parser import parse_gemini_response
from app.core.frontend_gen.design_guide_reader import VALID_NICHES, read_section
from app.core.frontend_gen.design_system_reader import VALID_THEMES, describe_theme
from app.core.frontend_gen.gemini_client import call_gemini, stream_gemini
from app.core.frontend_gen.prompt_builder import build_prompt
from app.core.llm.provider import TIER_MODELS, ModelTier
from app.core.frontend_gen.arix_agent import ArixError, run_arix
from app.core.frontend_gen.arix_page import is_page_request, run_arix_page
from app.forms.design import ArixRequest, CanvasGenRequest, DesignGenRequest, UIGenRequest
from app.services.credits import charge, credit_charge
from app.services.outbox import emit_standalone

from . import designAPI

log = logging.getLogger("aakaario.api.design")

# Every generation route below spends LLM quota, so every one requires a
# verified account (S2/P1), is rate limited per account, and is charged credits.
GEN_LIMIT = "20/minute"


def _strip_fences(raw: str) -> str:
    clean = raw.strip()
    if clean.startswith("```"):
        clean = clean.split("```")[1]
        if clean.startswith("json"):
            clean = clean[4:]
    return clean.strip()


def _generated(current: dict, kind: str, ok: bool, **extra) -> None:
    """IP-21: frontend generation activity for Orion (direct endpoints bypass the Boss)."""
    emit_standalone("frontend.generated", tenant_key=current["uid"],
                    subject=("user", current["uid"]), agent=2,
                    payload={"kind": kind, "ok": ok, **extra})


# ── AI Canvas chat ─────────────────────────────────────────────────────────
@designAPI.post("/generate")
@limiter.limit(GEN_LIMIT, key_func=user_or_ip)
async def generate_designs(request: Request, body: DesignGenRequest, current: CurrentUser):
    with credit_charge(current["uid"], "design.generate") as billing:
        try:
            gemini_gen_code = await gemini_generate(
                prompt=f'prompt: {body.prompt}\n context: {body.context}'
            )
        except Exception as e:  # noqa: BLE001
            log.error("design/generate failed: %s", e)
            billing.refund()
            return JSONResponse(status_code=503, content={"message": "Model unavailable, please retry"})

    return JSONResponse(status_code=200, content={
        "message": "Design generated successfully",
        "elements": gemini_gen_code,
        "user": {"uid": current["uid"], "email": current["email"]},
    })


# ── ARIX — the canvas's frontend agent (OpenRouter) ──────────────
# Same guard as every generation route: a verified (non-revoked) session, a
# per-account rate limit and a credit charge, refunded when Arix fails. The
# OpenRouter key lives only on this server.
@designAPI.post("/arix")
@limiter.limit(GEN_LIMIT, key_func=user_or_ip)
async def arix_chat(request: Request, body: ArixRequest, current: CurrentUser):
    if not body.prompt or not body.prompt.strip():
        return JSONResponse(status_code=400, content={"message": "Tell me what to change."})

    with credit_charge(current["uid"], "design.arix") as billing:
        try:
            # "Create a landing page for …" → research the web, plan, build from
            # the template library. Anything else → edit the current page.
            if is_page_request(body.prompt) and body.catalog:
                result = await run_arix_page(body.prompt, body.catalog, body.project)
            else:
                result = await run_arix(body.prompt, body.context, body.history, body.state, body.catalog, body.kit)
        except ArixError as err:
            # A friendly failure, shown as Arix's reply; nothing on the canvas changes.
            billing.refund()
            return JSONResponse(status_code=200, content={"message": str(err), "elements": [], "add": [], "remove": [], "actions": []})
    _generated(current, "arix", True)
    return JSONResponse(status_code=200, content=result)


# ── CANVAS GENERATOR — called by PromptEntry + Editor chat ─────────────────
@designAPI.post("/generate-ui")
@limiter.limit(GEN_LIMIT, key_func=user_or_ip)
async def generate_ui(request: Request, body: CanvasGenRequest, current: CurrentUser):
    """
    Receives {prompt, template} from PromptEntry or {prompt, context} from the
    Editor chat. Returns {elements: [...], message: "..."} for the canvas.
    """
    with credit_charge(current["uid"], "design.generate_ui") as billing:
        prompt = build_canvas_prompt(prompt=body.prompt, template=body.template)
        try:
            raw_response = await call_gemini(prompt)
        except Exception as e:  # noqa: BLE001
            log.error("generate-ui: model call failed: %s", e)
            billing.refund()
            return JSONResponse(status_code=503, content={"error": "Model unavailable, please retry"})

        try:
            elements = json.loads(_strip_fences(raw_response))
            if not isinstance(elements, list):
                raise ValueError("Response is not a JSON array")
        except Exception as e:  # noqa: BLE001
            log.info("generate-ui: JSON parse failed, retrying: %s", e)
            try:
                retry_prompt = build_canvas_prompt(prompt=f"Simple version: {body.prompt}",
                                                   template=body.template)
                elements = json.loads(_strip_fences(await call_gemini(retry_prompt)))
                if not isinstance(elements, list):
                    raise ValueError("Response is not a JSON array")
            except Exception as retry_error:  # noqa: BLE001
                log.warning("generate-ui: retry failed: %s", retry_error)
                billing.refund()
                _generated(current, "canvas", False)
                return JSONResponse(status_code=422, content={
                    "error": "Could not generate valid canvas elements, please rephrase"})

    _generated(current, "canvas", True, elements=len(elements), template=body.template)
    return JSONResponse(status_code=200, content={
        "message": "Design generated successfully",
        "elements": elements
    })


# ── JSX GENERATOR — original sprint endpoint (kept for reference) ──────────
@designAPI.post("/generate-ui/jsx")
@limiter.limit(GEN_LIMIT, key_func=user_or_ip)
async def generate_ui_jsx(request: Request, body: UIGenRequest, current: CurrentUser):
    """Original JSX generator — kept for sprint reference."""
    if body.niche not in VALID_NICHES:
        return JSONResponse(status_code=400, content={
            "error": f"Unknown niche '{body.niche}'",
            "valid_niches": VALID_NICHES
        })
    with credit_charge(current["uid"], "design.generate_jsx") as billing:
        design_context = read_section(body.niche)
        try:
            prompt = build_prompt(body.description, body.niche, design_context, body.theme)
            raw_response = await call_gemini(prompt)
        except Exception as e:  # noqa: BLE001
            log.error("generate-ui/jsx failed: %s", e)
            billing.refund()
            return JSONResponse(status_code=503, content={"error": "Model unavailable, please retry"})

        clean_code, is_valid = parse_gemini_response(raw_response)
        if not is_valid:
            billing.refund()
            return JSONResponse(status_code=422, content={"error": "Could not generate valid JSX"})
    _generated(current, "jsx", True, niche=body.niche, theme=body.theme)
    return JSONResponse(status_code=200, content={
        "code": clean_code,
        **describe_theme(body.theme),
    })


# ── STREAMING ENDPOINT ──────────────────────────────────────────────────────
@designAPI.post("/generate-ui/stream")
@limiter.limit(GEN_LIMIT, key_func=user_or_ip)
async def generate_ui_stream(request: Request, body: UIGenRequest, current: CurrentUser):
    if body.niche not in VALID_NICHES:
        return JSONResponse(status_code=400, content={"error": f"Unknown niche '{body.niche}'"})

    # Charged up front; a stream that fails is refunded inside the generator.
    charge(current["uid"], "design.generate_jsx")

    design_context = read_section(body.niche)
    prompt = build_prompt(body.description, body.niche, design_context, body.theme)
    uid = current["uid"]

    async def token_generator():
        from app.services.credits import refund

        accumulated = ""
        try:
            async for chunk in stream_gemini(prompt):
                if await request.is_disconnected():
                    return
                accumulated += chunk
                yield f"data: {json.dumps({'token': chunk})}\n\n"
                await asyncio.sleep(0)
            clean_code, is_valid = parse_gemini_response(accumulated)
            if is_valid:
                yield f"data: {json.dumps({'done': True, 'code': clean_code})}\n\n"
            else:
                refund(uid, "design.generate_jsx")
                yield f"data: {json.dumps({'error': 'Invalid JSX generated'})}\n\n"
        except Exception as e:  # noqa: BLE001
            log.error("generate-ui/stream failed: %s", e)
            refund(uid, "design.generate_jsx")
            yield f"data: {json.dumps({'error': 'Generation failed, please retry'})}\n\n"

    return StreamingResponse(token_generator(), media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


# ── HEALTH CHECK ────────────────────────────────────────────────────────────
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
