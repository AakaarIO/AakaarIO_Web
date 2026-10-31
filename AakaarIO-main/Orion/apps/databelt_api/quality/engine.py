"""Runs a set of quality rules against a batch and applies each rule's
policy. Pure, like `apps.databelt_api.quality.checks` and the DAG/executor
modules — no database, no Celery — so the FAIL-blocks-the-pipeline and
QUARANTINE-splits-rows acceptance criteria are provable directly.

The four policies, and what each one actually *does* to the batch/pipeline:

  WARN        — record the failure, execution continues, all rows pass through.
  FAIL        — any failing row stops the pipeline outright (`QualityFailure`).
  QUARANTINE  — failing rows are split into `quarantined`; passing rows
                proceed in `clean`. The pipeline itself is not stopped.
  AUTO_FIX    — a best-effort in-place repair (currently: null-fill for
                `check_null`, drop-duplicate for `check_duplicate`/
                `check_uniqueness`); a rule type with no defined fix behaves
                like WARN rather than silently doing nothing unexplained.

The composite score (completeness, uniqueness, validity, freshness) is
computed once per run from whichever rule types were actually configured —
a dimension with no rule targeting it is left out of the score rather than
silently scored as 100% or 0%, either of which would be a fabricated number.
"""

from __future__ import annotations

import copy
import inspect
from collections.abc import Callable
from dataclasses import dataclass, field
from enum import Enum
from typing import Any

from apps.databelt_api.quality import checks
from apps.databelt_api.quality.checks import CheckResult


class QualityRuleType(str, Enum):
    NULL = "NULL"
    DUPLICATE = "DUPLICATE"
    TYPE = "TYPE"
    UNIQUENESS = "UNIQUENESS"
    RANGE = "RANGE"
    REGEX = "REGEX"
    FRESHNESS = "FRESHNESS"
    REFERENTIAL_INTEGRITY = "REFERENTIAL_INTEGRITY"
    CUSTOM_SQL = "CUSTOM_SQL"


class QualityPolicy(str, Enum):
    WARN = "WARN"
    FAIL = "FAIL"
    QUARANTINE = "QUARANTINE"
    AUTO_FIX = "AUTO_FIX"


#: Which composite-score dimension each rule type contributes to. A rule
#: type absent here (there are none currently, but this stays a mapping
#: rather than an if/elif chain so a new rule type added later fails loudly
#: — see `_score_dimensions` — instead of silently scoring nothing.
_SCORE_DIMENSION: dict[QualityRuleType, str] = {
    QualityRuleType.NULL: "completeness",
    QualityRuleType.DUPLICATE: "uniqueness",
    QualityRuleType.UNIQUENESS: "uniqueness",
    QualityRuleType.TYPE: "validity",
    QualityRuleType.RANGE: "validity",
    QualityRuleType.REGEX: "validity",
    QualityRuleType.REFERENTIAL_INTEGRITY: "validity",
    QualityRuleType.CUSTOM_SQL: "validity",
    QualityRuleType.FRESHNESS: "freshness",
}


@dataclass(frozen=True, slots=True)
class QualityRule:
    name: str
    rule_type: QualityRuleType
    policy: QualityPolicy
    # Passed as **kwargs to the matching check_* function — e.g. for NULL:
    # {"column": "email"}; for CUSTOM_SQL: {"sql": "SELECT ..."}.
    config: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True, slots=True)
class RuleOutcome:
    rule: QualityRule
    result: CheckResult
    triggered: bool  # True if the policy's consequence actually applied


class QualityFailureError(Exception):
    """Raised when a FAIL-policy rule has failing rows. Carries enough detail
    for the caller (the pipeline worker) to write a clear error on the Run —
    global_rule 10's "clear error on the Run record," not just a bare
    exception message."""

    def __init__(self, rule: QualityRule, result: CheckResult) -> None:
        self.rule = rule
        self.result = result
        super().__init__(
            f"quality rule '{rule.name}' ({rule.rule_type.value}) failed with policy FAIL: "
            f"{result.failed_count} of {result.total} rows did not pass"
        )


