# agents/blueprint/relationship_mapper.py
# BP-T03 — Relationship Mapper Sub-module
# Purpose: Determine cardinality between every entity pair.
# Uses Gemini Flash — structural reasoning, not creative work.
# Acceptance criteria:
#   - Order ↔ Product (N:M) → generates OrderItem join entity
#   - Circular references raise RelationshipError
#   - Every FK target resolves to a real entity

import logging
from models.blueprint import EntitySpec, RelationshipSpec, Cardinality
from utils.llm_provider import LLMProviderInterface
from utils.prompt_safety import wrap_user_input, get_safety_system_instruction

logger = logging.getLogger("relationship_mapper")


class RelationshipError(Exception):
    """Raised when circular foreign key references are detected."""
    pass


SYSTEM_PROMPT = get_safety_system_instruction() + """

You are a Database Relationship Mapper for a software generation system.
Your job is to determine how entities relate to each other.

Cardinality types:
- "1:1" — one record relates to exactly one other (User ↔ Profile)
- "1:N" — one record relates to many others (User → Orders)
- "N:M" — many records relate to many others (Order ↔ Products)

Rules:
1. For every N:M relationship, set through_entity to the join table name (e.g. "OrderItem")
2. Set cascade_delete=true when child records should be deleted with parent
3. Every relationship must have from_entity and to_entity matching exact entity names
4. Only create relationships between entities that actually need to be linked

Return ONLY valid JSON array in this exact format:
[
  {
    "from_entity": "User",
    "to_entity": "Order",
    "cardinality": "1:N",
    "through_entity": null,
    "cascade_delete": true
  },
  {
    "from_entity": "Order",
    "to_entity": "Product",
    "cardinality": "N:M",
    "through_entity": "OrderItem",
    "cascade_delete": true
  }
]
"""


def _detect_circular_references(
    relationships: list[RelationshipSpec],
    entities: list[EntitySpec]
) -> None:
    """
    Detects circular foreign key references using DFS.
    Only checks 1:1 relationships for circularity.
    1:N relationships are directional and not circular by nature.
    A → B → C → A in 1:1 relationships raises RelationshipError.
    """
    # Only 1:1 relationships can create true circular FK dependencies
    graph: dict[str, list[str]] = {e.name: [] for e in entities}

    for rel in relationships:
        if rel.cardinality == Cardinality.ONE_TO_ONE:
            graph[rel.from_entity].append(rel.to_entity)

    visited = set()
    rec_stack = set()

    def has_cycle(node: str) -> bool:
        visited.add(node)
        rec_stack.add(node)

        for neighbor in graph.get(node, []):
            if neighbor not in visited:
                if has_cycle(neighbor):
                    return True
            elif neighbor in rec_stack:
                return True

        rec_stack.discard(node)
        return False

    for entity in entities:
        if entity.name not in visited:
            if has_cycle(entity.name):
                raise RelationshipError(
                    f"Circular foreign key reference detected involving '{entity.name}'. "
                    f"Check relationships: {[(r.from_entity, r.to_entity) for r in relationships]}"
                )


def _validate_fk_targets(
    relationships: list[RelationshipSpec],
    entity_names: set[str]
) -> None:
    """
    Ensures every FK target resolves to a real entity.
    No dangling references allowed.

    Raises:
        ValueError if a referenced entity doesn't exist
    """
    for rel in relationships:
        if rel.from_entity not in entity_names:
            raise ValueError(
                f"Relationship references unknown entity '{rel.from_entity}'. "
                f"Known entities: {entity_names}"
            )
        if rel.to_entity not in entity_names:
            raise ValueError(
                f"Relationship references unknown entity '{rel.to_entity}'. "
                f"Known entities: {entity_names}"
            )


async def map_relationships(
    user_request: str,
    entities: list[EntitySpec],
    user_id: str = "anonymous"
) -> list[RelationshipSpec]:
    """
    Maps relationships between all entities.

    Args:
        user_request: original user description
        entities: list of EntitySpec from BP-T02
        user_id: for security logging

    Returns:
        List of RelationshipSpec objects

    Raises:
        RelationshipError if circular references detected
        ValueError if FK targets don't resolve
    """
    llm = LLMProviderInterface()
    safe_input = wrap_user_input(user_request, user_id=user_id)

    entity_list = "\n".join(
        f"- {e.name} (table: {e.table_name})"
        for e in entities
    )

    prompt = f"""Map the relationships between these entities for this system.

{safe_input}

Entities to map:
{entity_list}

Rules:
- For N:M relationships always specify through_entity (the join table name)
- Use exact entity names from the list above
- Set cascade_delete=true for child entities that should be deleted with parent

Return ONLY a JSON array of relationship objects."""

    try:
        result = await llm.generate_json(
            prompt=prompt,
            system_instruction=SYSTEM_PROMPT,
            temperature=0.1
        )

        if not isinstance(result, list):
            raise ValueError(f"Expected list, got {type(result)}")

        relationships = []
        entity_names = {e.name for e in entities}

        for item in result:
            # Skip relationships referencing unknown entities
            from_e = item.get("from_entity", "")
            to_e = item.get("to_entity", "")

            if from_e not in entity_names or to_e not in entity_names:
                logger.warning(
                    f"[relationship_mapper] Skipping unknown entity reference: "
                    f"{from_e} → {to_e}"
                )
                continue

            try:
                cardinality = Cardinality(item.get("cardinality", "1:N"))
            except ValueError:
                cardinality = Cardinality.ONE_TO_MANY

            rel = RelationshipSpec(
                from_entity=from_e,
                to_entity=to_e,
                cardinality=cardinality,
                through_entity=item.get("through_entity"),
cascade_delete=bool(item.get("cascade_delete") or False)            )
            relationships.append(rel)

        # Validate — no circular references
        _detect_circular_references(relationships, entities)

        # Validate — no dangling FK targets
        _validate_fk_targets(relationships, entity_names)

        logger.info(
            f"[relationship_mapper] Mapped {len(relationships)} relationships"
        )

        return relationships

    except RelationshipError:
        raise
    except Exception as e:
        logger.error(f"[relationship_mapper] Failed: {e}")
        raise ValueError(f"Relationship mapping failed: {e}")