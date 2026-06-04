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
        return JSONResponse(
            status_code=401,
            content={"message": "Unauthorized: Missing Bearer token"}
        )

    token = auth_header.split(" ")[1]

    try:
        payload = verify_token(token)

    except Exception:
        return JSONResponse(
            status_code=401,
            content={"message": "Unauthorized: Invalid token"}
        )

    # -----------------------------
    # PROMPT
    # -----------------------------
    prompt = body.prompt.lower()

    print(f"📋 Generating blueprint for: {body.prompt}")

    # -----------------------------
    # DYNAMIC ELEMENTS
    # -----------------------------
    elements = []

    # SaaS Dashboard
    if "dashboard" in prompt:

        elements = [
            {
                "id": "1",
                "type": "text",
                "content": "SaaS Dashboard",
                "x": 220,
                "y": 80,
                "width": 600,
                "height": 80,
                "style": "text-center text-5xl font-bold text-white"
            },

            {
                "id": "2",
                "type": "text",
                "content": "Analytics Charts & Data Tables",
                "x": 220,
                "y": 170,
                "width": 600,
                "height": 60,
                "style": "text-center text-2xl text-blue-400"
            },

            {
                "id": "3",
                "type": "button",
                "content": "View Reports",
                "x": 380,
                "y": 280,
                "width": 220,
                "height": 60,
                "style": "bg-blue-600 text-white rounded-xl px-6 py-3"
            }
        ]

    # Portfolio
    elif "portfolio" in prompt:

        elements = [
            {
                "id": "1",
                "type": "text",
                "content": "Welcome To My Portfolio",
                "x": 220,
                "y": 100,
                "width": 600,
                "height": 100,
                "style": "text-center text-5xl font-bold text-white"
            },

            {
                "id": "2",
                "type": "button",
                "content": "Contact Me",
                "x": 380,
                "y": 260,
                "width": 220,
                "height": 60,
                "style": "bg-purple-600 text-white rounded-xl px-6 py-3"
            }
        ]

    # Default
    else:

        elements = [
            {
                "id": "1",
                "type": "text",
                "content": body.prompt,
                "x": 220,
                "y": 120,
                "width": 700,
                "height": 100,
                "style": "text-center text-4xl font-bold text-white"
            },
            {
                "id": "2",
                "type": "button",
                "content": "contact Me",
                "x": 420,
                "y": 260,
                "width": 220,
                "height": 70,
                "style": "bg-blue-600 text-white rounded-xl text-lg font-bold shadow-lg hover:bg-blue-700"
            }
        ]
            

    # -----------------------------
    # RESPONSE
    # -----------------------------
    return JSONResponse(
        status_code=200,
        content={
            "message": "Design generated successfully",

            "blueprint": {
                "title": body.prompt,
                "description": "AI generated UI"
            },

            "elements": elements,

            "user": payload
        }
    )