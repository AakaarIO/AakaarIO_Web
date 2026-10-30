# app/ace/errors.py

from __future__ import annotations


class AceError(Exception):
    """A refusal the caller can show. `extra` carries structured fields
    (required / available credits …) for the API response."""

    def __init__(self, code: str, message: str, status: int = 400, **extra):
        super().__init__(message)
        self.code, self.message, self.status, self.extra = code, message, status, extra

    def body(self) -> dict:
        return {"detail": self.message, "code": self.code, **self.extra}


class InsufficientCredits(AceError):
    def __init__(self, required: int, available: int):
        short = max(0, required - available)
        super().__init__(
            "INSUFFICIENT_CREDITS",
            f"This needs up to {required:,} credits and you have {available:,}. Add {short:,} more credits or upgrade to continue.",
            402, required_credits=required, available_credits=available, shortfall_credits=short,
        )


class BudgetExceeded(AceError):
    def __init__(self, task_id: str, reserved: int, used: int):
        super().__init__(
            "BUDGET_EXCEEDED",
            f"This task reached its approved budget of {reserved:,} credits. Approve more to continue.",
            402, task_id=task_id, reserved_credits=reserved, used_credits=used,
        )


class PolicyNotApproved(AceError):
    def __init__(self, version: str):
        super().__init__("CREDIT_POLICY_NOT_APPROVED",
                         "AI tools are paused: credit pricing hasn't been approved for this deployment yet.", 503,
                         policy_version=version)
