import asyncio
from app.agents.blueprint_agent import create_blueprint

# ---- Status tracker ----
# This is like a progress report card for one job
def make_status(app_name: str) -> dict:
    return {
        "app_name": app_name,
        "blueprint": "pending",
        "backend": "pending",
        "frontend": "pending",
        "deploy": "pending",
        "errors": []
    }


# ---- Placeholder agents ----
# These don't exist yet — we'll build them later
# For now they just pretend to work

async def run_backend_agent(blueprint: dict) -> dict:
    """
    TODO: Build this properly later.
    Will take blueprint and generate FastAPI backend code.
    """
    print("  [Backend Agent] Starting...")
    await asyncio.sleep(1)  # pretend it's working
    print("  [Backend Agent] Done!")
    return {
        "status": "success",
        "message": f"Backend code generated for {blueprint.get('app_name')}",
        "files": ["main.py", "models.py", "routes.py"]  # fake for now
    }


async def run_frontend_agent(blueprint: dict) -> dict:
    """
    TODO: Build this properly later.
    Will take blueprint and generate React/Next.js frontend code.
    """
    print("  [Frontend Agent] Starting...")
    await asyncio.sleep(1)  # pretend it's working
    print("  [Frontend Agent] Done!")
    return {
        "status": "success",
        "message": f"Frontend code generated for {blueprint.get('app_name')}",
        "files": ["page.tsx", "dashboard.tsx", "login.tsx"]  # fake for now
    }


async def run_deploy_agent(blueprint: dict) -> dict:
    """
    TODO: Build this properly later.
    Will take generated code and deploy to a live URL.
    """
    print("  [Deploy Agent] Starting...")
    await asyncio.sleep(1)  # pretend it's working
    print("  [Deploy Agent] Done!")
    return {
        "status": "success",
        "message": f"App deployed!",
        "url": f"https://{blueprint.get('app_name', 'app').lower().replace(' ', '-')}.sandbox.aakaario.com"
    }


# ---- THE BOSS AGENT ----
async def run_pipeline(user_prompt: str) -> dict:
    """
    The main function. Takes a user prompt and runs the full pipeline.
    
    Step 1: Create blueprint from prompt
    Step 2: Run backend agent
    Step 3: Run frontend agent  
    Step 4: Run deploy agent
    Step 5: Return full result
    """
    
    print("\n" + "="*50)
    print(f"BOSS AGENT: Starting pipeline")
    print(f"Prompt: {user_prompt}")
    print("="*50)

    # --- Step 1: Blueprint ---
    print("\n[Step 1] Creating blueprint...")
    try:
        blueprint = await create_blueprint(user_prompt)
        print(f"  Blueprint ready for: {blueprint.get('app_name')}")
        status = make_status(blueprint.get("app_name", "Unknown App"))
        status["blueprint"] = "done"
    except Exception as e:
        print(f"  ERROR in blueprint: {e}")
        return {"status": "failed", "step": "blueprint", "error": str(e)}

    # --- Step 2: Backend ---
    print("\n[Step 2] Running Backend Agent...")
    try:
        backend_result = await run_backend_agent(blueprint)
        status["backend"] = "done"
        print(f"  Backend: {backend_result['message']}")
    except Exception as e:
        status["backend"] = "failed"
        status["errors"].append(f"Backend error: {str(e)}")
        print(f"  ERROR in backend: {e}")

    # --- Step 3: Frontend ---
    print("\n[Step 3] Running Frontend Agent...")
    try:
        frontend_result = await run_frontend_agent(blueprint)
        status["frontend"] = "done"
        print(f"  Frontend: {frontend_result['message']}")
    except Exception as e:
        status["frontend"] = "failed"
        status["errors"].append(f"Frontend error: {str(e)}")
        print(f"  ERROR in frontend: {e}")

    # --- Step 4: Deploy ---
    print("\n[Step 4] Running Deploy Agent...")
    try:
        deploy_result = await run_deploy_agent(blueprint)
        status["deploy"] = "done"
        print(f"  Deploy: {deploy_result['message']}")
        print(f"  URL: {deploy_result['url']}")
    except Exception as e:
        status["deploy"] = "failed"
        status["errors"].append(f"Deploy error: {str(e)}")
        print(f"  ERROR in deploy: {e}")

    # --- Final Report ---
    print("\n" + "="*50)
    print("BOSS AGENT: Pipeline complete!")
    print("="*50)

    return {
        "status": "success",
        "blueprint": blueprint,
        "pipeline_status": status,
        "backend": backend_result,
        "frontend": frontend_result,
        "deploy": deploy_result
    }