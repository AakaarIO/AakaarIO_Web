"""Offline stub for LLMProviderInterface — lets every agent run without a key."""
import json
import re
from app.core.llm import provider as _p


class FakeLLM:
    """Routes on the `agent` label and returns plausible structured payloads."""

    def __init__(self):
        self.calls: list[dict] = []

    async def complete(self, prompt, *, tier=None, system_instruction=None,
                       temperature=0.0, agent="unknown"):
        self.calls.append({"agent": agent, "prompt": prompt})
        return _p.LLMResponse(text=self._payload(agent, prompt), model="fake",
                              tier=tier or _p.ModelTier.MID, input_tokens=10,
                              output_tokens=10, attempts=1)

    async def complete_json(self, prompt, *, tier=None, system_instruction=None,
                            temperature=0.0, agent="unknown", validator=None,
                            max_parse_retries=1):
        self.calls.append({"agent": agent, "prompt": prompt})
        parsed = json.loads(self._payload(agent, prompt))
        return validator(parsed) if validator else parsed

    def _payload(self, agent: str, prompt: str) -> str:
        low = prompt.lower()

        if "intent_classifier" in agent:
            if "shop" in low or "store" in low or "product" in low or "cart" in low:
                t, c = "E_COMMERCE", 0.93
            elif "book" in low or "appointment" in low or "slot" in low:
                t, c = "BOOKING_SYSTEM", 0.9
            elif "parking" in low or "airbnb" in low or "marketplace" in low:
                t, c = "MARKETPLACE", 0.86
            elif "chat" in low or "message" in low:
                t, c = "REAL_TIME", 0.88
            else:
                t, c = "CRUD_APP", 0.91
            return json.dumps({"system_type": t, "confidence": c, "reasoning": "stub"})

        if "entity_extractor" in agent:
            if "e_commerce" in low or "product" in low or "shop" in low:
                ents = [
                    {"name": "Product", "attributes": [
                        {"name": "name", "type": "str", "required": True, "unique": False},
                        {"name": "price", "type": "float", "required": True, "unique": False}]},
                    {"name": "Order", "attributes": [
                        {"name": "status", "type": "str", "required": True, "unique": False}]},
                ]
            elif "booking" in low or "appointment" in low:
                ents = [
                    {"name": "Booking", "attributes": [
                        {"name": "starts_at", "type": "datetime", "required": True, "unique": False}]},
                    {"name": "Service", "attributes": [
                        {"name": "name", "type": "str", "required": True, "unique": False}]},
                ]
            else:
                ents = [
                    {"name": "Customer", "attributes": [
                        {"name": "email", "type": "str", "required": True, "unique": True},
                        {"name": "company", "type": "str", "required": False, "unique": False}]},
                    {"name": "Deal", "attributes": [
                        {"name": "amount", "type": "float", "required": True, "unique": False}]},
                ]
            return json.dumps({"entities": ents})

        if "relationship_mapper" in agent:
            names = re.findall(r"^- (\w+)$", prompt, re.MULTILINE)
            rels = []
            if "Order" in names and "Product" in names:
                rels.append({"from_entity": "Order", "to_entity": "Product",
                             "cardinality": "N:M", "through_entity": "OrderItem",
                             "cascade_delete": False})
            if "Customer" in names and "Deal" in names:
                rels.append({"from_entity": "Customer", "to_entity": "Deal",
                             "cardinality": "1:N", "through_entity": None,
                             "cascade_delete": True})
            return json.dumps({"relationships": rels})

        # Backend Agent — multi-file TypeScript response
        if "generate all backend files" in low or "---file_separator---" in low:
            return (
                "```typescript\n// FILE: src/routes/items.ts\n"
                "import { Router } from 'express';\nconst r = Router();\n"
                "r.get('/items', getItems);\nexport default r;\n```\n"
                "---FILE_SEPARATOR---\n"
                "```typescript\n// FILE: src/controllers/itemController.ts\n"
                "export async function getItems(req, res) {\n  try { res.json([]); }\n"
                "  catch (e) { res.status(500).json({ error: 'failed' }); }\n}\n```\n"
                "---FILE_SEPARATOR---\n"
                "```typescript\n// FILE: prisma/schema.prisma\n"
                "model Item { id String @id @default(uuid()) name String }\n```"
            )

        # Frontend Agent — a single JSX component
        if "generatedcomponent" in low:
            return (
                "```jsx\nfunction GeneratedComponent() {\n"
                "  const [n, setN] = React.useState(0);\n"
                "  return (\n"
                "    <div className=\"bg-[#ffffff] text-[#1d1d1f] p-[80px]\">\n"
                "      <h1 className=\"text-[56px] font-semibold tracking-[-0.28px]\">Dashboard</h1>\n"
                "      <button className=\"bg-[#0066cc] text-white rounded-full px-[22px] py-[11px]\"\n"
                "        onClick={() => setN(n + 1)}>Learn more</button>\n"
                "    </div>\n  );\n}\n```"
            )

        return "{}"


def install() -> FakeLLM:
    """Patch the singleton every agent imports. Returns the fake for assertions."""
    fake = FakeLLM()
    _p.llm.complete = fake.complete           # type: ignore[assignment]
    _p.llm.complete_json = fake.complete_json # type: ignore[assignment]
    return fake
