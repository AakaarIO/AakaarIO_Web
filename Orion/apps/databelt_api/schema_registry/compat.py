"""Compatibility policies and record validation for the Schema Registry.

Pure — no database. The registry service stores versions; this module decides
whether a proposed version may be published under a dataset's policy, and
whether records conform to a version plus its data contract.

Policies (same meaning as the established schema-registry convention):

    BACKWARD   consumers on the NEW schema can read data written with the OLD one
               → no new required (non-nullable) column, no narrowing type change,
                 no column becoming non-nullable
    FORWARD    consumers on the OLD schema can read data written with the NEW one
               → no dropping a column the old schema required, no widening a type
                 old readers can't hold, no column becoming nullable
    FULL       both
    *_TRANSITIVE  the same check against every published version, not just the latest
    NONE       no check (changes are still versioned and audited)

Type changes use `diff._SAFE_WIDENING` so the registry and ingestion-time
schema diffs agree on what "widening" means.
"""

from __future__ import annotations

import csv
import io
import re
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

from apps.databelt_api.connectors.base import ColumnSchema
from apps.databelt_api.schema_registry.diff import _SAFE_WIDENING

POLICIES = ("BACKWARD", "BACKWARD_TRANSITIVE", "FORWARD", "FORWARD_TRANSITIVE", "FULL", "FULL_TRANSITIVE", "NONE")
TYPES = ("string", "integer", "float", "boolean", "datetime")


@dataclass(frozen=True, slots=True)
class Violation:
    rule: str          # BACKWARD | FORWARD
    column: str
    detail: str
    against_version: int


def _widens(old: str, new: str) -> bool:
    return new in _SAFE_WIDENING.get(old, {old})


def _backward(old: list[ColumnSchema], new: list[ColumnSchema], v: int) -> list[Violation]:
    """Can a reader on `new` read data written with `old`?"""
    out = []
    old_by = {c.name: c for c in old}
    for c in new:
        o = old_by.get(c.name)
        if o is None:
            if not c.nullable:
                out.append(Violation("BACKWARD", c.name, f"new required column '{c.name}' is missing from existing data", v))
            continue
        if o.data_type != c.data_type and not _widens(o.data_type, c.data_type):
            out.append(Violation("BACKWARD", c.name, f"'{c.name}' narrows {o.data_type} → {c.data_type}; existing values may not fit", v))
        if o.nullable and not c.nullable:
            out.append(Violation("BACKWARD", c.name, f"'{c.name}' becomes required but existing data has empty values allowed", v))
    return out


def _forward(old: list[ColumnSchema], new: list[ColumnSchema], v: int) -> list[Violation]:
    """Can a reader on `old` read data written with `new`?"""
    out = []
    new_by = {c.name: c for c in new}
    for o in old:
        c = new_by.get(o.name)
        if c is None:
            if not o.nullable:
                out.append(Violation("FORWARD", o.name, f"required column '{o.name}' is dropped; existing consumers expect it", v))
            continue
        if o.data_type != c.data_type and not _widens(c.data_type, o.data_type):
            out.append(Violation("FORWARD", o.name, f"'{o.name}' changes {o.data_type} → {c.data_type}; existing consumers can't read the new values", v))
        if not o.nullable and c.nullable:
            out.append(Violation("FORWARD", o.name, f"'{o.name}' may now be empty; existing consumers expect a value", v))
    return out


def check_compatibility(published: list[tuple[int, list[ColumnSchema]]], proposed: list[ColumnSchema], policy: str) -> list[Violation]:
    """`published`: (version, columns) oldest→newest. Returns every violation (empty = compatible)."""
    if policy not in POLICIES:
        raise ValueError(f"unknown compatibility policy {policy!r}")
    if policy == "NONE" or not published:
        return []
    against = published if policy.endswith("_TRANSITIVE") else published[-1:]
    base = policy.removesuffix("_TRANSITIVE")
    out: list[Violation] = []
    for version, cols in against:
        if base in ("BACKWARD", "FULL"):
            out += _backward(cols, proposed, version)
        if base in ("FORWARD", "FULL"):
            out += _forward(cols, proposed, version)
    return out


