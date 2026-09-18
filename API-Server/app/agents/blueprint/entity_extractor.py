# app/agents/blueprint/entity_extractor.py
# BP-T02 — Entity Extractor.
# Identify every domain entity and its attributes. Uses the MID tier because
# entity/attribute reasoning is where a cheap model starts inventing fields.
#
# Also injects IMPLIED entities: every system with users needs User; every
# system with payments needs Transaction; each SystemType has a seed template.

import logging

from app.core.llm.provider import llm, ModelTier, LLMError
from app.utils.prompt_safety import safe_user_block, BOUNDARY_INSTRUCTION
from .schemas import AttributeSpec, EntitySpec, SystemType, to_pascal

log = logging.getLogger("aakaario.blueprint.entities")

SYSTEM_PROMPT = f"""You are a domain modeller. Extract the data entities implied by a
software requirement.

Return JSON ONLY, in this exact shape:
{{"entities": [
  {{"name": "Customer",
    "attributes": [{{"name": "email", "type": "str", "required": true, "unique": true}}],
    "is_implied": false,
    "is_join": false}}
]}}

Rules:
- `type` must be one of: str, int, float, bool, datetime, UUID, text, json
- Entity names are singular PascalCase (Customer, not customers)
- Do NOT include id / created_at / updated_at — those are added automatically
- Mark is_implied=true for entities the user did not name but the system needs
- Mark is_join=true for bridge entities that exist only to link two others
- Give each entity 3-8 meaningful attributes. Do not invent unrelated fields.

{BOUNDARY_INSTRUCTION}
"""

# Entities every system of a given type needs whether or not the user says so.
SEED_TEMPLATES: dict[SystemType, list[str]] = {
    SystemType.CRUD_APP: ["User", "Session"],
    SystemType.E_COMMERCE: ["User", "Product", "Cart", "CartItem", "Order", "OrderItem", "Address"],
    SystemType.BOOKING_SYSTEM: ["User", "Booking", "TimeSlot", "Availability"],
    SystemType.MARKETPLACE: ["User", "Listing", "Transaction", "Review"],
    SystemType.SAAS_DASHBOARD: ["User", "Organization", "Metric"],
    SystemType.SOCIAL_PLATFORM: ["User", "Post", "Comment", "Follow"],
    SystemType.FORM_HEAVY: ["User", "Form", "Submission"],
    SystemType.REAL_TIME: ["User", "Room", "Message"],
    SystemType.LOGISTICS: ["User", "Shipment", "Vehicle", "Route"],
    SystemType.OTHER: ["User"],
}

# Minimal attribute sets for seeded entities the model never described.
SEED_ATTRIBUTES: dict[str, list[tuple[str, str]]] = {
    "User": [("email", "str"), ("full_name", "str"), ("password_hash", "str"), ("role", "str")],
    "Session": [("token", "str"), ("expires_at", "datetime")],
    "Product": [("name", "str"), ("price", "float"), ("stock", "int"), ("description", "text")],
    "Cart": [("status", "str")],
    "CartItem": [("quantity", "int")],
    "Order": [("status", "str"), ("total", "float")],
    "OrderItem": [("quantity", "int"), ("unit_price", "float")],
    "Address": [("line1", "str"), ("city", "str"), ("postal_code", "str"), ("country", "str")],
    "Booking": [("starts_at", "datetime"), ("ends_at", "datetime"), ("status", "str")],
    "TimeSlot": [("starts_at", "datetime"), ("ends_at", "datetime"), ("is_booked", "bool")],
    "Availability": [("weekday", "int"), ("opens_at", "datetime"), ("closes_at", "datetime")],
    "Listing": [("title", "str"), ("price", "float"), ("status", "str")],
    "Transaction": [("amount", "float"), ("status", "str"), ("reference", "str")],
    "Review": [("rating", "int"), ("body", "text")],
    "Organization": [("name", "str"), ("plan", "str")],
    "Metric": [("key", "str"), ("value", "float"), ("recorded_at", "datetime")],
    "Post": [("body", "text"), ("published", "bool")],
    "Comment": [("body", "text")],
    "Follow": [("created_at_note", "str")],
    "Form": [("title", "str"), ("schema_json", "json")],
    "Submission": [("payload", "json"), ("submitted_at", "datetime")],
    "Room": [("name", "str"), ("is_private", "bool")],
    "Message": [("body", "text"), ("sent_at", "datetime")],
    "Shipment": [("tracking_number", "str"), ("status", "str")],
    "Vehicle": [("plate", "str"), ("capacity", "float")],
    "Route": [("origin", "str"), ("destination", "str"), ("distance_km", "float")],
}

# Keywords that force an extra implied entity regardless of system type.
KEYWORD_IMPLIES: list[tuple[tuple[str, ...], str]] = [
    (("payment", "pay", "checkout", "billing", "invoice", "stripe"), "Transaction"),
    (("notification", "notify", "alert", "email"), "Notification"),
    (("upload", "file", "attachment", "document", "image"), "FileAsset"),
]

EXTRA_ATTRIBUTES: dict[str, list[tuple[str, str]]] = {
    "Notification": [("channel", "str"), ("body", "text"), ("read", "bool")],
    "FileAsset": [("filename", "str"), ("url", "str"), ("size_bytes", "int")],
}


def _seed_entity(name: str) -> EntitySpec:
    attrs = SEED_ATTRIBUTES.get(name) or EXTRA_ATTRIBUTES.get(name) or [("name", "str")]
    return EntitySpec(
        name=name,
        attributes=[AttributeSpec(name=a, type=t) for a, t in attrs],  # type: ignore[arg-type]
        is_implied=True,
        is_join=name.endswith("Item"),
    )


async def extract_entities(
    user_input: str,
    system_type: SystemType,
    *,
    user_id: str | None = None,
) -> list[EntitySpec]:
    """
    Returns a deduplicated list[EntitySpec]. Never returns an empty list —
    falls back to the SystemType seed template if the model fails entirely.
    """
    prompt = (
        f"System type: {system_type.value}\n\n"
        f"Requirement:\n{safe_user_block(user_input, user_id)}\n\n"
        "Extract the entities as JSON now:"
    )

    extracted: list[EntitySpec] = []
    try:
        data = await llm.complete_json(
            prompt,
            tier=ModelTier.MID,
            system_instruction=SYSTEM_PROMPT,
            temperature=0.1,
            agent="blueprint.entity_extractor",
        )
        for raw in (data.get("entities") or []):
            try:
                extracted.append(EntitySpec(**raw))
            except Exception as e:  # skip a malformed entity, keep the rest
                log.warning("dropping malformed entity %r: %s", raw, e)
    except LLMError as e:
        log.warning("entity extraction failed, using seed template only: %s", e)

    # Merge: model output first (authoritative), then seeds, then keyword-implied.
    by_name: dict[str, EntitySpec] = {}
    for ent in extracted:
        by_name.setdefault(ent.name, ent)

    for seed_name in SEED_TEMPLATES.get(system_type, ["User"]):
        canonical = to_pascal(seed_name, singular=True)
        if canonical not in by_name:
            by_name[canonical] = _seed_entity(canonical)

    lowered = (user_input or "").lower()
    for keywords, implied in KEYWORD_IMPLIES:
        if any(k in lowered for k in keywords):
            canonical = to_pascal(implied, singular=True)
            if canonical not in by_name:
                by_name[canonical] = _seed_entity(canonical)

    return list(by_name.values())
