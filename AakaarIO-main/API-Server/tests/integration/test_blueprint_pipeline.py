# tests/integration/test_blueprint_pipeline.py
# BP-T09 — Integration Tests for Blueprint Agent Pipeline
# Tests the full pipeline end to end with 3 different inputs.
# All 3 must pass for BP-T09 to be complete.

import asyncio
import logging
import json
logging.basicConfig(level=logging.WARNING)  # quiet output during tests

from agents.blueprint.blueprint_builder import build_blueprint
from agents.blueprint.blueprint_checks import run_all_checks, BlueprintCheckError
from models.blueprint import SystemType


async def run_test(name: str, description: str, expected_system_type: str) -> bool:
    """Runs one integration test. Returns True if passed."""
    print(f"\n{'='*50}")
    print(f"TEST: {name}")
    print(f"Input: '{description}'")
    print(f"Expected system type: {expected_system_type}")
    print(f"{'='*50}")

    try:
        # Step 1 — Build blueprint
        blueprint = await build_blueprint(description)

        # Step 2 — Verify system type
        actual_type = blueprint.system_type
        if hasattr(actual_type, 'value'):
            actual_type = actual_type.value
        type_match = actual_type == expected_system_type
        print(f"System type: {actual_type} — {'✅ MATCH' if type_match else '❌ MISMATCH'}")

        # Step 3 — Verify minimum requirements
        checks = [
            (len(blueprint.entities) >= 2, f"entities >= 2 (got {len(blueprint.entities)})"),
            (len(blueprint.relationships) >= 1, f"relationships >= 1 (got {len(blueprint.relationships)})"),
            (len(blueprint.api_endpoints.endpoints) >= 10, f"endpoints >= 10 (got {len(blueprint.api_endpoints.endpoints)})"),
            (len(blueprint.db_tables) >= 2, f"db_tables >= 2 (got {len(blueprint.db_tables)})"),
            (len(blueprint.pages) >= 3, f"pages >= 3 (got {len(blueprint.pages)})"),
            (blueprint.blueprint_id is not None, "blueprint_id exists"),
            (blueprint.confidence > 0.5, f"confidence > 0.5 (got {blueprint.confidence:.2f})"),
        ]

        all_passed = True
        for passed, label in checks:
            status = "✅" if passed else "❌"
            print(f"  {status} {label}")
            if not passed:
                all_passed = False

        # Step 4 — Run quality checks
        try:
            results = run_all_checks(blueprint)
            blocking_failures = [r for r in results if not r.passed and r.blocking]
            if blocking_failures:
                print(f"  ❌ Quality checks failed: {[r.message for r in blocking_failures]}")
                all_passed = False
            else:
                non_blocking = [r for r in results if not r.passed]
                print(f"  ✅ Quality checks: {len(results) - len(non_blocking)}/{len(results)} passed (non-blocking warnings ok)")
        except BlueprintCheckError as e:
            print(f"  ❌ Blueprint check error: {e}")
            all_passed = False

        # Step 5 — Verify JSON serializable
        try:
            json_str = blueprint.model_dump_json()
            parsed = json.loads(json_str)
            print(f"  ✅ JSON serialization: OK ({len(json_str)} chars)")
        except Exception as e:
            print(f"  ❌ JSON serialization failed: {e}")
            all_passed = False

        status = "✅ PASSED" if all_passed else "❌ FAILED"
        print(f"\nResult: {status}")
        return all_passed

    except Exception as e:
        print(f"❌ EXCEPTION: {e}")
        return False


async def main():
    print("\n🔷 Blueprint Agent Integration Tests (BP-T09)")
    print("=" * 50)

    tests = [
        (
            "CRM System",
            "Build me a CRM with customers contacts and deals",
            "CRUD_APP"
        ),
        (
            "E-commerce Platform",
            "An online store with products categories cart and orders",
            "E_COMMERCE"
        ),
        (
            "Booking System",
            "A doctor appointment booking system with patients doctors and slots",
            "BOOKING_SYSTEM"
        ),
    ]

    results = []
    for name, description, expected_type in tests:
        passed = await run_test(name, description, expected_type)
        results.append((name, passed))

    # Final summary
    print(f"\n{'='*50}")
    print("FINAL RESULTS")
    print(f"{'='*50}")
    passed_count = sum(1 for _, p in results if p)
    for name, passed in results:
        status = "✅ PASS" if passed else "❌ FAIL"
        print(f"  {status} — {name}")
    print(f"\nTotal: {passed_count}/{len(tests)} tests passed")

    if passed_count == len(tests):
        print("\n🎉 ALL INTEGRATION TESTS PASSED — BP-T09 COMPLETE")
    else:
        print(f"\n⚠️  {len(tests) - passed_count} test(s) failed")


asyncio.run(main())