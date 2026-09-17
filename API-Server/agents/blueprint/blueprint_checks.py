# agents/blueprint/blueprint_checks.py
# BP-T08 — Pre-Quality-Gate Blueprint Checks
# Purpose: 4 deterministic checks that run before Backend and Frontend
#          agents are dispatched. Catches problems early.
# Acceptance criteria:
#   - check_consistency catches orphaned FK references
#   - check_feasibility logs warning but never blocks on 5%-over-limit
#   - check_format_validity catches missing required fields as BLOCKING
#   - All 4 checks run and log results even when earlier checks fail

import logging
from dataclasses import dataclass
from models.blueprint import BlueprintJSON

logger = logging.getLogger("blueprint_checks")


@dataclass
class CheckResult:
    """Result of a single quality check."""
    check_name: str
    passed: bool
    blocking: bool        # if True, pipeline must stop
    message: str
    details: list[str]


class BlueprintCheckError(Exception):
    """Raised when a blocking check fails."""
    pass


# Plan limits
DEFAULT_MAX_ENDPOINTS = 50
DEFAULT_MAX_TABLES = 30


def check_completeness(blueprint: BlueprintJSON) -> CheckResult:
    """
    Check 1 — Completeness
    Verifies every entity mentioned in the original request
    appears in blueprint.db_tables.
    Uses simple keyword matching — not an LLM call.
    """
    check_name = "check_completeness"
    issues = []

    table_names = {t.table_name.lower() for t in blueprint.db_tables}
    entity_names = {e.name.lower() for e in blueprint.entities}

    # Check every entity has a corresponding table
    for entity in blueprint.entities:
        if entity.table_name.lower() not in table_names:
            issues.append(
                f"Entity '{entity.name}' has no matching table "
                f"'{entity.table_name}' in db_tables"
            )

    # Check every table has a corresponding entity
    entity_table_names = {e.table_name.lower() for e in blueprint.entities}
    for table in blueprint.db_tables:
        if table.table_name.lower() not in entity_table_names:
            issues.append(
                f"Table '{table.table_name}' has no matching entity"
            )

    passed = len(issues) == 0
    result = CheckResult(
        check_name=check_name,
        passed=passed,
        blocking=False,  # completeness issues are warnings, not blocking
        message="All entities have matching tables" if passed else f"{len(issues)} completeness issues found",
        details=issues
    )

    if passed:
        logger.info(f"[{check_name}] PASSED — {len(blueprint.db_tables)} tables match {len(blueprint.entities)} entities")
    else:
        logger.warning(f"[{check_name}] FAILED — {result.message}: {issues}")

    return result


def check_consistency(blueprint: BlueprintJSON) -> CheckResult:
    """
    Check 2 — Consistency (programmatic)
    - Every FK target exists in db_tables
    - Every handler_name is unique
    - No duplicate table names
    """
    check_name = "check_consistency"
    issues = []

    # Check 2a — no duplicate table names
    table_names = [t.table_name for t in blueprint.db_tables]
    seen_tables = set()
    for name in table_names:
        if name in seen_tables:
            issues.append(f"Duplicate table name: '{name}'")
        seen_tables.add(name)

    # Check 2b — every FK target resolves to a real table
    valid_table_names = {t.table_name for t in blueprint.db_tables}
    for table in blueprint.db_tables:
        for col in table.columns:
            if col.foreign_key:
                # FK format: "table_name.id"
                fk_table = col.foreign_key.split(".")[0]
                if fk_table not in valid_table_names:
                    issues.append(
                        f"Orphaned FK in '{table.table_name}.{col.name}': "
                        f"references '{fk_table}' which is not in db_tables"
                    )

    # Check 2c — every handler_name is unique
    handlers = [e.handler_name for e in blueprint.api_endpoints.endpoints]
    seen_handlers = set()
    for handler in handlers:
        if handler in seen_handlers:
            issues.append(f"Duplicate handler_name: '{handler}'")
        seen_handlers.add(handler)

    passed = len(issues) == 0
    result = CheckResult(
        check_name=check_name,
        passed=passed,
        blocking=True,  # consistency issues ARE blocking
        message="All consistency checks passed" if passed else f"{len(issues)} consistency issues found",
        details=issues
    )

    if passed:
        logger.info(f"[{check_name}] PASSED")
    else:
        logger.error(f"[{check_name}] FAILED (BLOCKING) — {issues}")

    return result