def validate_columns(columns: list[dict[str, Any]]) -> list[ColumnSchema]:
    """A proposed version's column list → ColumnSchema, or ValueError with a clear reason."""
    if not columns:
        raise ValueError("a schema needs at least one column")
    seen, out = set(), []
    for i, c in enumerate(columns):
        name = str(c.get("name") or "").strip()
        if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]{0,62}", name):
            raise ValueError(f"column {i + 1}: '{name}' isn't a valid name (letters, digits, underscore; start with a letter)")
        if name.lower() in seen:
            raise ValueError(f"column '{name}' appears twice")
        seen.add(name.lower())
        dtype = str(c.get("data_type") or "").lower()
        if dtype not in TYPES:
            raise ValueError(f"column '{name}': type must be one of {', '.join(TYPES)}")
        out.append(ColumnSchema(name=name, data_type=dtype, nullable=bool(c.get("nullable", True))))
    return out


# ── record validation ─────────────────────────────────────────────────────
def _conforms(value: Any, dtype: str) -> bool:
    if dtype == "string":
        return isinstance(value, str)
    if dtype == "boolean":
        return isinstance(value, bool)
    if dtype == "integer":
        return (isinstance(value, int) and not isinstance(value, bool)) or (isinstance(value, float) and value.is_integer())
    if dtype == "float":
        return isinstance(value, (int, float)) and not isinstance(value, bool)
    if dtype == "datetime":
        if isinstance(value, (datetime, date)):
            return True
        if isinstance(value, str):
            try:
                datetime.fromisoformat(value.replace("Z", "+00:00"))
                return True
            except ValueError:
                return False
    return False


def _coerce(value: Any, dtype: str) -> Any:
    if dtype == "integer" and isinstance(value, float):
        return int(value)
    if dtype == "float" and isinstance(value, int):
        return float(value)
    return value


@dataclass
class ValidationReport:
    valid: list[dict[str, Any]] = field(default_factory=list)
    rejected: list[dict[str, Any]] = field(default_factory=list)  # {"row": i, "errors": [...], "record": {...}}

    @property
    def total(self) -> int:
        return len(self.valid) + len(self.rejected)


def validate_records(columns: list[ColumnSchema], contract: dict[str, Any], records: list[dict[str, Any]]) -> ValidationReport:
    """Check every record against the version's columns and the dataset's contract.

    contract (all optional):
        {"required": ["email"],                       # must be present and non-empty
         "constraints": {"amount": {"min": 0, "max": 100000},
                         "status": {"enum": ["new", "paid"]},
                         "email":  {"pattern": "^[^@]+@[^@]+$"}},
         "unique": ["order_id"],
         "allow_extra_columns": false}
    Valid rows are returned coerced to the declared types and with only declared columns.
    """
    by = {c.name: c for c in columns}
    required = set(contract.get("required") or []) | {c.name for c in columns if not c.nullable}
    constraints: dict[str, dict[str, Any]] = contract.get("constraints") or {}
    patterns = {k: re.compile(v["pattern"]) for k, v in constraints.items() if isinstance(v, dict) and v.get("pattern")}
    unique = list(contract.get("unique") or [])
    allow_extra = bool(contract.get("allow_extra_columns", False))
    seen: dict[str, set] = {u: set() for u in unique}
    report = ValidationReport()
    for i, rec in enumerate(records):
        errors = []
        if not isinstance(rec, dict):
            report.rejected.append({"row": i, "errors": ["not an object"], "record": rec})
            continue
        extra = sorted(set(rec) - set(by))
        if extra and not allow_extra:
            errors.append(f"unknown column(s): {', '.join(extra)}")
        clean: dict[str, Any] = {}
        for name, col in by.items():
            value = rec.get(name)
            if value is None or value == "":
                if name in required:
                    errors.append(f"'{name}' is required")
                clean[name] = None
                continue
            if not _conforms(value, col.data_type):
                errors.append(f"'{name}' should be {col.data_type}, got {type(value).__name__}")
                continue
            value = _coerce(value, col.data_type)
            rule = constraints.get(name) or {}
            if "min" in rule and isinstance(value, (int, float)) and value < rule["min"]:
                errors.append(f"'{name}' is below {rule['min']}")
            if "max" in rule and isinstance(value, (int, float)) and value > rule["max"]:
                errors.append(f"'{name}' is above {rule['max']}")
            if "enum" in rule and value not in rule["enum"]:
                errors.append(f"'{name}' must be one of {rule['enum']}")
            if name in patterns and isinstance(value, str) and not patterns[name].search(value):
                errors.append(f"'{name}' doesn't match the expected format")
            clean[name] = value
        for u in unique:
            key = clean.get(u)
            if key is not None:
                if key in seen[u]:
                    errors.append(f"'{u}' value {key!r} appears more than once")
                seen[u].add(key)
        if errors:
            report.rejected.append({"row": i, "errors": errors, "record": rec})
        else:
            report.valid.append(clean)
    return report


