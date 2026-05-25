# app/core/frontend_gen/design_guide_reader.py
# Purpose: Read design-guide.md and return the section
#          that matches the requested niche name.

from pathlib import Path


GUIDE_PATH = Path(__file__).parent / "design-guide.md"

VALID_NICHES = [
    "SaaS Dashboard",
    "E-commerce Store",
    "Landing Page",
    "CRM Admin Panel",
    "Social Media App",
    "Portfolio Site",
    "Booking Scheduling",
]

def read_section(niche: str) -> str:
    """
    Opens design-guide.md, finds the ## heading that matches
    the niche name, and returns just that section's body text.

    Example:
        read_section("SaaS Dashboard")
        → "Build a professional SaaS dashboard with a dark sidebar..."
    """
    content = GUIDE_PATH.read_text(encoding="utf-8")

    sections = content.split("## ")

    for section in sections:
        if section.startswith(niche):
            lines = section.strip().splitlines()
            body = "\n".join(lines[1:]).strip()
            return body

    # Niche not found — return a safe fallback instead of crashing
    return f"Build a clean, professional UI component for: {niche}. Use Tailwind CSS."