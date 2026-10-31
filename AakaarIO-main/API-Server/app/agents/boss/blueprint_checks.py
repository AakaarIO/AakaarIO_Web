# app/agents/boss/blueprint_checks.py
# BP-T08 — Pre-Quality-Gate Blueprint Checks.
# Four deterministic checks that run BEFORE the Backend and Frontend agents are
# ever dispatched. This is the blueprint-specific slice of the eventual 8-check
# gate; the remaining checks arrive with their agents.
#
# All four ALWAYS run and log, even when an earlier one fails.

import logging
import re

from pydantic import ValidationError

from app.agents.blueprint.schemas import BlueprintJSON, PlanConstraints
from app.services.audit_service import Event, audit
from .schemas import CheckFailure, CheckResult

log = logging.getLogger("aakaario.boss.blueprint_checks")

_STOPWORDS = {
    "build", "me", "a", "an", "the", "app", "application", "system", "with",
    "and", "or", "for", "to", "of", "in", "on", "my", "our", "that", "this",
    "it", "is", "are", "be", "have", "has", "need", "want", "would", "like",
    "create", "make", "manage", "management", "track", "tracking", "simple",
    "website", "site", "platform", "please", "can", "you", "i", "we", "all",
    "their", "them", "where", "which", "who", "when", "how", "also", "should",
}


def check_completeness(blueprint: BlueprintJSON, requirement: str) -> CheckResult:
    """
    Every significant noun in the user's text should map to a table or entity.
    ADVISORY — a missing noun is a hint, not proof of a defect.
    """
    known = {t.name.replace("_", "") for t in blueprint.db_tables}
    known |= {e.name.lower() for e in blueprint.entities}
    known |= {c.name.replace("_", "") for t in blueprint.db_tables for c in t.columns}

    words = re.findall(r"[A-Za-z]{4,}", requirement or "")
    candidates = {w.lower() for w in words} - _STOPWORDS

    missing = sorted(
        w for w in candidates
        if not any(w.startswith(k) or k.startswith(w) or w.rstrip("s") == k.rstrip("s")
                   for k in known if k)
    )

    if not missing:
        return CheckResult(check_id="BP-C1", check_name="Completeness",
                           status="PASS", severity="ADVISORY",
                           details="every significant noun is represented")

    return CheckResult(
        check_id="BP-C1", check_name="Completeness", status="FAIL", severity="ADVISORY",
        details=f"{len(missing)} term(s) from the request have no matching entity",
        failures=[CheckFailure(
            check="Completeness", severity="ADVISORY",
            detail=f"terms present in the request but absent from the blueprint: {', '.join(missing[:12])}",
            fix_instruction=(
                "Review whether these terms describe real domain entities. "
                "If so, add an entity with matching attributes; if they are adjectives "
                "or filler, no change is needed."
            ),
        )],
    )


def check_consistency(blueprint: BlueprintJSON) -> CheckResult:
    """
    Programmatic integrity: FK targets exist, handler names are unique,
    table names are unique. BLOCKING.
    """
    failures: list[CheckFailure] = []
    table_names = {t.name for t in blueprint.db_tables}

    # duplicate tables
    seen: set[str] = set()
    for t in blueprint.db_tables:
        if t.name in seen:
            failures.append(CheckFailure(
                check="Consistency", detail=f"duplicate table name '{t.name}'",
                affected_file="prisma/schema.prisma",
                fix_instruction=f"Rename or merge the duplicate '{t.name}' table so each name appears once.",
            ))
        seen.add(t.name)

    # orphaned foreign keys
    for t in blueprint.db_tables:
        for c in t.columns:
            if c.is_foreign_key and c.references not in table_names:
                failures.append(CheckFailure(
                    check="Consistency",
                    detail=f"{t.name}.{c.name} references missing table '{c.references}'",
                    affected_file="prisma/schema.prisma",
                    fix_instruction=(
                        f"Either add a '{c.references}' table to db_tables, or remove the "
                        f"{c.name} column from '{t.name}'."
                    ),
                ))

    # duplicate handler names
    handlers: dict[str, str] = {}
    for ep in blueprint.api_endpoints:
        if ep.handler_name in handlers:
            failures.append(CheckFailure(
                check="Consistency",
                detail=(f"handler '{ep.handler_name}' is used by both "
                        f"'{handlers[ep.handler_name]}' and '{ep.method} {ep.path}'"),
                fix_instruction=(
                    f"Rename one handler so '{ep.handler_name}' maps to exactly one route."
                ),
            ))
        handlers[ep.handler_name] = f"{ep.method} {ep.path}"

    # relationships must point at real entities
    entity_names = {e.name for e in blueprint.entities}
    for rel in blueprint.relationships:
        for side in (rel.from_entity, rel.to_entity):
            if side not in entity_names:
                failures.append(CheckFailure(
                    check="Consistency",
                    detail=f"relationship references unknown entity '{side}'",
                    fix_instruction=f"Add entity '{side}' or drop the relationship that references it.",
                ))

    if failures:
        return CheckResult(check_id="BP-C2", check_name="Consistency", status="FAIL",
                           severity="BLOCKING",
                           details=f"{len(failures)} integrity problem(s)", failures=failures)
    return CheckResult(check_id="BP-C2", check_name="Consistency", status="PASS",
                       details="FKs resolve, handlers unique, tables unique")


