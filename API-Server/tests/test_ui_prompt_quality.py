"""UI prompt quality — craft rules reach every niche, and niche text no longer fights the design system.

Run: python3 tests/test_ui_prompt_quality.py
"""
import sys
sys.path.insert(0, ".")

from app.core.frontend_gen.design_guide_reader import VALID_NICHES, read_section
from app.core.frontend_gen.prompt_builder import build_prompt

fails = 0

def check(label, cond, detail=""):
    global fails
    print(("OK   " if cond else "FAIL ") + label + ("" if cond else f"  <- {detail}"))
    fails += not cond

CRAFT = (
    "IMPECCABLE CRAFT",
    "Mobile first",
    "same vertical padding",
    "four roles",
    "grid-cols-1",
    "Lorem ipsum",
    "Rule 14:",
)
# Colours the old niche blurbs pushed, which fought Apple and xAI.
OLD_CONFLICTS = ("#3B82F6", "#F97316", "#1E293B", "#8B5CF6", "#0F172A", "gradient text", "Inter font")

print("== niche sections are structure, not a second palette ==")
for niche in VALID_NICHES:
    body = read_section(niche)
    problems = []
    if "Regions, in order" not in body:
        problems.append("no region list")
    if "small screens" not in body:
        problems.append("no responsive behaviour")
    leaked = [c for c in OLD_CONFLICTS if c in body]
    if leaked:
        problems.append(f"old style conflict {leaked}")
    if "#" in body:
        problems.append("hex colour still in niche text")
    check(niche, not problems, "; ".join(problems))

print("\n== every theme receives impeccable craft beside the brand system ==")
for niche in VALID_NICHES:
    section = read_section(niche)
    for theme in ("light", "dark"):
        prompt = build_prompt("a neighbourhood bakery that sells sourdough", niche, section, theme)
        missing = [m for m in CRAFT if m not in prompt]
        craft = prompt.split("=== IMPECCABLE CRAFT ===")[1].split("=== END IMPECCABLE CRAFT ===")[0]
        brand = "Apple" if theme == "light" else "xAI"
        problems = []
        if missing:
            problems.append(f"missing {missing}")
        if brand not in prompt.split("=== IMPECCABLE CRAFT ===")[0]:
            problems.append("brand system not before craft")
        if niche not in prompt.split("=== END IMPECCABLE CRAFT ===")[1]:
            problems.append("niche not after craft")
        # Craft text is shared, so it must not carry either brand's signature tokens.
        for token in ("#0066cc", "#0a0a0a", "SF Pro", "Geist Mono", "17px", "-2.4px"):
            if token in craft:
                problems.append(f"craft contains {token}")
        check(f"{niche:22} {theme:5}", not problems, "; ".join(problems))

print(f"\nfailures: {fails}")
raise SystemExit(1 if fails else 0)
