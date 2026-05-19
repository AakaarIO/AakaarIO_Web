import asyncio
import sys
sys.path.append(".")

from dotenv import load_dotenv
from pathlib import Path
from os.path import join
load_dotenv(join(Path("."), '.env'))

from app.agents.blueprint_agent import create_blueprint

async def test():
    print("Testing Blueprint Agent...")
    print("-" * 40)
    
    # Test with a simple prompt
    result = await create_blueprint("Build me a simple todo list app")
    
    print("BLUEPRINT OUTPUT:")
    for key, value in result.items():
        print(f"  {key}: {value}")

asyncio.run(test())


