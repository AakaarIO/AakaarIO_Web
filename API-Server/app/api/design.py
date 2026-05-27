# app/api/design.py

import json
import asyncio

from fastapi import Request
from fastapi.responses import JSONResponse, StreamingResponse

from app.core.jwt_utilities import verify_token
from app.core.ai.models import gemini_generate
from app.core.frontend_gen.design_guide_reader import read_section, VALID_NICHES
from app.core.frontend_gen.prompt_builder import build_prompt
from app.core.frontend_gen.gemini_client import call_gemini, stream_gemini
from app.core.frontend_gen.code_parser import parse_gemini_response, extract_jsx
from app.forms.design import DesignGenRequest, UIGenRequest

from . import designAPI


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


@designAPI.post("/generate-ui")
async def generate_ui(body: UIGenRequest):
    if body.niche not in VALID_NICHES:
        return JSONResponse(status_code=400, content={
            "error": f"Unknown niche '{body.niche}'",
            "valid_niches": VALID_NICHES
        })

    design_context = read_section(body.niche)

    try:
        prompt = build_prompt(body.description, body.niche, design_context)
        raw_response = await call_gemini(prompt)
    except Exception as e:
        return JSONResponse(status_code=503, content={
            "error": "Gemini unavailable", "detail": str(e)
        })

    clean_code, is_valid = parse_gemini_response(raw_response)

    if not is_valid:
        print(f"[generate-ui] First attempt invalid — retrying for '{body.niche}'")
        fallback_prompt = build_prompt(
            description=f"Simple version: {body.description}",
            niche=body.niche,
            design_section="Keep it minimal. Focus only on the core layout."
        )
        try:
            retry_response = await call_gemini(fallback_prompt)
            clean_code, is_valid = parse_gemini_response(retry_response)
        except Exception as e:
            return JSONResponse(status_code=503, content={
                "error": "Gemini unavailable on retry", "detail": str(e)
            })

    if not is_valid:
        return JSONResponse(status_code=422, content={
            "error": "Could not generate valid JSX after 2 attempts",
            "hint": "Try a simpler description"
        })

    return JSONResponse(status_code=200, content={"code": clean_code})


@designAPI.post("/generate-ui/stream")
async def generate_ui_stream(body: UIGenRequest):
    """
    Streams Gemini response token by token to the frontend.

    How it works:
    - Sends raw tokens as they arrive (including ```jsx fences)
    - Sends a special [DONE] signal when streaming completes
    - Frontend accumulates tokens, strips fences, renders preview on [DONE]
    """

    if body.niche not in VALID_NICHES:
        return JSONResponse(status_code=400, content={
            "error": f"Unknown niche '{body.niche}'",
            "valid_niches": VALID_NICHES
        })

    design_context = read_section(body.niche)
    prompt = build_prompt(body.description, body.niche, design_context)

    async def token_generator():
        """
        Inner async generator — yields chunks to StreamingResponse.
        Each chunk is a Server-Sent Event (SSE) formatted string.
        """
        accumulated = ""  # collect all tokens to parse at the end

        try:
            async for chunk in stream_gemini(prompt):
                accumulated += chunk

                # Send each chunk immediately to the frontend
                # SSE format: "data: <payload>\n\n"
                yield f"data: {json.dumps({'token': chunk})}\n\n"

                # Small sleep to prevent overwhelming the connection
                await asyncio.sleep(0)

            # Streaming complete — parse the accumulated response
            clean_code, is_valid = parse_gemini_response(accumulated)

            if is_valid:
                # Send the final clean code as a special DONE event
                yield f"data: {json.dumps({'done': True, 'code': clean_code})}\n\n"
            else:
                yield f"data: {json.dumps({'error': 'Invalid JSX generated'})}\n\n"

        except Exception as e:
            yield f"data: {json.dumps({'error': str(e)})}\n\n"

    return StreamingResponse(
        token_generator(),
        media_type="text/event-stream",  # tells browser this is a stream
        headers={
            "Cache-Control": "no-cache",       # don't cache streaming data
            "X-Accel-Buffering": "no"          # disable nginx buffering if deployed
        }
    )
# ── HEALTH ENDPOINT ────────────────────────────────────────────────
@designAPI.get("/health")
def health_check():
    """
    Quick check that the server and config are alive.
    Frontend can call this before generating to verify backend is up.
    """
    return JSONResponse(
        status_code=200,
        content={
            "status": "ok",
            "model": "gemini-2.5-flash",
            "niches": len(VALID_NICHES),
            "niche_list": VALID_NICHES
        }
    )