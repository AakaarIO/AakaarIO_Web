"""
Live smoke test against the real Gemini API. Requires a GEMINI_API_KEY in .env.

    cp .env.example .env    # add your key
    python3 tests/live_check.py

Makes ~6 real API calls.
"""
import asyncio, os, sys, time
sys.path.insert(0, ".")

from dotenv import load_dotenv
load_dotenv(".env")

if not os.getenv("GEMINI_API_KEY"):
    print("GEMINI_API_KEY is not set — put it in API-Server/.env first.")
    raise SystemExit(2)

from app.core.frontend_gen.design_guide_reader import read_section
from app.core.frontend_gen.prompt_builder import build_prompt
from app.core.frontend_gen.code_parser import parse_gemini_response
from app.core.frontend_gen.gemini_client import call_gemini
from app.core.backend_gen.backend_guide_reader import read_section as backend_section
from app.core.backend_gen.backend_prompt_builder import build_backend_prompt
from app.core.backend_gen.backend_code_parser import parse_backend_files
from app.agents.blueprint.agent import run_blueprint_agent
from app.core.llm.provider import cost_tracker

REQUIREMENT = "A CRM to manage customers, contacts and deals with user login"


async def timed(label, coro):
    t0 = time.perf_counter()
    try:
        result = await coro
        print(f"  {label:26} OK    {time.perf_counter()-t0:5.1f}s")
        return result
    except Exception as e:
        print(f"  {label:26} FAIL  {time.perf_counter()-t0:5.1f}s  {type(e).__name__}: {str(e)[:90]}")
        return None


async def main() -> int:
    failures = 0
    print("\n[1] Blueprint Agent (Agent 1)")
    bp = await timed("blueprint", run_blueprint_agent(REQUIREMENT, persist=False))
    if bp:
        blueprint, _ = bp
        print(f"     type={blueprint.system_type.value} entities={len(blueprint.entities)} "
              f"tables={len(blueprint.db_tables)} endpoints={len(blueprint.api_endpoints)}")
        from app.agents.boss.blueprint_checks import run_blueprint_checks
        for c in run_blueprint_checks(blueprint, REQUIREMENT):
            print(f"     {c.check_name:16} {c.status:4} ({c.severity})")
    else:
        failures += 1

    print("\n[2] Frontend Agent (Agent 3) — both themes")
    for theme in ("light", "dark"):
        prompt = build_prompt("a stats dashboard with a data table", "SaaS Dashboard",
                              read_section("SaaS Dashboard"), theme)
        raw = await timed(f"frontend/{theme}", call_gemini(prompt))
        if raw:
            code, valid = parse_gemini_response(raw)
            marker = "#0066cc" if theme == "light" else "#0a0a0a"
            print(f"     valid_jsx={valid} chars={len(code)} brand_token_present={marker in code}")
            failures += (not valid)
        else:
            failures += 1

    print("\n[3] Backend Agent (Agent 2)")
    prompt = build_backend_prompt(description=REQUIREMENT, niche="REST CRUD API",
                                  guide_section=backend_section("REST CRUD API"))
    raw = await timed("backend", call_gemini(prompt))
    if raw:
        files = parse_backend_files(raw)
        print(f"     files={len(files)}: {', '.join(f['filename'] for f in files[:6])}")
        failures += (len(files) < 2)
    else:
        failures += 1

    print(f"\ntoken usage: {cost_tracker.totals()}")
    print(f"failures: {failures}")
    return 1 if failures else 0


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
