import asyncio
import logging
import time

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from app.core.backend_gen.backend_code_parser import parse_backend_files, validate_files
from app.core.backend_gen.backend_guide_reader import VALID_NICHES, read_section
from app.core.backend_gen.backend_prompt_builder import build_backend_prompt
from app.core.backend_gen.readme_generator import generate_readme
from app.core.config import limiter, user_or_ip
from app.core.deps import CurrentUser
from app.core.frontend_gen.gemini_client import call_gemini
from app.services.credits import credit_charge
from app.services.outbox import emit_standalone

backendAPI = APIRouter(prefix="/api/v1/app/backend", tags=["Backend-Agent API"])
log = logging.getLogger("aakaario.api.backend")


class BackendGenRequest(BaseModel):
    description: str = Field(min_length=1, max_length=8000)
    niche: str


@backendAPI.post("/generate")
@limiter.limit("10/minute", key_func=user_or_ip)
async def generate_backend(request: Request, body: BackendGenRequest, current: CurrentUser):
    """
    Takes a description + niche and returns generated TypeScript files.

    Returns:
        { files: [{filename, code}, ...] }
    """
    if body.niche not in VALID_NICHES:
        return JSONResponse(status_code=400, content={
            "error": f"Unknown niche '{body.niche}'",
            "valid_niches": VALID_NICHES
        })

    started = time.monotonic()
    with credit_charge(current["uid"], "backend.generate") as billing:
        guide_section = read_section(body.niche)
        prompt = build_backend_prompt(description=body.description, niche=body.niche,
                                      guide_section=guide_section)

        # The provider already retries transient errors with backoff; one extra
        # attempt here covers a model that answers but with unusable output.
        try:
            files = parse_backend_files(await call_gemini(prompt, agent="backend_gen"))
            if not validate_files(files):
                retry_prompt = build_backend_prompt(
                    description=f"Simple version: {body.description}",
                    niche=body.niche, guide_section=guide_section)
                files = parse_backend_files(await call_gemini(retry_prompt, agent="backend_gen"))
        except Exception as e:  # noqa: BLE001
            log.error("backend generation failed: %s", e)
            billing.refund()
            return JSONResponse(status_code=503, content={"error": "Model unavailable, please retry"})

        if not validate_files(files):
            billing.refund()
            _emit(current, False, body.niche, started)
            return JSONResponse(status_code=422, content={
                "error": "Could not generate valid backend files after 2 attempts",
                "hint": "Try a more specific description"
            })

    filenames = [f["filename"] for f in files]
    try:
        readme_content = await generate_readme(description=body.description, niche=body.niche,
                                               filenames=filenames)
    except Exception as e:  # noqa: BLE001 - the README is a nice-to-have
        log.warning("README generation failed: %s", e)
        readme_content = ""
    if readme_content:
        files.append({"filename": "README.md", "code": readme_content})

    _emit(current, True, body.niche, started, file_count=len(files))
    return JSONResponse(status_code=200, content={
        "files": files,
        "metadata": {"niche": body.niche, "file_count": len(files)},
    })


def _emit(current: dict, ok: bool, niche: str, started: float, **extra) -> None:
    """IP-22: backend generation activity for Orion."""
    emit_standalone("backend.generated", tenant_key=current["uid"], subject=("user", current["uid"]),
                    agent=3, payload={"ok": ok, "niche": niche,
                                      "latency_ms": int((time.monotonic() - started) * 1000), **extra})


@backendAPI.get("/niches")
async def get_niches():
    """Returns list of valid backend niches."""
    return JSONResponse(status_code=200, content={"niches": VALID_NICHES})


__all__ = ["asyncio", "backendAPI"]