@dataclass(frozen=True, slots=True)
class QualityReport:
    outcomes: list[RuleOutcome]
    clean_records: list[dict[str, Any]]
    quarantined_records: list[dict[str, Any]]
    score: dict[str, float]  # dimension -> 0.0-1.0; only dimensions with a configured rule

    @property
    def overall_score(self) -> float:
        return sum(self.score.values()) / len(self.score) if self.score else 1.0


_CHECK_FUNCTIONS: dict[QualityRuleType, Callable[..., CheckResult]] = {
    QualityRuleType.NULL: checks.check_null,
    QualityRuleType.DUPLICATE: checks.check_duplicate,
    QualityRuleType.TYPE: checks.check_type,
    QualityRuleType.UNIQUENESS: checks.check_uniqueness,
    QualityRuleType.RANGE: checks.check_range,
    QualityRuleType.REGEX: checks.check_regex,
    QualityRuleType.FRESHNESS: checks.check_freshness,
    QualityRuleType.REFERENTIAL_INTEGRITY: checks.check_referential_integrity,
    QualityRuleType.CUSTOM_SQL: checks.check_custom_sql,
}


def _apply_auto_fix(
    records: list[dict[str, Any]], rule: QualityRule, result: CheckResult
) -> list[dict[str, Any]]:
    if rule.rule_type is QualityRuleType.NULL:
        column = rule.config["column"]
        fill = rule.config.get("fill_value", "")
        fixed = copy.deepcopy(records)
        for i in result.failed_row_indices:
            fixed[i][column] = fill
        return fixed

    if rule.rule_type in (QualityRuleType.DUPLICATE, QualityRuleType.UNIQUENESS):
        drop = set(result.failed_row_indices)
        return [row for i, row in enumerate(records) if i not in drop]

    # No defined fix for this rule type: behave like WARN rather than
    # silently claiming to have fixed something it did not touch.
    return records


def run_quality_checks(records: list[dict[str, Any]], rules: list[QualityRule]) -> QualityReport:
    """Run every rule against `records` in order and apply each one's policy.

    Raises `QualityFailureError` immediately on the first FAIL-policy rule
    with failing rows — "stops the pipeline before the Warehouse load step"
    is realised by this exception propagating out of the quality node in
    `execute_pipeline`, which (per its own contract) then skips every
    dependent node, the Warehouse load included.
    """
    working = list(records)
    quarantined: list[dict[str, Any]] = []
    outcomes: list[RuleOutcome] = []
    dimension_totals: dict[str, list[float]] = {}

    for rule in rules:
        check_fn = _CHECK_FUNCTIONS[rule.rule_type]
        # A rule's config may carry keys a check_* function does not accept
        # — e.g. AUTO_FIX's `fill_value`, which only `_apply_auto_fix` reads.
        # Filtering to the function's own parameters keeps `QualityRule.config`
        # a single place to configure both the check and its fix, without
        # the check function needing to know or ignore fix-only keys.
        accepted = set(inspect.signature(check_fn).parameters)
        check_kwargs = {key: value for key, value in rule.config.items() if key in accepted}
        result = check_fn(working, **check_kwargs)

        dimension = _SCORE_DIMENSION[rule.rule_type]
        dimension_totals.setdefault(dimension, []).append(result.pass_rate)

        triggered = result.failed_count > 0
        outcomes.append(RuleOutcome(rule=rule, result=result, triggered=triggered))

        if not triggered:
            continue

        if rule.policy is QualityPolicy.FAIL:
            raise QualityFailureError(rule, result)

        if rule.policy is QualityPolicy.QUARANTINE:
            failed_indices = set(result.failed_row_indices)
            quarantined.extend(row for i, row in enumerate(working) if i in failed_indices)
            working = [row for i, row in enumerate(working) if i not in failed_indices]

        elif rule.policy is QualityPolicy.AUTO_FIX:
            working = _apply_auto_fix(working, rule, result)

        # WARN: outcome is recorded above; the batch is left untouched.

    score = {dimension: sum(rates) / len(rates) for dimension, rates in dimension_totals.items()}
    return QualityReport(
        outcomes=outcomes, clean_records=working, quarantined_records=quarantined, score=score
    )


__all__ = [
    "QualityFailureError",
    "QualityPolicy",
    "QualityReport",
    "QualityRule",
    "QualityRuleType",
    "RuleOutcome",
    "run_quality_checks",
]
