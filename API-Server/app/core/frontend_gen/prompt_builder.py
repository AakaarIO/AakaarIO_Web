# app/core/frontend_gen/prompt_builder.py
# Purpose: Assemble the full prompt string sent to Gemini.
#          Good prompts = good JSX output. Every rule here exists for a reason.
#
# Prompt layout (order matters — the model weights earlier blocks more heavily):
#   1. STRICT OUTPUT RULES   — the JSX contract the sandbox iframe requires
#   2. THEME DESIGN SYSTEM   — Apple (light) or xAI (dark); see design_systems/
#   3. NICHE GUIDELINES      — the matching section of design-guide.md
#   4. USER REQUEST          — sanitised, boundary-wrapped user text

from app.utils.prompt_safety import safe_user_block, BOUNDARY_INSTRUCTION
from .design_system_reader import normalize_theme, read_design_system


def build_prompt(
    description: str,
    niche: str,
    design_section: str,
    theme: str | None = "light",
    *,
    user_id: str | None = None,
) -> str:
    """
    Combine four inputs into one structured prompt:
      - description:    what the user typed  ("a login form with email and password")
      - niche:          which category       ("SaaS Dashboard")
      - design_section: the matching text from design-guide.md
      - theme:          "light" (Apple rules) or "dark" (xAI rules)

    Returns a single string ready to send to Gemini.
    """
    resolved_theme = normalize_theme(theme)
    design_system = read_design_system(resolved_theme)
    is_light = resolved_theme == "light"
    brand = "Apple" if is_light else "xAI"

    # Examples must come from the ACTIVE system — quoting the other brand's
    # tokens here would contradict the design system block below.
    token_examples = (
        "bg-[#0066cc], text-[#1d1d1f], text-[17px], tracking-[-0.374px], rounded-[18px]"
        if is_light else
        "bg-[#0a0a0a], text-white, text-[48px], tracking-[-1.2px], rounded-full"
    )
    root_example = (
        'bg-[#ffffff] text-[#1d1d1f]' if is_light else 'bg-[#0a0a0a] text-white'
    )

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
Rule 11: Follow the {brand} design system below EXACTLY — the exact hex values, the exact
         font sizes, the exact radii. Use Tailwind arbitrary-value syntax to hit them
         precisely: {token_examples}.
Rule 12: The root element must set the theme background and text colour explicitly
         (e.g. className="{root_example} ..."), so the component renders correctly
         on its own inside the preview iframe.
Rule 13: PRECEDENCE — the design system defines ALL colour, typography, radius and
         spacing. The niche guidelines below contribute LAYOUT AND STRUCTURE ONLY
         (which sections exist, what each contains, how they are arranged).
         Where the niche guidelines name a specific colour, font or radius,
         IGNORE it and use the design system's equivalent token instead.
=== END RULES ===

=== {brand.upper()} DESIGN SYSTEM — {resolved_theme.upper()} THEME ===
This is the brand language. It overrides any generic styling instinct you have.
Obey its "Do Not" section strictly.

{design_system}
=== END DESIGN SYSTEM ===

=== LAYOUT GUIDELINES FOR NICHE: {niche} ===
STRUCTURE ONLY. Take the sections, their contents and their arrangement from
this block. Take NONE of its colours, fonts, radii or shadows — those come from
the {brand} design system above, which wins every conflict.

{design_section}
=== END LAYOUT GUIDELINES ===

{BOUNDARY_INSTRUCTION}

=== USER REQUEST ===
{safe_user_block(description, user_id)}
=== END REQUEST ===

Generate the component:"""
