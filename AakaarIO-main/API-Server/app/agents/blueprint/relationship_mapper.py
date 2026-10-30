# app/agents/blueprint/relationship_mapper.py
# BP-T03 — Relationship Mapper.
# Determine cardinality between entity pairs so foreign keys can be generated.
# This is structural reasoning, not creative work -> CHEAP tier.
#
# Guarantees on return:
#   * every N:M has a bridge entity (created if the model didn't supply one)
#   * every FK target resolves to a real entity (dangling refs are dropped)
#   * a circular cascade-delete chain raises RelationshipError

import logging

from app.core.llm.provider import llm, ModelTier, LLMError
from .schemas import (
    AttributeSpec, EntitySpec, RelationshipError, RelationshipSpec, to_pascal,
)

log = logging.getLogger("aakaario.blueprint.relationships")

SYSTEM_PROMPT = """You map relationships between data entities.

Given a list of entity names, return JSON ONLY in this shape:
{"relationships": [
  {"from_entity": "User", "to_entity": "Order", "cardinality": "1:N",
   "through_entity": null, "cascade_delete": true}
]}

Rules:
- cardinality must be exactly one of: "1:1", "1:N", "N:M"
- For "1:N", from_entity is the PARENT (the one side), to_entity is the CHILD (the many side)
- For "N:M", supply a through_entity name (a bridge/join entity, e.g. OrderItem)
- cascade_delete=true only when deleting the parent should delete the children
- Only relate entities that appear in the supplied list
- Do not invent entities other than through_entity bridges
"""


def _bridge_name(a: str, b: str) -> str:
    return to_pascal(f"{a}{b}", singular=True)


def _detect_cycles(rels: list[RelationshipSpec]) -> list[list[str]]:
    """
    Find circular cascade-delete chains (A -> B -> C -> A). Only cascading
    edges matter: a non-cascading cycle is a legitimate modelling pattern
    (e.g. User.manager_id), but a cascading cycle would delete the graph.
    """
    graph: dict[str, list[str]] = {}
    for r in rels:
        if r.cascade_delete:
            graph.setdefault(r.from_entity, []).append(r.to_entity)

    cycles: list[list[str]] = []
    WHITE, GREY, BLACK = 0, 1, 2
    colour: dict[str, int] = {}

    def visit(node: str, stack: list[str]) -> None:
        colour[node] = GREY
        stack.append(node)
        for nxt in graph.get(node, []):
            state = colour.get(nxt, WHITE)
            if state == GREY:
                cycles.append(stack[stack.index(nxt):] + [nxt])
            elif state == WHITE:
                visit(nxt, stack)
        stack.pop()
        colour[node] = BLACK

    for node in list(graph):
        if colour.get(node, WHITE) == WHITE:
            visit(node, [])
    return cycles


async def map_relationships(entities: list[EntitySpec]) -> tuple[list[RelationshipSpec], list[EntitySpec]]:
    """
    Returns (relationships, entities) — entities may gain auto-created bridge
    entities for N:M relationships.

    Raises RelationshipError on a circular cascade-delete chain.
    """
    if len(entities) < 2:
        return [], entities

    names = [e.name for e in entities]
    prompt = (
        "Entities:\n" + "\n".join(f"- {n}" for n in names) +
        "\n\nReturn the relationships JSON now:"
    )

    raw_rels: list[dict] = []
    try:
        data = await llm.complete_json(
            prompt,
            tier=ModelTier.CHEAP,
            system_instruction=SYSTEM_PROMPT,
            temperature=0.0,
            agent="blueprint.relationship_mapper",
        )
        raw_rels = data.get("relationships") or []
    except LLMError as e:
        log.warning("relationship mapping failed, inferring User ownership only: %s", e)

    known = {e.name: e for e in entities}
    relationships: list[RelationshipSpec] = []
    seen: set[tuple[str, str, str]] = set()

    for raw in raw_rels:
        # Normalise names before validating so 'orders' matches 'Order'.
        frm = to_pascal(str(raw.get("from_entity", "")), singular=True)
        to = to_pascal(str(raw.get("to_entity", "")), singular=True)
        card = str(raw.get("cardinality", "1:N")).upper().replace("ONE", "1").replace("MANY", "N")

        if card not in ("1:1", "1:N", "N:M"):
            log.warning("dropping relationship with bad cardinality %r", raw.get("cardinality"))
            continue

        # BP-T03 acceptance: every FK target must resolve to a real entity.
        if frm not in known or to not in known:
            log.warning("dropping relationship with dangling entity: %s -> %s", frm, to)
            continue
        if frm == to and card == "N:M":
            log.warning("dropping self-referential N:M on %s", frm)
            continue

        through = raw.get("through_entity")
        if card == "N:M":
            through = to_pascal(str(through), singular=True) if through else _bridge_name(frm, to)
            if through not in known:
                bridge = EntitySpec(
                    name=through,
                    attributes=[AttributeSpec(name="quantity", type="int", required=False)],
                    is_implied=True,
                    is_join=True,
                )
                known[bridge.name] = bridge
                log.info("auto-created bridge entity %s for %s<->%s", bridge.name, frm, to)
        else:
            through = None

        dedupe = (frm, to, card)
        if dedupe in seen:
            continue
        seen.add(dedupe)

        try:
            relationships.append(RelationshipSpec(
                from_entity=frm, to_entity=to, cardinality=card,  # type: ignore[arg-type]
                through_entity=through,
                cascade_delete=bool(raw.get("cascade_delete", False)),
            ))
        except Exception as e:
            log.warning("dropping invalid relationship %r: %s", raw, e)

    # Guarantee User ownership so generated apps are always multi-tenant-safe.
    if "User" in known:
        owned = {r.to_entity for r in relationships if r.from_entity == "User"}
        for ent in list(known.values()):
            if ent.name in ("User", "Session") or ent.is_join or ent.name in owned:
                continue
            if any(r.to_entity == ent.name for r in relationships):
                continue  # already a child of something
            relationships.append(RelationshipSpec(
                from_entity="User", to_entity=ent.name, cardinality="1:N", cascade_delete=True,
            ))

    cycles = _detect_cycles(relationships)
    if cycles:
        raise RelationshipError(
            "circular cascade-delete chain detected: "
            + "; ".join(" -> ".join(c) for c in cycles)
        )

    return relationships, list(known.values())
