# app/ace/seed.py
# Initial ACE configuration, inserted once by migrate.seed(). These are the
# brief's PLANNING ASSUMPTIONS (Doc/Aakaario_Pricing_Architecture.xlsx, 'Inputs',
# checked 19 Sep 2026): verified=False until someone checks the vendor page and
# publishes a verified version through the admin API.
#
# Unit: pico-USD per token. $X per 1M tokens = X × 1e6 pico-USD per token.

from __future__ import annotations


def _per_m(usd_per_million: str) -> int:
    from decimal import Decimal

    return int(Decimal(usd_per_million) * 1_000_000)


_P = "2026-09-19-planning"
_NOTE = "Planning assumption from the pricing workbook; not a verified vendor price."

MODEL_PRICES = [
    {"provider": "anthropic", "model": "claude-haiku-4-5", "version": _P, "fresh_input_pico_per_token": _per_m("1.00"),
     "cached_input_pico_per_token": _per_m("0.10"), "output_pico_per_token": _per_m("5.00"), "note": _NOTE},
    {"provider": "anthropic", "model": "claude-sonnet-5", "version": _P, "fresh_input_pico_per_token": _per_m("2.00"),
     "cached_input_pico_per_token": _per_m("0.20"), "output_pico_per_token": _per_m("10.00"), "note": _NOTE},
    # Blended routing profiles: priced as models so a PROFILE cost basis can bill
    # every task at one reference rate whatever model served it.
    {"provider": "reference", "model": "routed", "version": _P, "fresh_input_pico_per_token": _per_m("1.84"),
     "cached_input_pico_per_token": _per_m("0.184"), "output_pico_per_token": _per_m("9.20"),
     "note": "Routed profile (Pro/Max/Enterprise): 40% Haiku, 52% Sonnet, 8% Opus. " + _NOTE},
    {"provider": "reference", "model": "lean", "version": _P, "fresh_input_pico_per_token": _per_m("1.40"),
     "cached_input_pico_per_token": _per_m("0.14"), "output_pico_per_token": _per_m("7.00"),
     "note": "Lean profile (Start/Starter): 60% Haiku, 40% Sonnet. " + _NOTE},
]

# The models AakaarIO actually calls. Without these rows every Gemini call was
# priced at the fallback (Claude Sonnet: $2 in / $10 out per 1M) — several
# times Gemini's real price, so customers were overcharged for every task.
# Source: Google's Gemini API pricing page (paid tier), read 24 Nov 2026.
# "-latest" aliases are hot-swapped by Google; the current Flash-Lite generation
# (gemini-3.5-flash-lite) is listed at $0.30 in / $0.03 cached / $2.50 out
# (output includes thinking tokens). verified=False until an admin confirms it.
_G = "2026-11-24-google-pricing-page"
_GNOTE = "Google Gemini API paid tier, pricing page 24 Nov 2026 (output includes thinking). Verify before approval."
MODEL_PRICES += [
    {"provider": "google", "model": "gemini-flash-lite-latest", "version": _G, "fresh_input_pico_per_token": _per_m("0.30"),
     "cached_input_pico_per_token": _per_m("0.03"), "output_pico_per_token": _per_m("2.50"),
     "note": "Alias; priced as gemini-3.5-flash-lite. " + _GNOTE},
    {"provider": "google", "model": "gemini-3.5-flash-lite", "version": _G, "fresh_input_pico_per_token": _per_m("0.30"),
     "cached_input_pico_per_token": _per_m("0.03"), "output_pico_per_token": _per_m("2.50"), "note": _GNOTE},
    {"provider": "google", "model": "gemini-2.5-flash", "version": _G, "fresh_input_pico_per_token": _per_m("0.30"),
     "cached_input_pico_per_token": _per_m("0.03"), "output_pico_per_token": _per_m("2.50"), "note": _GNOTE},
    {"provider": "google", "model": "gemini-2.5-flash-lite", "version": _G, "fresh_input_pico_per_token": _per_m("0.10"),
     "cached_input_pico_per_token": _per_m("0.01"), "output_pico_per_token": _per_m("0.40"), "note": _GNOTE},
]
# OpenRouter ":free" models (the default Arix model is one) cost nothing; they're
# priced at zero in app/ace/config.price_for rather than with the fallback.

FX = {"base": "USD", "quote": "INR", "rate_micro": 96_000_000, "version": "fx-2026-09-19-planning",
      "note": "Planning rate ₹96 per USD (workbook 'Inputs'). Mid-market was ₹95.95 on 19 Sep 2026."}

POLICY = {
    "version": "credit-policy-2026-10-draft",
    # ₹1.29 of measured model cost = 1 credit: the workbook's blended routed cost per credit.
    "inr_per_credit_pico": 1_290_000_000_000,
    "min_credits_per_task": 1,
    "rounding": "CEIL",
    "cost_basis": "ACTUAL",
    "basis_profile": "reference/routed",
    "fallback_price": "anthropic/claude-sonnet-5",
    "reservation_ttl_minutes": 30,
    "failure_policy": {
        "user_cancel": "CHARGE_USAGE",       # the user stopped it: pay for what ran
        "budget_exceeded": "CHARGE_USAGE",   # stopped at the authorised ceiling
        "partial_failure": "CHARGE_USAGE",   # some output delivered, then an error
        "platform_failure": "REFUND_ALL",    # our bug or outage: no charge
        "provider_failure": "REFUND_ALL",    # model error / no usable output: no charge
        "uncertain_usage": "ABSORB",         # timeout with unknown usage: we absorb it
    },
    "status": "DRAFT",
    "note": "DRAFT — not approved for production settlement. The brief's reference values "
            "(2/₹2.70, 10/₹12, 28/₹35, 70/₹94) are not a uniform ₹1.29/credit; see docs/ace/CREDIT_CALCULATION.md.",
}
