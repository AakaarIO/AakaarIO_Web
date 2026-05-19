from fastapi import Request
from fastapi.responses import JSONResponse
from app.core.jwt_utilities import verify_token
from app.core.ai.models import gemini_generate
from app.agents.blueprint_agent import create_blueprint
from app.forms.design import DesignGenRequest
from . import designAPI


@designAPI.post("/generate")
async def generate_designs(request: Request, body: DesignGenRequest):
    # --- Authentication ---
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        return JSONResponse(status_code=401, content={"message": "Unauthorized: Missing Bearer token"})

    token = auth_header.split(" ")[1]

    try:
        payload = verify_token(token)
    except Exception:
        return JSONResponse(status_code=401, content={"message": "Unauthorized: Invalid token"})

    # --- Step 1: Generate Blueprint ---
    print(f"📋 Generating blueprint for: {body.prompt}")
    blueprint = await create_blueprint(body.prompt)

    # --- Step 2: Generate Code (existing behavior) ---
    gemini_gen_code = await gemini_generate(prompt=f'prompt: {body.prompt}\n context: {body.context}')

    return JSONResponse(status_code=200, content={
        "message": "Design generated successfully",
        "blueprint": blueprint,
        "elements": gemini_gen_code,
        "user": payload,
    })