"""Schema diffing and breaking-change classification.

Acceptance: a breaking schema change (dropped column, narrowed type) is
detected by the diff — the half of the acceptance criterion that is pure
logic; wiring it to actually block a Run is covered by the DB-dependent
integration test (blocked on Postgres, same as the rest of this phase).
"""

from __future__ import annotations

from apps.databelt_api.connectors.base import ColumnSchema
from apps.databelt_api.schema_registry.diff import SchemaChangeKind, diff_schema


def col(name: str, data_type: str, nullable: bool = True) -> ColumnSchema:
    return ColumnSchema(name=name, data_type=data_type, nullable=nullable)


def test_identical_schemas_produce_no_changes() -> None:
    schema = [col("id", "integer"), col("email", "string")]
    diff = diff_schema(schema, schema)
    assert diff.changes == []
    assert not diff.has_breaking_change


def test_dropped_column_is_breaking() -> None:
    previous = [col("id", "integer"), col("email", "string")]
    incoming = [col("id", "integer")]
    diff = diff_schema(previous, incoming)

    assert diff.has_breaking_change
    kinds = [c.kind for c in diff.breaking_changes]
    assert kinds == [SchemaChangeKind.COLUMN_DROPPED]
    assert diff.breaking_changes[0].column == "email"


def test_added_column_is_not_breaking() -> None:
    previous = [col("id", "integer")]
    incoming = [col("id", "integer"), col("phone", "string")]
    diff = diff_schema(previous, incoming)

    assert not diff.has_breaking_change
    assert diff.changes[0].kind == SchemaChangeKind.COLUMN_ADDED


def test_narrowed_type_is_breaking() -> None:
    previous = [col("score", "float")]
    incoming = [col("score", "integer")]
    diff = diff_schema(previous, incoming)

    assert diff.has_breaking_change
    assert diff.breaking_changes[0].kind == SchemaChangeKind.TYPE_NARROWED


def test_widened_type_is_not_breaking() -> None:
    previous = [col("score", "integer")]
    incoming = [col("score", "float")]
    diff = diff_schema(previous, incoming)

    assert not diff.has_breaking_change
    assert diff.changes[0].kind == SchemaChangeKind.TYPE_WIDENED


def test_any_type_to_string_is_widening() -> None:
    for original in ("integer", "float", "boolean", "datetime"):
        diff = diff_schema([col("x", original)], [col("x", "string")])
        assert not diff.has_breaking_change, f"{original} -> string should not be breaking"
        assert diff.changes[0].kind == SchemaChangeKind.TYPE_WIDENED


def test_string_to_anything_else_is_narrowing() -> None:
    for target in ("integer", "float", "boolean", "datetime"):
        diff = diff_schema([col("x", "string")], [col("x", target)])
        assert diff.has_breaking_change, f"string -> {target} should be breaking"


def test_becoming_not_nullable_is_flagged_but_not_treated_as_breaking() -> None:
    """The spec names exactly two breaking change types (dropped column,
    narrowed type); a nullable tightening is surfaced for visibility but
    does not itself block a run."""
    previous = [col("email", "string", nullable=True)]
    incoming = [col("email", "string", nullable=False)]
    diff = diff_schema(previous, incoming)

    assert diff.changes[0].kind == SchemaChangeKind.BECAME_NOT_NULLABLE
    assert not diff.has_breaking_change


def test_multiple_simultaneous_changes_are_all_reported() -> None:
    previous = [col("id", "integer"), col("email", "string"), col("score", "float")]
    incoming = [col("id", "integer"), col("score", "integer"), col("phone", "string")]
    diff = diff_schema(previous, incoming)

    kinds = {c.kind for c in diff.changes}
    assert SchemaChangeKind.COLUMN_DROPPED in kinds  # email
    assert SchemaChangeKind.TYPE_NARROWED in kinds  # score float -> integer
    assert SchemaChangeKind.COLUMN_ADDED in kinds  # phone
    assert diff.has_breaking_change


def test_empty_previous_schema_is_all_additions() -> None:
    diff = diff_schema([], [col("id", "integer")])
    assert not diff.has_breaking_change
    assert diff.changes[0].kind == SchemaChangeKind.COLUMN_ADDED


def test_empty_incoming_schema_drops_everything() -> None:
    diff = diff_schema([col("id", "integer"), col("email", "string")], [])
    assert diff.has_breaking_change
    assert len(diff.breaking_changes) == 2
