# app/core/frontend_gen/prompt_builder.py
# Purpose: Assemble the full prompt string that gets sent to Gemini.
#          Good prompts = good JSX output. Every rule here exists for a reason.

def build_prompt(description: str, niche: str, design_section: str) -> str:
    """
    Combines three inputs into one carefully structured prompt:
      - description:    what the user typed  ("a login form with email and password")
      - niche:          which category       ("SaaS Dashboard")
      - design_section: the matching text from design-guide.md

    Returns a single string ready to send to Gemini.
    """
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
=== END RULES ===

=== DESIGN GUIDELINES FOR NICHE: {niche} ===
{design_section}
=== END DESIGN GUIDELINES ===

=== USER REQUEST ===
{description}
=== END REQUEST ===

Generate the component:"""