def validate_contract(columns: list[ColumnSchema], contract: dict[str, Any]) -> dict[str, Any]:
    """A contract may only reference declared columns; patterns must compile."""
    names = {c.name for c in columns}
    for key in ("required", "unique"):
        bad = [x for x in contract.get(key) or [] if x not in names]
        if bad:
            raise ValueError(f"contract {key} names unknown column(s): {', '.join(bad)}")
    for name, rule in (contract.get("constraints") or {}).items():
        if name not in names:
            raise ValueError(f"contract constraint on unknown column '{name}'")
        if not isinstance(rule, dict) or not set(rule) <= {"min", "max", "enum", "pattern"}:
            raise ValueError(f"constraint on '{name}' may use min, max, enum, pattern")
        if "pattern" in rule:
            try:
                re.compile(rule["pattern"])
            except re.error as exc:
                raise ValueError(f"pattern on '{name}' is invalid: {exc}") from exc
    return {k: v for k, v in contract.items() if k in ("required", "constraints", "unique", "allow_extra_columns")}



class TooManyRowsError(ValueError):
    """A CSV batch is larger than the caller allows."""


def records_from_csv(
    text: str, columns: list[ColumnSchema], *, max_rows: int
) -> list[dict[str, Any]]:
    """Read a CSV batch the way ingest and Validate both must (BUG-004).

    CSV cells are text; each is converted to its column's declared type where
    it cleanly can (so "7.25" stays text in a string column). Anything that
    doesn't convert stays text, so validation rejects the row with a reason
    instead of the cell being silently dropped. Quoted cells may contain commas.
    """
    types = {c.name: c.data_type for c in columns}
    out: list[dict[str, Any]] = []
    for row in csv.DictReader(io.StringIO(text)):
        rec: dict[str, Any] = {}
        for k, v in row.items():
            if k is None:
                continue
            v = (v or "").strip()
            dt = types.get(k)
            if v == "":
                rec[k] = None
            elif dt == "integer" and v.lstrip("-").isdigit():
                rec[k] = int(v)
            elif dt == "float":
                try:
                    rec[k] = float(v)
                except ValueError:
                    rec[k] = v
            elif dt == "boolean" and v.lower() in ("true", "false", "1", "0", "yes", "no"):
                rec[k] = v.lower() in ("true", "1", "yes")
            else:
                rec[k] = v
        out.append(rec)
        if len(out) > max_rows:
            raise TooManyRowsError(f"a batch can hold at most {max_rows} rows")
    return out

__all__ = [
    "POLICIES",
    "TYPES",
    "TooManyRowsError",
    "ValidationReport",
    "Violation",
    "check_compatibility",
    "records_from_csv",
    "validate_columns",
    "validate_contract",
    "validate_records",
]
