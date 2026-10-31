"""BP-T09 — Blueprint pipeline integration test across 10 system types."""
import os
os.environ.setdefault("ENVIRONMENT", "test")
import asyncio, sys, time
sys.path.insert(0, ".")

from tests._fake_llm import install
install()

from app.agents.blueprint.agent import run_blueprint_agent
from app.agents.blueprint.schemas import PlanConstraints, RelationshipError
from app.agents.blueprint.intent_classifier import clear_cache

CASES = [
    ("CRM",            "A CRM to manage customers, contacts and deals"),
    ("E-commerce",     "An online store with products, a cart and checkout"),
    ("Booking",        "A booking system for salon appointments with time slots"),
    ("Inventory",      "Inventory management for a warehouse with stock levels"),
    ("Logistics",      "Track shipments and delivery vehicles across routes"),
    ("SaaS dashboard", "A SaaS analytics dashboard with metrics and charts"),
    ("Form portal",    "A multi-step grant application form portal"),
    ("Social",         "A social platform with profiles, posts and follows"),
    ("Marketplace",    "Airbnb for parking spots with listings and payments"),
    ("LMS",            "A learning platform with courses, lessons and enrolments"),
]


async def main() -> int:
    clear_cache()
    plan = PlanConstraints()
    passed = failed = 0
    latencies: list[float] = []
    print(f"{'case':16} {'type':16} {'ent':>4} {'rel':>4} {'ep':>4} {'tbl':>4} {'pg':>4}  result")
    print("-" * 76)

    for label, requirement in CASES:
        t0 = time.perf_counter()
        try:
            bp, _ = await run_blueprint_agent(requirement, persist=False, plan_config=plan)
            latencies.append(time.perf_counter() - t0)

            problems = []
            if len(bp.entities) < 3:      problems.append(f"entities={len(bp.entities)}<3")
            if len(bp.api_endpoints) < 8: problems.append(f"endpoints={len(bp.api_endpoints)}<8")
            if len(bp.db_tables) < 3:     problems.append(f"tables={len(bp.db_tables)}<3")
            if not bp.auth_model.roles:   problems.append("no roles")

            # every FK must resolve to a real table
            names = set(bp.table_names)
            for t in bp.db_tables:
                for c in t.columns:
                    if c.is_foreign_key and c.references not in names:
                        problems.append(f"dangling FK {t.name}.{c.name}->{c.references}")

            # every page endpoint key must exist in api_endpoints
            keys = {f"{e.method} {e.path}" for e in bp.api_endpoints}
            for pg in bp.pages:
                for k in pg.endpoints:
                    if k not in keys:
                        problems.append(f"page {pg.name} -> unknown endpoint {k}")

            # the 4 auth routes must always be present
            for required in ("POST /api/v1/auth/login", "POST /api/v1/auth/register",
                             "POST /api/v1/auth/refresh", "POST /api/v1/auth/logout"):
                if required not in keys:
                    problems.append(f"missing {required}")

            status = "PASS" if not problems else "FAIL " + "; ".join(problems)
            passed += not problems
            failed += bool(problems)
            print(f"{label:16} {bp.system_type.value:16} {len(bp.entities):>4} "
                  f"{len(bp.relationships):>4} {len(bp.api_endpoints):>4} "
                  f"{len(bp.db_tables):>4} {len(bp.pages):>4}  {status}")
        except Exception as e:
            failed += 1
            print(f"{label:16} {'-':16} {'-':>4} {'-':>4} {'-':>4} {'-':>4} {'-':>4}  "
                  f"ERROR {type(e).__name__}: {e}")

    print("-" * 76)
    p95 = sorted(latencies)[int(len(latencies) * 0.95) - 1] if latencies else 0
    print(f"first-pass: {passed}/{len(CASES)}   p95 latency (stubbed LLM): {p95*1000:.1f}ms")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
