# agents/blueprint/schema_planner.py
# BP-T05 — Schema Planner Sub-module
# Purpose: Turn entities + relationships into database table definitions.
# Acceptance criteria:
#   - Every entity has a matching TableSpec
#   - Every RelationshipSpec produces correct FK columns
#   - UUID primary key + timestamps on every table

import logging
from models.blueprint import (
    EntitySpec, RelationshipSpec, Cardinality,
    TableSpec, ColumnSpec, ColumnType
)
from models.blueprint import (
    EntitySpec, RelationshipSpec, Cardinality,
    TableSpec, ColumnSpec, ColumnType
)
logger = logging.getLogger("schema_planner")


def _python_type_to_column_type(python_type: str) -> ColumnType:
    """Maps Python type strings to ColumnType enum values."""
    mapping = {
        "str":      ColumnType.STRING,
        "string":   ColumnType.STRING,
        "int":      ColumnType.INT,
        "integer":  ColumnType.INT,
        "float":    ColumnType.FLOAT,
        "bool":     ColumnType.BOOLEAN,
        "boolean":  ColumnType.BOOLEAN,
        "datetime": ColumnType.DATETIME,
        "date":     ColumnType.DATETIME,
        "uuid":     ColumnType.UUID,
        "text":     ColumnType.TEXT,
        "json":     ColumnType.JSON,
    }
    return mapping.get(python_type.lower(), ColumnType.STRING)


def _build_base_columns() -> list[ColumnSpec]:
    """
    Returns the base columns every table must have:
    id (UUID primary key), created_at, updated_at
    """
    return [
        ColumnSpec(
            name="id",
            type=ColumnType.UUID,
            primary_key=True,
            nullable=False,
            unique=True,
            default="uuid_generate_v4()"
        ),
        ColumnSpec(
            name="created_at",
            type=ColumnType.DATETIME,
            primary_key=False,
            nullable=False,
            default="now()"
        ),
        ColumnSpec(
            name="updated_at",
            type=ColumnType.DATETIME,
            primary_key=False,
            nullable=False,
            default="now()"
        ),
    ]


def plan_schema(
    entities: list[EntitySpec],
    relationships: list[RelationshipSpec]
) -> list[TableSpec]:
    """
    Converts EntitySpec + RelationshipSpec into TableSpec list.
    This is pure Python logic — no LLM call needed.
    Deterministic output every time.

    Args:
        entities: list of EntitySpec from BP-T02
        relationships: list of RelationshipSpec from BP-T03

    Returns:
        List of TableSpec — one per entity

    Raises:
        ValueError if entity or relationship data is invalid
    """
    tables: dict[str, TableSpec] = {}

    # Step 1 — Create a TableSpec for every entity
    for entity in entities:
        columns = _build_base_columns()

        # Add entity-specific attributes
        existing_names = {"id", "created_at", "updated_at"}
        for attr in entity.attributes:
            if attr.name in existing_names:
                continue  # skip duplicates of base columns

            col_type = _python_type_to_column_type(attr.type)
            columns.append(ColumnSpec(
                name=attr.name,
                type=col_type,
                primary_key=False,
                nullable=not attr.required,
                unique=attr.unique,
                default=attr.default
            ))
            existing_names.add(attr.name)

        tables[entity.name] = TableSpec(
            table_name=entity.table_name,
            entity_name=entity.name,
            columns=columns
        )

    # Step 2 — Add FK columns based on relationships
    for rel in relationships:
        if rel.cardinality in (Cardinality.ONE_TO_MANY, "1:N"):
            child_table = tables.get(rel.to_entity)


            if not child_table:
                logger.warning(
                    f"[schema_planner] Unknown entity '{rel.to_entity}' in relationship"
                )
                continue

            # Build FK column name e.g. user_id for User entity
            fk_col_name = f"{rel.from_entity.lower()}_id"
            parent_table = tables.get(rel.from_entity)
            parent_table_name = parent_table.table_name if parent_table else rel.from_entity.lower() + "s"

            # Avoid duplicate FK columns
            existing_col_names = [c.name for c in child_table.columns]
            if fk_col_name not in existing_col_names:
                child_table.columns.append(ColumnSpec(
                    name=fk_col_name,
                    type=ColumnType.UUID,
                    primary_key=False,
                    nullable=not rel.cascade_delete,
                    unique=False,
                    foreign_key=f"{parent_table_name}.id"
                ))
            else:
                # Column already exists — update it to set foreign_key reference
                for col in child_table.columns:
                    if col.name == fk_col_name and not col.foreign_key:
                        col.foreign_key = f"{parent_table_name}.id"
                        break

        elif rel.cardinality in (Cardinality.ONE_TO_ONE, "1:1"):            # FK goes on the to_entity side
            child_table = tables.get(rel.to_entity)
            if not child_table:
                continue

            fk_col_name = f"{rel.from_entity.lower()}_id"
            parent_table = tables.get(rel.from_entity)
            parent_table_name = parent_table.table_name if parent_table else rel.from_entity.lower() + "s"

            existing_col_names = [c.name for c in child_table.columns]
            if fk_col_name not in existing_col_names:
                child_table.columns.append(ColumnSpec(
                    name=fk_col_name,
                    type=ColumnType.UUID,
                    primary_key=False,
                    nullable=not rel.cascade_delete,
                    unique=False,
                    foreign_key=f"{parent_table_name}.id"
                ))
            else:
                # Column already exists — update it to set foreign_key reference
                for col in child_table.columns:
                    if col.name == fk_col_name and not col.foreign_key:
                        col.foreign_key = f"{parent_table_name}.id"
                        break

        elif rel.cardinality in (Cardinality.MANY_TO_MANY, "N:M"):            # N:M — create or update junction table
            junction_name = rel.through_entity
            if not junction_name:
                junction_name = f"{rel.from_entity}{rel.to_entity}"

            # Junction table name in snake_case
            junction_table_name = junction_name.lower() + "s"

            if junction_name not in tables:
                # Create junction table with FK columns
                from_fk = f"{rel.from_entity.lower()}_id"
                to_fk = f"{rel.to_entity.lower()}_id"

                from_table = tables.get(rel.from_entity)
                to_table = tables.get(rel.to_entity)

                from_table_name = from_table.table_name if from_table else rel.from_entity.lower() + "s"
                to_table_name = to_table.table_name if to_table else rel.to_entity.lower() + "s"

                junction_columns = _build_base_columns() + [
                    ColumnSpec(
                        name=from_fk,
                        type=ColumnType.UUID,
                        nullable=False,
                        foreign_key=f"{from_table_name}.id"
                    ),
                    ColumnSpec(
                        name=to_fk,
                        type=ColumnType.UUID,
                        nullable=False,
                        foreign_key=f"{to_table_name}.id"
                    ),
                ]

                tables[junction_name] = TableSpec(
                    table_name=junction_table_name,
                    entity_name=junction_name,
                    columns=junction_columns
                )

    result = list(tables.values())

    logger.info(
        f"[schema_planner] Generated {len(result)} tables: "
        f"{[t.table_name for t in result]}"
    )

    return result