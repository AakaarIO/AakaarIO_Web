# agents/blueprint/intent_classifier.py
# BP-T01 — Intent Classifier Sub-module
# Purpose: Classify user's plain-English request into one SystemType.
# Uses Gemini Flash (fast + cheap) — this is a simple classification task.
# Acceptance criteria:
#   - 'Build me a CRM' → CRUD_APP with confidence > 0.85
#   - 'Airbnb for parking spots' → MARKETPLACE with confidence > 0.75
#   - confidence < 0.6 → always returns OTHER + warning log

import json
import logging
from models.blueprint import SystemType, IntentClassification
from utils.llm_provider import LLMProviderInterface
from utils.prompt_safety import wrap_user_input, get_safety_system_instruction

logger = logging.getLogger("intent_classifier")


SYSTEM_PROMPT = get_safety_system_instruction() + """

You are an Intent Classifier for a software generation system.
Your ONLY job is to classify a user's request into exactly ONE system type.

The 10 valid system types are:
- CRUD_APP: basic create/read/update/delete app (CRM, inventory, contacts, notes)
- MARKETPLACE: two-sided platform connecting buyers and sellers (Airbnb, Uber, Etsy)
- SAAS_DASHBOARD: subscription software with dashboards and analytics (Notion, Linear, Vercel)
- E_COMMERCE: online store with products, cart, checkout (Shopify store, Amazon clone)
- BOOKING_SYSTEM: scheduling and reservations (Calendly, hotel booking, doctor appointments)
- FORM_HEAVY: data collection and forms (survey tool, job application, onboarding flow)
- REAL_TIME: live updates and messaging (chat app, live notifications, collaborative editing)
- LOGISTICS: tracking and delivery management (shipping tracker, fleet management)
- SOCIAL_PLATFORM: social networking and content sharing (Twitter clone, Instagram, Reddit)
- OTHER: does not fit any of the above categories

Return ONLY valid JSON in this exact format:
{
  "system_type": "CRUD_APP",
  "confidence": 0.92,
  "reasoning": "This is a CRM which is a classic CRUD application for managing contacts and deals"
}

Rules:
- confidence must be between 0.0 and 1.0
- if confidence < 0.6, always set system_type to "OTHER"
- reasoning must be one sentence explaining your choice
- return ONLY the JSON object, nothing else
"""


async def classify_intent(
    user_request: str,
    user_id: str = "anonymous"
) -> IntentClassification:
    """
    Classifies user request into one SystemType.

    Args:
        user_request: raw user description e.g. "Build me a CRM"
        user_id: for security logging

    Returns:
        IntentClassification with system_type, confidence, reasoning

    Raises:
        ValueError if response cannot be parsed
    """
    llm = LLMProviderInterface()

    # Wrap user input safely — prevents prompt injection
    safe_input = wrap_user_input(user_request, user_id=user_id)

    prompt = f"""Classify this software requirement into exactly one system type.

{safe_input}

Return ONLY a JSON object with system_type, confidence, and reasoning."""

    try:
        result = await llm.generate_json(
            prompt=prompt,
            system_instruction=SYSTEM_PROMPT,
            temperature=0.1  # very low — classification must be deterministic
        )

        # Validate confidence threshold
        confidence = float(result.get("confidence", 0.0))
        system_type_str = result.get("system_type", "OTHER")

        if confidence < 0.6:
            logger.warning(
                f"[intent_classifier] Low confidence {confidence:.2f} "
                f"for input='{user_request[:50]}' — defaulting to OTHER"
            )
            system_type_str = "OTHER"

        # Validate system_type is one of our enum values
        try:
            system_type = SystemType(system_type_str)
        except ValueError:
            logger.warning(
                f"[intent_classifier] Unknown system_type '{system_type_str}' — defaulting to OTHER"
            )
            system_type = SystemType.OTHER
            confidence = 0.5

        classification = IntentClassification(
            system_type=system_type,
            confidence=confidence,
            reasoning=result.get("reasoning", "No reasoning provided")
        )

        logger.info(
            f"[intent_classifier] '{user_request[:50]}' → "
            f"{classification.system_type} ({classification.confidence:.2f})"
        )

        return classification

    except Exception as e:
        logger.error(f"[intent_classifier] Failed: {e}")
        raise ValueError(f"Intent classification failed: {e}")