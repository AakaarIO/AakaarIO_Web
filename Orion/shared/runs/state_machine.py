"""The one Run state machine every long-running operation is driven through.

    QUEUED ─▶ RUNNING ─┬─▶ SUCCESS          (terminal)
                       └─▶ FAILED ─▶ RETRYING ─▶ RUNNING

Exactly the transitions in the architecture document — no extras. A state this
module does not permit is a bug in the caller, not a case to be silently
tolerated, so illegal transitions raise rather than no-op.
"""

from __future__ import annotations

import enum
from collections.abc import Mapping
from types import MappingProxyType
from typing import Final


class RunState(str, enum.Enum):
    QUEUED = "QUEUED"
    RUNNING = "RUNNING"
    SUCCESS = "SUCCESS"
    FAILED = "FAILED"
    RETRYING = "RETRYING"


#: Legal successor states, keyed by current state.
ALLOWED_TRANSITIONS: Final[Mapping[RunState, frozenset[RunState]]] = MappingProxyType(
    {
        RunState.QUEUED: frozenset({RunState.RUNNING}),
        RunState.RUNNING: frozenset({RunState.SUCCESS, RunState.FAILED}),
        RunState.SUCCESS: frozenset(),
        RunState.FAILED: frozenset({RunState.RETRYING}),
        RunState.RETRYING: frozenset({RunState.RUNNING}),
    }
)

#: States from which a run can never move again.
TERMINAL_STATES: Final[frozenset[RunState]] = frozenset({RunState.SUCCESS})

#: States that mean "work is finished for now" (may still be retried).
SETTLED_STATES: Final[frozenset[RunState]] = frozenset({RunState.SUCCESS, RunState.FAILED})


class InvalidRunTransitionError(ValueError):
    """Raised when a caller attempts a transition the machine does not allow."""

    def __init__(self, current: RunState, requested: RunState) -> None:
        allowed = sorted(state.value for state in ALLOWED_TRANSITIONS[current])
        self.current = current
        self.requested = requested
        super().__init__(
            f"Cannot move run from {current.value} to {requested.value}; "
            f"allowed from {current.value}: {allowed or ['<terminal>']}"
        )


def can_transition(current: RunState, requested: RunState) -> bool:
    return requested in ALLOWED_TRANSITIONS[current]


def assert_transition(current: RunState, requested: RunState) -> None:
    """Raise `InvalidRunTransitionError` unless `current -> requested` is legal."""
    if not can_transition(current, requested):
        raise InvalidRunTransitionError(current, requested)


def is_terminal(state: RunState) -> bool:
    return state in TERMINAL_STATES


__all__ = [
    "ALLOWED_TRANSITIONS",
    "SETTLED_STATES",
    "TERMINAL_STATES",
    "InvalidRunTransitionError",
    "RunState",
    "assert_transition",
    "can_transition",
    "is_terminal",
]
