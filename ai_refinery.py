import os
from dotenv import load_dotenv
import google.generativeai as genai
import json
from models import RefinedPrompt

load_dotenv()
api_key = os.getenv("GEMINI_API_KEY")


genai.configure(api_key=api_key)
model = genai.GenerativeModel('gemini-1.5-flash')

async def refine_user_prompt(user_input: str):
   
    master_prompt = f"""
    You are an expert Web Architect. Refine the user's prompt into a 
    technical specification for a web component.
    
    User Idea: {user_input}
    
    Return the data ONLY in this JSON format:
    {RefinedPrompt.model_json_schema()}
    """

    try:
        
        response = model.generate_content(master_prompt)
        
        
        json_data = response.text.strip().replace("```json", "").replace("```", "")
        refined_spec = json.loads(json_data)
        
        
        final_spec = RefinedPrompt(**refined_spec)
        
        return {
            "status": "Ready to Generate",
            "refined_data": final_spec.model_dump() # Data is inside this variable
        }
        
    except Exception as e:
        return {"status": "Error", "message": str(e)}


if __name__ == "__main__":
    import asyncio
    sample = "A modern dark-mode navigation bar for a crypto app"
    result = asyncio.run(refine_user_prompt(sample))
    print(result)