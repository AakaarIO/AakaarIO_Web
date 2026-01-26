from fastapi import Request
from fastapi.responses import JSONResponse

from app.core.jwt_utilities import verify_token
from app.core.ai.models import gemini_generate

from app.forms.design import DesignGenRequest

from . import designAPI


@designAPI.post("/generate")
async def generate_designs(request: Request, body: DesignGenRequest):
    # --- Authentication Handling ---
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        return JSONResponse(status_code=401, content={"message": "Unauthorized: Missing Bearer token"})
    
    token = auth_header.split(" ")[1] # Extract the actual token string
    
    try:
        payload = verify_token(token)
    except Exception:
        return JSONResponse(status_code=401, content={"message": "Unauthorized: Invalid token"})
    
    gemini_gen_code = await gemini_generate(prompt=f'prompt: {body.prompt}\n context: {body.context}')
    
    return JSONResponse(status_code=200, content={
        "message": "Design generated successfully",
        "elements": gemini_gen_code, "user": payload,
    })