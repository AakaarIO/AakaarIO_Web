"""Schema diffing and breaking-change classification. Pure, like every other
core-logic module this phase — no database, no ORM.

Reuses `apps.databelt_api.connectors.base.ColumnSchema` rather than defining
a second "column shape" type: it is already exactly "name + logical type +
nullable," which is all a diff needs, and it is what `discover_schema()`
already returns from every connector — so a freshly-discovered schema can be
diffed against a stored one with no translation step in between.

A change is BREAKING if reading old data with the new schema's expectations
would fail or silently corrupt it:
  - a column present in the old schema is absent from the new one (dropped)
  - a column's type narrows (e.g. float -> integer, string -> integer) in a
    way that cannot losslessly represent every value the wider type could

Non-breaking: a new column appearing, a type *widening* (integer -> float,
integer -> string), or a nullable flag becoming more permissive.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import Enum

from apps.databelt_api.connectors.base import ColumnSchema

#: type -> set of types it can be losslessly read as. Anything not reachable
#: from a type through this map is a narrowing (breaking) change. Declared
#: as "what X can safely become," not "what can safely become X", so a
#: schema listing every valid widening in one place stays a single lookup
#: at diff time rather than a scattered if/elif chain.
_SAFE_WIDENING: dict[str, set[str]] = {
    "integer": {"integer", "float", "string"},
    "float": {"float", "string"},
    "boolean": {"boolean", "string"},
    "datetime": {"datetime", "string"},
    "string": {"string"},
}


class SchemaChangeKind(str, Enum):
    COLUMN_ADDED = "COLUMN_ADDED"
    COLUMN_DROPPED = "COLUMN_DROPPED"
    TYPE_WIDENED = "TYPE_WIDENED"
    TYPE_NARROWED = "TYPE_NARROWED"
    BECAME_NULLABLE = "BECAME_NULLABLE"
    BECAME_NOT_NULLABLE = "BECAME_NOT_NULLABLE"


#: Which change kinds block a run outright.
BREAKING_KINDS: frozenset[SchemaChangeKind] = frozenset(
    {SchemaChangeKind.COLUMN_DROPPED, SchemaChangeKind.TYPE_NARROWED}
)


@dataclass(frozen=True, slots=True)
class SchemaChange:
    kind: SchemaChangeKind
    column: str
    detail: str

    @property
    def is_breaking(self) -> bool:
        return self.kind in BREAKING_KINDS


@dataclass(frozen=True, slots=True)
class SchemaDiff:
    changes: list[SchemaChange]

    @property
    def breaking_changes(self) -> list[SchemaChange]:
        return [change for change in self.changes if change.is_breaking]

    @property
    def has_breaking_change(self) -> bool:
        return bool(self.breaking_changes)


def diff_schema(previous: list[ColumnSchema], incoming: list[ColumnSchema]) -> SchemaDiff:
    """Compare an incoming schema against the last registered version."""
    previous_by_name = {column.name: column for column in previous}
    incoming_by_name = {column.name: column for column in incoming}
    changes: list[SchemaChange] = []

    for name, old_column in previous_by_name.items():
        if name not in incoming_by_name:
            changes.append(
                SchemaChange(
                    kind=SchemaChangeKind.COLUMN_DROPPED,
                    column=name,
                    detail=f"column '{name}' ({old_column.data_type}) is no longer present",
                )
            )
            continue

        new_column = incoming_by_name[name]
        if old_column.data_type != new_column.data_type:
            safe_targets = _SAFE_WIDENING.get(old_column.data_type, {old_column.data_type})
            if new_column.data_type in safe_targets:
                changes.append(
                    SchemaChange(
                        kind=SchemaChangeKind.TYPE_WIDENED,
                        column=name,
                        detail=(
                            f"'{name}' widened from {old_column.data_type} "
                            f"to {new_column.data_type}"
                        ),
                    )
                )
            else:
                changes.append(
                    SchemaChange(
                        kind=SchemaChangeKind.TYPE_NARROWED,
                        column=name,
                        detail=(
                            f"'{name}' narrowed from {old_column.data_type} to "
                            f"{new_column.data_type} — existing values may not fit"
                        ),
                    )
                )

        if old_column.nullable and not new_column.nullable:
            changes.append(
                SchemaChange(
                    kind=SchemaChangeKind.BECAME_NOT_NULLABLE,
                    column=name,
                    detail=f"'{name}' is no longer nullable",
                )
            )
        elif not old_column.nullable and new_column.nullable:
            changes.append(
                SchemaChange(
                    kind=SchemaChangeKind.BECAME_NULLABLE,
                    column=name,
                    detail=f"'{name}' became nullable",
                )
            )

    for name in incoming_by_name:
        if name not in previous_by_name:
            new_column = incoming_by_name[name]
            changes.append(
                SchemaChange(
                    kind=SchemaChangeKind.COLUMN_ADDED,
                    column=name,
                    detail=f"column '{name}' ({new_column.data_type}) is new",
                )
            )

    return SchemaDiff(changes=changes)


__all__ = ["BREAKING_KINDS", "SchemaChange", "SchemaChangeKind", "SchemaDiff", "diff_schema"]