def check_feasibility(blueprint: BlueprintJSON, plan_config: PlanConstraints) -> CheckResult:
    """Counts vs plan limits. ADVISORY — trims rather than blocking."""
    over: list[str] = []
    if len(blueprint.api_endpoints) > plan_config.max_api_endpoints:
        over.append(f"endpoints {len(blueprint.api_endpoints)}/{plan_config.max_api_endpoints}")
    if len(blueprint.db_tables) > plan_config.max_db_tables:
        over.append(f"tables {len(blueprint.db_tables)}/{plan_config.max_db_tables}")
    if len(blueprint.pages) > plan_config.max_pages:
        over.append(f"pages {len(blueprint.pages)}/{plan_config.max_pages}")

    if not over:
        return CheckResult(check_id="BP-C3", check_name="Feasibility", status="PASS",
                           severity="ADVISORY", details="within plan limits")

    return CheckResult(
        check_id="BP-C3", check_name="Feasibility", status="FAIL", severity="ADVISORY",
        details="over plan limits: " + ", ".join(over),
        failures=[CheckFailure(
            check="Feasibility", severity="ADVISORY",
            detail="blueprint exceeds the plan's resource limits: " + ", ".join(over),
            fix_instruction=("Trim to the limit (the planner already truncates) or upgrade "
                             "the user's plan tier. This does not block generation."),
        )],
    )


def check_format_validity(blueprint_dict: dict) -> CheckResult:
    """Re-run Pydantic validation on the assembled blueprint. BLOCKING."""
    try:
        BlueprintJSON(**blueprint_dict)
        return CheckResult(check_id="BP-C4", check_name="FormatValidity", status="PASS",
                           details="blueprint conforms to BlueprintJSON")
    except ValidationError as e:
        failures = [
            CheckFailure(
                check="FormatValidity",
                detail=f"{'.'.join(str(p) for p in err['loc'])}: {err['msg']}",
                affected_file="blueprint.json",
                fix_instruction=(
                    f"Field '{'.'.join(str(p) for p in err['loc'])}' is invalid "
                    f"({err['type']}). Supply a value matching the BlueprintJSON schema."
                ),
            )
            for err in e.errors()
        ]
        return CheckResult(check_id="BP-C4", check_name="FormatValidity", status="FAIL",
                           severity="BLOCKING",
                           details=f"{len(failures)} schema violation(s)", failures=failures)


def run_blueprint_checks(
    blueprint: BlueprintJSON,
    requirement: str,
    plan_config: PlanConstraints | None = None,
    *,
    task_id: str | None = None,
    project_id: str | None = None,
) -> list[CheckResult]:
    """
    Run all four checks. Every check runs and is audited even if an earlier
    one failed — partial results make debugging possible.
    """
    plan_config = plan_config or PlanConstraints()
    blueprint_dict = blueprint.model_dump(mode="json")

    results = [
        _safe(check_completeness, "BP-C1", "Completeness", blueprint, requirement),
        _safe(check_consistency, "BP-C2", "Consistency", blueprint),
        _safe(check_feasibility, "BP-C3", "Feasibility", blueprint, plan_config),
        _safe(check_format_validity, "BP-C4", "FormatValidity", blueprint_dict),
    ]

    for r in results:
        log.info("[%s] %s: %s — %s", r.check_id, r.check_name, r.status, r.details)
        if task_id or project_id:
            audit.log(
                Event.CHECK_RESULT, task_id=task_id, project_id=project_id,
                payload={"check_id": r.check_id, "check_name": r.check_name,
                         "status": r.status, "severity": r.severity, "details": r.details},
            )
    return results


def _safe(fn, check_id: str, name: str, *args) -> CheckResult:
    """A crashing check must not take the gate down with it."""
    try:
        return fn(*args)
    except Exception as e:  # noqa: BLE001
        log.exception("check %s crashed", check_id)
        return CheckResult(
            check_id=check_id, check_name=name, status="FAIL", severity="BLOCKING",
            details=f"check crashed: {type(e).__name__}: {e}",
            failures=[CheckFailure(
                check=name, detail=f"the {name} check raised {type(e).__name__}: {e}",
                fix_instruction="This is a platform defect, not an agent defect. Escalate to engineering.",
            )],
        )
