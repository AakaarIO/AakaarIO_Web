import asyncio
import sys
sys.path.append(".")

from dotenv import load_dotenv
from pathlib import Path
from os.path import join
load_dotenv(join(Path("."), '.env'))

from app.agents.backend_agent import run_backend_agent

async def test():
    # Fake blueprint — same format Blueprint Agent produces
    blueprint = {
        "app_name": "Todo App",
        "description": "A simple todo list app",
        "database_tables": ["tasks"],
        "api_endpoints": [
            "POST /tasks",
            "GET /tasks",
            "DELETE /tasks/{id}"
        ],
        "frontend_pages": ["Task List"],
        "features": ["Add tasks", "View tasks", "Delete tasks"]
    }

    print("Testing Backend Agent...")
    print("-" * 40)

    result = await run_backend_agent(blueprint)

    print(f"\nStatus: {result['status']}")
    print(f"Files generated: {list(result.get('files', {}).keys())}")
    print(f"Instructions: {result.get('instructions')}")
    print("\n--- main.py preview (first 20 lines) ---")

    main_code = result.get("files", {}).get("main.py", "No code generated")
    lines = main_code.split("\n")[:20]
    for line in lines:
        print(line)

asyncio.run(test())