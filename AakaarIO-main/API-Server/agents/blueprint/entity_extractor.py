# agents/blueprint/entity_extractor.py
# BP-T02 — Entity Extractor Sub-module
# Purpose: Identify every domain entity and its attributes from user request.
# Uses Gemini Flash for reliability on relationships.
# Acceptance criteria:
#   - 'Customer management system' → Customer, User, Contact extracted
#   - Implied entities carry is_implied=True
#   - 10-entity extraction completes in under 8 seconds

import json
import logging
from models.blueprint import EntitySpec, AttributeSpec, SystemType
from utils.llm_provider import LLMProviderInterface
from utils.prompt_safety import wrap_user_input, get_safety_system_instruction

logger = logging.getLogger("entity_extractor")

SYSTEM_PROMPT = get_safety_system_instruction() + """

You are an Entity Extractor for a software generation system.
Your job is to identify ALL domain entities needed for the described system.

Rules for extraction:
1. Extract EXPLICIT entities — directly mentioned in the request
2. Extract IMPLIED entities — every system needs these even if not mentioned:
   - Always include User entity (every system has users)
   - Include Transaction/Payment if money is involved
   - Include Category if products/items are involved
   - Include Notification if real-time features exist
3. Name all entities in PascalCase (e.g. CustomerOrder, not customer_order)
4. table_name must be snake_case plural (e.g. customer_orders)
5. Every entity needs these base attributes: id (UUID), created_at, updated_at
6. Mark join/bridge entities (like OrderItem) as is_core=false
7. Mark implied entities as is_implied=true

Return ONLY valid JSON array in this exact format:
[
  {
    "name": "Customer",
    "table_name": "customers",
    "is_core": true,
    "is_implied": false,
    "attributes": [
      {"name": "id", "type": "UUID", "required": true, "unique": true},
      {"name": "email", "type": "str", "required": true, "unique": true},
      {"name": "name", "type": "str", "required": true, "unique": false},
      {"name": "created_at", "type": "datetime", "required": true, "unique": false},
      {"name": "updated_at", "type": "datetime", "required": true, "unique": false}
    ]
  }
]
"""


async def extract_entities(
    user_request: str,
    system_type: SystemType,
    user_id: str = "anonymous"
) -> list[EntitySpec]:
    """
    Extracts all domain entities from user request.

    Args:
        user_request: raw user description
        system_type: classified system type from BP-T01
        user_id: for security logging

    Returns:
        List of EntitySpec objects

    Raises:
        ValueError if extraction fails
    """
    llm = LLMProviderInterface()
    safe_input = wrap_user_input(user_request, user_id=user_id)

    prompt = f"""Extract all domain entities for this {system_type.value} system.

{safe_input}

Remember to:
- Always include a User entity (is_implied=true if not mentioned)
- Include all entities needed to build a complete working system
- Use PascalCase for entity names
- Use snake_case plural for table names
- Include id, created_at, updated_at on every entity

Return ONLY a JSON array of entity objects."""

    try:
        result = await llm.generate_json(
            prompt=prompt,
            system_instruction=SYSTEM_PROMPT,
            temperature=0.2
        )

        if not isinstance(result, list):
            raise ValueError(f"Expected list, got {type(result)}")

        entities = []
        for item in result:
            # Build attributes
            attributes = []
            for attr in item.get("attributes", []):
                attributes.append(AttributeSpec(
                    name=attr.get("name", ""),
                    type=attr.get("type", "str"),
                    required=attr.get("required", True),
                    unique=attr.get("unique", False),
default=str(attr.get("default")) if attr.get("default") is not None and attr.get("default") is not False else None                ))

            entity = EntitySpec(
                name=item.get("name", ""),
                table_name=item.get("table_name", ""),
                attributes=attributes,
                is_core=item.get("is_core", True),
                is_implied=item.get("is_implied", False)
            )
            entities.append(entity)

        # Ensure User entity always exists
        entity_names = [e.name for e in entities]
        if "User" not in entity_names:
            logger.info("[entity_extractor] Adding implied User entity")
            entities.append(EntitySpec(
                name="User",
                table_name="users",
                is_core=True,
                is_implied=True,
                attributes=[
                    AttributeSpec(name="id", type="UUID", required=True, unique=True),
                    AttributeSpec(name="email", type="str", required=True, unique=True),
                    AttributeSpec(name="password_hash", type="str", required=True),
                    AttributeSpec(name="created_at", type="datetime", required=True),
                    AttributeSpec(name="updated_at", type="datetime", required=True),
                ]
            ))

        logger.info(
            f"[entity_extractor] Extracted {len(entities)} entities: "
            f"{[e.name for e in entities]}"
        )

        return entities

    except Exception as e:
        logger.error(f"[entity_extractor] Failed: {e}")
        raise ValueError(f"Entity extraction failed: {e}")