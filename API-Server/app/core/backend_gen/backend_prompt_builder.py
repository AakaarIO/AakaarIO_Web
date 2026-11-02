# app/core/backend_gen/backend_prompt_builder.py
# Purpose: Builds the Gemini prompt for backend generation.
# Enhancement: Now injects backend-standards.md for consistent output.

from pathlib import Path
from app.utils.prompt_safety import BOUNDARY_INSTRUCTION, safe_user_block

# Path to the standards file — sits in the same folder as this file
STANDARDS_PATH = Path(__file__).parent / "backend-standards.md"

def load_standards() -> str:
    """Reads backend-standards.md and returns its content."""
    try:
        return STANDARDS_PATH.read_text(encoding="utf-8")
    except Exception:
        return ""  # if file missing, continue without it

def build_backend_prompt(description: str, niche: str, guide_section: str) -> str:
    """
    Builds the full Gemini prompt asking for multiple TypeScript files.

    Now injects backend-standards.md so Gemini follows our exact
    coding standards every time — consistent response format,
    TypeScript types, error handling, folder structure.

    Input:
        description  - what the user wants e.g. "A task manager with auth"
        niche        - e.g. "REST CRUD API"
        guide_section - the matching section from backend-guide.md

    Output:
        A string prompt ready to send to Gemini
    """
    standards = load_standards()

    return f"""You are a senior Node.js/TypeScript backend engineer.
Generate a complete, production-ready Express + Prisma backend
based on the user request below.

=== STRICT OUTPUT RULES ===
Rule 1: Return ONLY code files. No explanation text before, between, or after files.
Rule 2: Each file MUST start with a comment on line 1 in this exact format:
        // FILE: src/routes/tasks.ts
Rule 3: Each file MUST be wrapped in a ```typescript code block.
Rule 4: Separate each file with exactly this line on its own:
        ---FILE_SEPARATOR---
Rule 5: Use Express.js for routing, Prisma ORM for database, TypeScript throughout.
Rule 6: Include proper TypeScript types — no 'any' types.
Rule 7: Follow C-S-R architecture:
        Controllers (HTTP only), Services (business logic), Repositories (Prisma only).
Rule 8: JWT auth from process.env.JWT_SECRET — never hardcode secrets.
Rule 9: Every async function must have try/catch with proper error handling.
Rule 10: Always generate these files minimum:
         at least one route file, one controller, one service, one Prisma schema file.
=== END RULES ===

=== CODING STANDARDS — FOLLOW THESE EXACTLY ===
{standards}
=== END CODING STANDARDS ===

=== BACKEND NICHE GUIDELINES: {niche} ===
{guide_section}
=== END GUIDELINES ===

{BOUNDARY_INSTRUCTION}

=== USER REQUEST ===
{safe_user_block(description)}
=== END REQUEST ===

Generate all backend files now:"""