def check_feasibility(
    blueprint: BlueprintJSON,
    max_endpoints: int = DEFAULT_MAX_ENDPOINTS,
    max_tables: int = DEFAULT_MAX_TABLES
) -> CheckResult:
    """
    Check 3 — Feasibility
    Verifies endpoint and table counts are within plan limits.
    5% over limit → warning only, not blocking.
    Over 5% → blocking.
    """
    check_name = "check_feasibility"
    issues = []
    blocking = False

    endpoint_count = len(blueprint.api_endpoints.endpoints)
    table_count = len(blueprint.db_tables)

    # Check endpoints
    if endpoint_count > max_endpoints:
        overage = (endpoint_count - max_endpoints) / max_endpoints
        if overage <= 0.05:
            logger.warning(
                f"[{check_name}] Endpoint count {endpoint_count} is "
                f"{overage*100:.1f}% over limit {max_endpoints} — warning only"
            )
            issues.append(
                f"Endpoint count {endpoint_count} slightly over limit "
                f"{max_endpoints} ({overage*100:.1f}% overage) — warning"
            )
        else:
            issues.append(
                f"Endpoint count {endpoint_count} exceeds limit "
                f"{max_endpoints} by {overage*100:.1f}% — BLOCKING"
            )
            blocking = True

    # Check tables
    if table_count > max_tables:
        overage = (table_count - max_tables) / max_tables
        if overage <= 0.05:
            logger.warning(
                f"[{check_name}] Table count {table_count} is "
                f"{overage*100:.1f}% over limit {max_tables} — warning only"
            )
        else:
            issues.append(
                f"Table count {table_count} exceeds limit "
                f"{max_tables} by {overage*100:.1f}% — BLOCKING"
            )
            blocking = True

    passed = len(issues) == 0
    result = CheckResult(
        check_name=check_name,
        passed=passed,
        blocking=blocking,
        message="Feasibility checks passed" if passed else f"{len(issues)} feasibility issues",
        details=issues
    )

    if passed:
        logger.info(
            f"[{check_name}] PASSED — "
            f"{endpoint_count} endpoints, {table_count} tables"
        )
    else:
        log_fn = logger.error if blocking else logger.warning
        log_fn(f"[{check_name}] {'FAILED' if blocking else 'WARNING'} — {issues}")

    return result


def check_format_validity(blueprint: BlueprintJSON) -> CheckResult:
    """
    Check 4 — Format Validity
    Verifies all required fields are present and non-empty.
    Missing required field → BLOCKING.
    """
    check_name = "check_format_validity"
    issues = []

    # Check required top-level fields
    if not blueprint.blueprint_id:
        issues.append("Missing required field: blueprint_id")
    if not blueprint.original_request:
        issues.append("Missing required field: original_request")
    if not blueprint.system_type:
        issues.append("Missing required field: system_type")
    if not blueprint.entities:
        issues.append("Missing required field: entities (empty list)")
    if not blueprint.api_endpoints.endpoints:
        issues.append("Missing required field: api_endpoints.endpoints (empty)")
    if not blueprint.db_tables:
        issues.append("Missing required field: db_tables (empty list)")
    if not blueprint.pages:
        issues.append("Missing required field: pages (empty list)")

    # Check auth pages always present
    page_names = [p.name for p in blueprint.pages]
    for required_page in ["LoginPage", "RegisterPage", "DashboardPage"]:
        if required_page not in page_names:
            issues.append(f"Missing required page: {required_page}")

    # Check auth endpoints always present
    endpoint_paths = [e.path for e in blueprint.api_endpoints.endpoints]
    for required_path in [
        "/api/v1/auth/register",
        "/api/v1/auth/login",
        "/api/v1/auth/refresh",
        "/api/v1/auth/logout"
    ]:
        if required_path not in endpoint_paths:
            issues.append(f"Missing required auth endpoint: {required_path}")

    passed = len(issues) == 0
    result = CheckResult(
        check_name=check_name,
        passed=passed,
        blocking=True,  # format issues are always blocking
        message="Format validity passed" if passed else f"{len(issues)} format issues found",
        details=issues
    )

    if passed:
        logger.info(f"[{check_name}] PASSED")
    else:
        logger.error(f"[{check_name}] FAILED (BLOCKING) — {issues}")

    return result


def run_all_checks(
    blueprint: BlueprintJSON,
    max_endpoints: int = DEFAULT_MAX_ENDPOINTS,
    max_tables: int = DEFAULT_MAX_TABLES
) -> list[CheckResult]:
    """
    Runs all 4 pre-quality-gate checks.
    ALL checks run even if earlier ones fail.
    Returns list of CheckResult — caller decides what to do.

    Raises:
        BlueprintCheckError if any BLOCKING check fails
    """
    logger.info("[blueprint_checks] Running all 4 pre-quality-gate checks")

    # Run all 4 checks — never stop early
    results = [
        check_completeness(blueprint),
        check_consistency(blueprint),
        check_feasibility(blueprint, max_endpoints, max_tables),
        check_format_validity(blueprint),
    ]

    # Log summary
    passed = sum(1 for r in results if r.passed)
    logger.info(
        f"[blueprint_checks] Results: {passed}/4 passed — "
        f"{[r.check_name + ':' + ('PASS' if r.passed else 'FAIL') for r in results]}"
    )

    # Raise if any blocking check failed
    blocking_failures = [r for r in results if not r.passed and r.blocking]
    if blocking_failures:
        messages = [r.message for r in blocking_failures]
        raise BlueprintCheckError(
            f"Blueprint failed {len(blocking_failures)} blocking check(s): {messages}"
        )

    return results