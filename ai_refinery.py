import os
import json
import logging
from dotenv import load_dotenv
import google.generativeai as genai
from pydantic import ValidationError
from google.api_core import exceptions
from models import RefinedPrompt

# 1. Setup Logging (Essential for Bug Handling in 25 LPA roles)
logging.basicConfig(level=logging.INFO, format='%(asctime)s - %(levelname)s - %(message)s')
logger = logging.getLogger(__name__)

load_dotenv()
genai.configure(api_key=os.getenv("GEMINI_API_KEY"))

# Use System Instructions for "Better & Different" results
model = genai.GenerativeModel(
    model_name='gemini-1.5-flash',
    system_instruction="You are a Senior Web Architect. Your goal is to turn vague user ideas into precise, technical JSON specs for frontend development. Think about accessibility, Tailwind efficiency, and modern UI trends."
)

async def refine_user_prompt_agentic(user_input: str, retry_count: int = 2):
    """
    Advanced Refinement with Error Catching and Self-Correction Loop.
    """
    current_prompt = f"User Idea: {user_input}\nReturn ONLY JSON matching: {RefinedPrompt.model_json_schema()}"
    
    for attempt in range(retry_count + 1):
        try:
            logger.info(f"Refinement Attempt {attempt + 1} for: {user_input[:20]}...")
            response = model.generate_content(current_prompt)
            
            # Step 3: Detecting & Catching JSON Errors
            json_text = response.text.strip().replace("```json", "").replace("```", "")
            refined_dict = json.loads(json_text)
            
            # Step 4: Handling Bugs (Validation)
            final_spec = RefinedPrompt(**refined_dict)
            return final_spec.model_dump()

        except json.JSONDecodeError as e:
            logger.warning(f"Bug Detected: Invalid JSON format. Error: {e}")
            current_prompt += f"\nERROR: Your last output was not valid JSON. Error: {str(e)}. Fix it."
            
        except ValidationError as e:
            logger.warning(f"Bug Detected: Data doesn't match Rule Book. Error: {e}")
            current_prompt += f"\nERROR: Your JSON was valid, but missing fields or wrong types. {str(e)}. Fix it."

        except exceptions.GoogleAPICallError as e:
            logger.error(f"Critical API Error: {e}")
            return {"status": "error", "message": "Gemini API is down or overloaded."}

    return {"status": "error", "message": "Failed to refine after multiple retries."}

# Step 1: Real-time Terminal Loop for Testing
async def main_loop():
    print("--- 🌐 IntelAICanvas Prompt Hub ---")
    while True:
        user_input = input("\n[User] What do you want to build? (or 'exit'): ")
        if user_input.lower() == 'exit': break
        
        result = await refine_user_prompt_agentic(user_input)
        print(f"\n[AI Refined Output]:\n{json.dumps(result, indent=2)}")

if __name__ == "__main__":
    import asyncio
    asyncio.run(main_loop())