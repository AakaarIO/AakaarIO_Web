"""Compare a generated landing page before and after the craft-prompt change.

Uses the real Gemini API. Requires GEMINI_API_KEY in API-Server/.env.
The "before" prompt is the previous template and the previous Landing Page
blurb, frozen here so the comparison stays honest after the files changed.

    python3 tests/test_ui_generation_compare.py
"""
import asyncio
import os
import re
import sys

sys.path.insert(0, ".")

from dotenv import load_dotenv
load_dotenv(".env")

if not os.getenv("GEMINI_API_KEY") or "YOUR" in os.getenv("GEMINI_API_KEY", ""):
    print("GEMINI_API_KEY is not set — skipping live generation compare.")
    raise SystemExit(2)

from app.core.frontend_gen.code_parser import parse_gemini_response
from app.core.frontend_gen.design_guide_reader import read_section
from app.core.frontend_gen.design_system_reader import read_design_system
from app.core.llm.provider import ModelTier, llm
from app.core.frontend_gen.prompt_builder import build_prompt
from app.utils.prompt_safety import BOUNDARY_INSTRUCTION, safe_user_block

BRIEF = "A landing page for a neighbourhood bakery that sells sourdough and pastries"
NICHE = "Landing Page"

# Frozen previous niche blurb (design-guide.md before this change).
OLD_SECTION = (
    "Build a full marketing landing page with stacked full-width sections. "
    "Start with a hero section at 100vh height with a gradient background, a large "
    "centred headline at 56px with gradient text effect, a subheading, and two CTA "
    "buttons side by side. Add a top navbar with logo on the left, navigation links "
    "in the centre, and a CTA button on the right. Below the hero, add a features "
    "section with three icon cards in a row, each with an icon, heading, and "
    "description. Follow with a social proof section showing company logo placeholders "
    "in a horizontal row. Add a pricing section with three tier cards where the middle "
    "tier is visually highlighted with a border and badge. End with a CTA banner "
    "section and a footer with links. Reference Stripe.com, Linear.app, and Vercel.com "
    "for clean minimal style."
)


def build_legacy_prompt(description: str, niche: str, design_section: str) -> str:
    """The prompt template as it was before the Impeccable craft block."""
    design_system = read_design_system("light")
    return f"""You are a production-grade frontend UI code generator.
Generate a single React functional component based on the user request below.

=== STRICT OUTPUT RULES ===
Rule 1: Return ONLY the component code. No explanation. No intro text. No comments outside the code.
Rule 2: Wrap the entire code in a single ```jsx code block. Nothing outside it.
Rule 3: Do NOT write any import statements. React, ReactDOM, useState, useEffect are all available globally.
Rule 4: Do NOT write 'export default'. Just the function declaration.
Rule 5: The component MUST be named exactly: GeneratedComponent
Rule 6: Use ONLY Tailwind CSS classes for all styling. Tailwind CDN is loaded in the environment.
Rule 7: Use React.useState() and React.useEffect() — not destructured. They are global.
Rule 8: All data must be hardcoded static variables inside the component. No fetch(), no API calls.
Rule 9: Make it production-quality and visually polished. Not a wireframe.
Rule 10: Use 'className' not 'class' for all HTML attributes. This is JSX not HTML.
Rule 11: Follow the Apple design system below EXACTLY — the exact hex values, the exact
         font sizes, the exact radii. Use Tailwind arbitrary-value syntax to hit them
         precisely: bg-[#0066cc], text-[#1d1d1f], text-[17px], tracking-[-0.374px], rounded-[18px].
Rule 12: The root element must set the theme background and text colour explicitly
         (e.g. className="bg-[#ffffff] text-[#1d1d1f] ..."), so the component renders correctly
         on its own inside the preview iframe.
Rule 13: PRECEDENCE — the design system defines ALL colour, typography, radius and
         spacing. The niche guidelines below contribute LAYOUT AND STRUCTURE ONLY
         (which sections exist, what each contains, how they are arranged).
         Where the niche guidelines name a specific colour, font or radius,
         IGNORE it and use the design system's equivalent token instead.
=== END RULES ===

=== APPLE DESIGN SYSTEM — LIGHT THEME ===
This is the brand language. It overrides any generic styling instinct you have.
Obey its "Do Not" section strictly.

{design_system}
=== END DESIGN SYSTEM ===

=== LAYOUT GUIDELINES FOR NICHE: {niche} ===
STRUCTURE ONLY. Take the sections, their contents and their arrangement from
this block. Take NONE of its colours, fonts, radii or shadows — those come from
the Apple design system above, which wins every conflict.

{design_section}
=== END LAYOUT GUIDELINES ===

{BOUNDARY_INSTRUCTION}

=== USER REQUEST ===
{safe_user_block(description)}
=== END REQUEST ===

Generate the component:"""


def score_page(code: str) -> tuple[int, dict]:
    """Higher means a more consistent, responsive, on-brand page."""
    text = code or ""
    low = text.lower()
    points = {
        "small_breakpoint": 1 if "sm:" in text else 0,
        "medium_breakpoint": 2 if "md:" in text else 0,
        "large_breakpoint": 2 if "lg:" in text else 0,
        "mobile_grid": 2 if "grid-cols-1" in text else 0,
        "apple_accent": 2 if "#0066cc" in text else 0,
        "apple_ink": 1 if "#1d1d1f" in text else 0,
        "regions": min(3, len(re.findall(r"<section|<header|<footer", low))),
        "no_lorem": 2 if "lorem" not in low and "your tagline" not in low else 0,
        "no_gradient_text": 2 if "bg-clip-text" not in text and "gradient" not in low else 0,
        "bakery_copy": 2 if any(w in low for w in ("sourdough", "bread", "pastry", "loaf", "bake")) else 0,
    }
    return sum(points.values()), points


async def generate(label: str, prompt: str) -> str:
    response = await llm.complete(
        prompt, tier=ModelTier.MID, temperature=0.2, agent=f"ui_compare.{label}",
    )
    code, valid = parse_gemini_response(response.text)
    print(f"  {label:8} valid={valid} chars={len(code)}")
    return code if valid else ""


async def main() -> int:
    new_prompt = build_prompt(BRIEF, NICHE, read_section(NICHE), "light")
    old_prompt = build_legacy_prompt(BRIEF, NICHE, OLD_SECTION)
    print("Generating the same bakery landing page with the previous prompt, then the updated one.")
    old_code = await generate("before", old_prompt)
    new_code = await generate("after", new_prompt)
    old_total, old_parts = score_page(old_code)
    new_total, new_parts = score_page(new_code)
    print(f"  before {old_total:2}  {old_parts}")
    print(f"  after  {new_total:2}  {new_parts}")
    if not new_code:
        print("FAIL updated prompt did not return renderable JSX")
        return 1
    if new_total <= old_total:
        print("FAIL updated prompt did not score higher than the previous prompt")
        return 1
    if new_parts["medium_breakpoint"] < 1 or new_parts["apple_accent"] < 1 or new_parts["bakery_copy"] < 1:
        print("FAIL updated page missed responsive layout, the Apple accent, or bakery-specific copy")
        return 1
    print("PASS updated prompt produced the stronger page")
    return 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
