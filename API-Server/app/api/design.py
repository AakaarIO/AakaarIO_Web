# app/api/design.py

from fastapi import Request
from fastapi.responses import JSONResponse

from app.core.jwt_utilities import verify_token
from app.core.ai.models import gemini_generate
from app.core.frontend_gen.design_guide_reader import read_section, VALID_NICHES
from app.core.frontend_gen.prompt_builder import build_prompt
from app.core.frontend_gen.gemini_client import call_gemini
from app.core.frontend_gen.code_parser import parse_gemini_response
from app.forms.design import DesignGenRequest, UIGenRequest

from . import designAPI


# ── EXISTING ENDPOINT — do not modify ──────────────────────────────
@designAPI.post("/generate")
async def generate_designs(request: Request, body: DesignGenRequest):
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        return JSONResponse(status_code=401, content={"message": "Unauthorized: Missing Bearer token"})

    token = auth_header.split(" ")[1]

    try:
        payload = verify_token(token)
    except Exception:
        return JSONResponse(status_code=401, content={"message": "Unauthorized: Invalid token"})

    gemini_gen_code = await gemini_generate(
        prompt=f'prompt: {body.prompt}\n context: {body.context}'
    )

    return JSONResponse(status_code=200, content={
        "message": "Design generated successfully",
        "elements": gemini_gen_code,
        "user": payload,
    })


# ── NEW ENDPOINT — Frontend UI Generator ───────────────────────────
@designAPI.post("/generate-ui")
async def generate_ui(body: UIGenRequest):
    """
    Day 3: Full pipeline with parsing, validation, and one retry.

    Flow:
        1. Validate niche
        2. Build prompt from design guide
        3. Call Gemini
        4. Parse + validate response
        5. If invalid → retry once with fallback prompt
        6. If still invalid → return 422 error
        7. Return clean JSX to frontend
    """

    # ── Step 1: Reject unknown niches ──────────────────────────────
    if body.niche not in VALID_NICHES:
        return JSONResponse(
            status_code=400,
            content={
                "error": f"Unknown niche '{body.niche}'",
                "valid_niches": VALID_NICHES
            }
        )

    # ── Step 2: Get design instructions for this niche ─────────────
    design_context = read_section(body.niche)

    # ── Step 3: Build prompt and call Gemini ───────────────────────
    try:
        prompt = build_prompt(
            description=body.description,
            niche=body.niche,
            design_section=design_context
        )
        raw_response = await call_gemini(prompt)

    except Exception as e:
        return JSONResponse(
            status_code=503,
            content={"error": "Gemini unavailable", "detail": str(e)}
        )

    # ── Step 4: Parse and validate the response ────────────────────
    clean_code, is_valid = parse_gemini_response(raw_response)

    # ── Step 5: Retry once if first attempt was invalid ────────────
    if not is_valid:
        print(f"[generate-ui] First attempt invalid — retrying for '{body.niche}'")

        # Fallback prompt is shorter and stricter
        # We drop the design guide to reduce Gemini's distraction
        fallback_prompt = build_prompt(
            description=f"Simple version: {body.description}",
            niche=body.niche,
            design_section="Keep it minimal. Focus only on the core layout."
        )

        try:
            retry_response = await call_gemini(fallback_prompt)
            clean_code, is_valid = parse_gemini_response(retry_response)

        except Exception as e:
            return JSONResponse(
                status_code=503,
                content={"error": "Gemini unavailable on retry", "detail": str(e)}
            )

    # ── Step 6: Return error if still invalid after retry ──────────
    if not is_valid:
        return JSONResponse(
            status_code=422,
            content={
                "error": "Could not generate valid JSX after 2 attempts",
                "hint": "Try a simpler description"
            }
        )

    # ── Step 7: Return clean JSX to frontend ───────────────────────
    return JSONResponse(
        status_code=200,
        content={"code": clean_code}
    )