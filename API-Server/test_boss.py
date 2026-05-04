import asyncio
import sys
sys.path.append(".")

from dotenv import load_dotenv
from pathlib import Path
from os.path import join
load_dotenv(join(Path("."), '.env'))

from app.agents.boss_agent import run_pipeline

async def test():
    result = await run_pipeline("Build me a simple todo list app")
    
    print("\n--- FINAL RESULT ---")
    print(f"App name: {result['blueprint']['app_name']}")
    print(f"Blueprint: {result['pipeline_status']['blueprint']}")
    print(f"Backend:   {result['pipeline_status']['backend']}")
    print(f"Frontend:  {result['pipeline_status']['frontend']}")
    print(f"Deploy:    {result['pipeline_status']['deploy']}")
    print(f"Live URL:  {result['deploy']['url']}")

asyncio.run(test())