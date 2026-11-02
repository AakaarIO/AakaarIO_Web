from fastapi import APIRouter
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from typing import Optional

from app.core.backend_gen.backend_guide_reader import read_section, VALID_NICHES
from app.core.backend_gen.backend_prompt_builder import build_backend_prompt
from app.core.backend_gen.backend_code_parser import parse_backend_files, validate_files
from app.core.frontend_gen.gemini_client import call_gemini
from app.core.backend_gen.readme_generator import generate_readme
from app.core.ai_guard import AIUser
from app.ace.guard import metered
backendAPI = APIRouter(prefix="/api/v1/app/backend", tags=["Backend-Agent API"])


class BackendGenRequest(BaseModel):
    description: str = Field(max_length=4000)   # same limit as the prompt box (232/4000)
    niche: str = Field(max_length=60)
    

@backendAPI.post("/generate")
@metered("backend.generate", prompt=lambda kw: kw["body"].description)
async def generate_backend(body: BackendGenRequest, user: AIUser):
    """
    Takes a description + niche and returns generated TypeScript files.
    
    Returns:
        { files: [{filename, code}, ...] }
    """

    # Step 1 — Validate niche
    if body.niche not in VALID_NICHES:
        return JSONResponse(status_code=400, content={
            "error": f"Unknown niche '{body.niche}'",
            "valid_niches": VALID_NICHES
        })

    print(f"\n[Backend Agent] Generating for niche: {body.niche}")
    print(f"[Backend Agent] Description: {body.description[:100]}")

    # Step 2 — Read niche section from guide
    guide_section = read_section(body.niche)

    # Step 3 — Build prompt
    prompt = build_backend_prompt(
        description=body.description,
        niche=body.niche,
        guide_section=guide_section
    )

    # Step 4 — Call Gemini (with retry for 503 high demand)
    import asyncio
    raw_response = None
    for attempt in range(3):
        try:
            print(f"[Backend Agent] Calling Gemini (attempt {attempt + 1})...")
            raw_response = await call_gemini(prompt)
            print("[Backend Agent] Gemini responded!")
            break
        except Exception as e:
            if "503" in str(e) or "UNAVAILABLE" in str(e):
                if attempt < 2:
                    print(f"[Backend Agent] Gemini busy, retrying in 5 seconds...")
                    await asyncio.sleep(5)
                    continue
            return JSONResponse(status_code=503, content={
                "error": "Gemini unavailable",
                "detail": str(e)
            })

    if not raw_response:
        return JSONResponse(status_code=503, content={
            "error": "Gemini unavailable after 3 attempts"
        })

    # Step 5 — Parse response into files
    files = parse_backend_files(raw_response)

    # Step 6 — Validate we got enough files
    if not validate_files(files):
        print("[Backend Agent] Not enough files, retrying...")
        try:
            retry_prompt = build_backend_prompt(
                description=f"Simple version: {body.description}",
                niche=body.niche,
                guide_section=guide_section
            )
            raw_response = await call_gemini(retry_prompt)
            files = parse_backend_files(raw_response)
        except Exception as e:
            return JSONResponse(status_code=503, content={
                "error": "Gemini unavailable on retry",
                "detail": str(e)
            })

    if not validate_files(files):
        return JSONResponse(status_code=422, content={
            "error": "Could not generate valid backend files after 2 attempts",
            "hint": "Try a more specific description"
        })

    print(f"[Backend Agent] Done! Generated {len(files)} files")
        # Generate README
    readme_content = ""
    if files:
        filenames = [f["filename"] for f in files]
        readme_content = await generate_readme(
            description=body.description,
            niche=body.niche,
            filenames=filenames
        )
        # Add README to files list
        if readme_content:
            files.append({
                "filename": "README.md",
                "code": readme_content
            })
            print(f"[Backend Agent] README.md generated successfully")

    # Step 7 — Return files array
    return JSONResponse(status_code=200, content={
        "files": files,
        "metadata": {
            "niche": body.niche,
            "file_count": len(files)
        }
    })


@backendAPI.get("/niches")
async def get_niches():
    """Returns list of valid backend niches."""
    return JSONResponse(status_code=200, content={
        "niches": VALID_NICHES
    })