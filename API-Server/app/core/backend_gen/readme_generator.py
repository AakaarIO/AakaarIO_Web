# app/core/backend_gen/readme_generator.py
# Purpose: After generating backend files, make one small
#          extra Gemini call to generate a README.md for the project.

from app.core.frontend_gen.gemini_client import call_gemini
from app.utils.prompt_safety import BOUNDARY_INSTRUCTION, safe_user_block


def build_readme_prompt(description: str, niche: str, filenames: list) -> str:
    """
    Builds a prompt asking Gemini to write a README.md
    for the generated backend project.
    """
    file_list = "\n".join(f"- {f}" for f in filenames)

    return f"""Write a professional README.md for a Node.js/TypeScript backend project.

{BOUNDARY_INSTRUCTION}

PROJECT DESCRIPTION:
{safe_user_block(description)}
PROJECT TYPE: {niche}

GENERATED FILES:
{file_list}

The README must include these sections in this exact order:
1. Project title and one line description
2. Tech Stack (Express.js, TypeScript, Prisma, PostgreSQL, JWT)
3. Prerequisites (Node.js 18+, PostgreSQL, npm)
4. Getting Started with these steps:
   - Clone the repo
   - npm install
   - Copy .env.example to .env and fill in values
   - npx prisma migrate dev
   - npm run dev
5. Environment Variables table showing variable name and description
6. API Endpoints table showing Method, Endpoint, Description, Auth Required
   (list all the main endpoints based on the generated files)
7. Project Structure showing the folder layout
8. Available Scripts (npm run dev, npm run build, npm start)

RULES:
- Write in clean markdown format
- Be specific to this project not generic
- Include realistic example values in environment variables
- List actual endpoints based on the route files provided
- Keep it concise but complete
- Do not include any explanation outside the README content

Write the README now:"""


async def generate_readme(
    description: str,
    niche: str,
    filenames: list
) -> str:
    """
    Calls Gemini to generate a README.md for the project.

    Returns:
        README content as a string, or empty string if generation fails.
    """
    try:
        prompt = build_readme_prompt(description, niche, filenames)
        readme_content = await call_gemini(prompt)

        # Clean up any markdown fences if Gemini wraps in ```markdown
        clean = readme_content.strip()
        if clean.startswith("```"):
            lines = clean.split("\n")
            # Remove first and last fence lines
            clean = "\n".join(lines[1:-1] if lines[-1] == "```" else lines[1:])

        return clean.strip()

    except Exception as e:
        print(f"[readme_generator] Failed to generate README: {e}")
        return ""