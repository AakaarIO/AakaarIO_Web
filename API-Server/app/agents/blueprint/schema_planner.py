# app/agents/blueprint/schema_planner.py
# BP-T05 — Schema Planner.
# Turn entities + relationships into table definitions. Deterministic, no LLM.
#
# Every table gets: UUID `id` primary key, `created_at`, `updated_at`.
# Every 1:N puts an FK on the CHILD table. Every N:M gets a junction table.

import logging

from .schemas import (
    ColumnSpec, EntitySpec, PlanConstraints, RelationshipSpec, TableSpec, to_snake,
)

log = logging.getLogger("aakaario.blueprint.schema")

# EntitySpec attribute type -> Prisma scalar
TYPE_MAP: dict[str, str] = {
    "str": "String",
    "text": "String",
    "int": "Int",
    "float": "Float",
    "bool": "Boolean",
    "datetime": "DateTime",
    "UUID": "String",
    "json": "Json",
}

RESERVED = {"id", "created_at", "updated_at"}


def _fk_column(target_entity: str) -> ColumnSpec:
    return ColumnSpec(
        name=f"{to_snake(target_entity)}_id",
        type="String",
        is_foreign_key=True,
        references=to_snake(target_entity),
        nullable=False,
    )


def _base_columns() -> list[ColumnSpec]:
    return [
        ColumnSpec(name="id", type="String", is_primary=True, unique=True),
        ColumnSpec(name="created_at", type="DateTime"),
        ColumnSpec(name="updated_at", type="DateTime"),
    ]


def plan_schema(
    entities: list[EntitySpec],
    relationships: list[RelationshipSpec],
    plan_config: PlanConstraints | None = None,
) -> tuple[list[TableSpec], list[str]]:
    """
    Returns (tables, warnings).

    Validated on the way out: no duplicate column names, no FK pointing at a
    table that does not exist.
    """
    plan_config = plan_config or PlanConstraints()
    warnings: list[str] = []

    tables: dict[str, TableSpec] = {}

    # ── one table per entity ───────────────────────────────────────────────
    for ent in entities:
        table_name = to_snake(ent.name)
        columns = _base_columns()
        taken = {c.name for c in columns}

        for attr in ent.attributes:
            col_name = to_snake(attr.name)
            if col_name in RESERVED or col_name in taken:
                continue  # never let a model-supplied field shadow the base columns
            taken.add(col_name)
            columns.append(ColumnSpec(
                name=col_name,
                type=TYPE_MAP.get(attr.type, "String"),
                nullable=not attr.required,
                unique=attr.unique,
            ))

        tables[table_name] = TableSpec(name=table_name, columns=columns, entity=ent.name)

    # ── foreign keys ───────────────────────────────────────────────────────
    for rel in relationships:
        parent = to_snake(rel.from_entity)
        child = to_snake(rel.to_entity)

        if rel.cardinality in ("1:N", "1:1"):
            target = tables.get(child)
            if target is None or parent not in tables:
                warnings.append(
                    f"skipped FK {parent} -> {child}: table missing"
                )
                continue
            fk = _fk_column(rel.from_entity)
            if fk.name not in target.column_names:
                if rel.cardinality == "1:1":
                    fk.unique = True
                target.columns.append(fk)

        elif rel.cardinality == "N:M":
            bridge_entity = rel.through_entity or f"{rel.from_entity}{rel.to_entity}"
            bridge = to_snake(bridge_entity)

            if bridge not in tables:
                tables[bridge] = TableSpec(
                    name=bridge, columns=_base_columns(), entity=bridge_entity,
                )

            bridge_table = tables[bridge]
            for side in (rel.from_entity, rel.to_entity):
                fk = _fk_column(side)
                if fk.name not in bridge_table.column_names:
                    bridge_table.columns.append(fk)

    # ── validate ───────────────────────────────────────────────────────────
    for table in tables.values():
        names = table.column_names
        dupes = {n for n in names if names.count(n) > 1}
        if dupes:
            warnings.append(f"table {table.name} had duplicate columns {sorted(dupes)} — deduplicated")
            seen: set[str] = set()
            deduped: list[ColumnSpec] = []
            for col in table.columns:
                if col.name in seen:
                    continue
                seen.add(col.name)
                deduped.append(col)
            table.columns = deduped

        for col in table.columns:
            if col.is_foreign_key and col.references not in tables:
                warnings.append(
                    f"dropped orphaned FK {table.name}.{col.name} -> {col.references} (no such table)"
                )
            # orphaned FKs are removed below

        table.columns = [
            c for c in table.columns
            if not (c.is_foreign_key and c.references not in tables)
        ]

    # ── enforce the table budget ───────────────────────────────────────────
    result = list(tables.values())
    if len(result) > plan_config.max_db_tables:
        warnings.append(
            f"table budget {plan_config.max_db_tables} exceeded "
            f"({len(result)} tables) — truncated"
        )
        # Keep 'user' first, then the rest in order.
        result.sort(key=lambda t: (t.name != "user",))
        result = result[:plan_config.max_db_tables]

    for w in warnings:
        log.warning("[schema_planner] %s", w)

    return result, warnings


def to_prisma(tables: list[TableSpec]) -> str:
    """Render the TableSpec list as a Prisma schema (for the Backend Agent)."""
    lines = [
        'generator client {\n  provider = "prisma-client-js"\n}\n',
        'datasource db {\n  provider = "postgresql"\n  url      = env("DATABASE_URL")\n}\n',
    ]
    for table in tables:
        model = "".join(p.capitalize() for p in table.name.split("_"))
        lines.append(f"model {model} {{")
        for col in table.columns:
            attrs = []
            if col.is_primary:
                attrs.append("@id @default(uuid())")
            if col.name == "created_at":
                attrs.append("@default(now())")
            if col.name == "updated_at":
                attrs.append("@updatedAt")
            if col.unique and not col.is_primary:
                attrs.append("@unique")
            optional = "?" if col.nullable and not col.is_primary else ""
            suffix = (" " + " ".join(attrs)) if attrs else ""
            lines.append(f"  {col.name} {col.type}{optional}{suffix}")
        lines.append("}\n")
    return "\n".join(lines)
