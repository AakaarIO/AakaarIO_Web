# app/ace/calc.py
# The credit arithmetic, pure and integer-only (no floats anywhere money moves).
#
#   invocation cost (pico-USD) = fresh × p_fresh + cached × p_cached + output × p_out   (exact)
#   task cost (pico-USD)       = Σ invocations                                          (exact)
#   task cost (pico-INR)       = task USD × FX, rounded half-up ONCE at pico precision
#   task credits               = ceil(task INR / ₹ per credit), at least the policy minimum,
#                                rounded ONCE per task — never per invocation
#
# Agents and retries are already in the sum (each is its own invocation), so
# nothing here multiplies by agent count or retry count.

from __future__ import annotations

from dataclasses import dataclass

PICO = 10**12
MICRO = 10**6


@dataclass(frozen=True)
class Rates:
    fresh: int     # pico-USD per token
    cached: int
    output: int


def invocation_cost_pico(fresh: int, cached: int, output: int, rates: Rates) -> int:
    if min(fresh, cached, output) < 0:
        raise ValueError("token counts can't be negative")
    return fresh * rates.fresh + cached * rates.cached + output * rates.output


def usd_to_inr_pico(usd_pico: int, fx_micro: int) -> int:
    """pico-USD × (INR per USD × 1e6) / 1e6, rounded half-up at 1e-12 INR."""
    num = usd_pico * fx_micro
    return (num + MICRO // 2) // MICRO


def credits_for(inr_pico: int, inr_per_credit_pico: int, min_credits: int = 1, rounding: str = "CEIL") -> int:
    if inr_per_credit_pico <= 0:
        raise ValueError("₹ per credit must be positive")
    if rounding != "CEIL":
        raise ValueError(f"unsupported rounding {rounding!r}")
    if inr_pico <= 0:
        return 0
    return max(min_credits, -(-inr_pico // inr_per_credit_pico))


def fmt_usd(pico: int) -> str:
    """Display only."""
    from decimal import Decimal

    return f"{Decimal(pico) / PICO:.6f}"


def fmt_inr(pico: int) -> str:
    from decimal import Decimal

    return f"{Decimal(pico) / PICO:.4f}"
