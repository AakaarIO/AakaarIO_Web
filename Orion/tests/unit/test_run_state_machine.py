"""The Run state machine (global_rule 5).

Acceptance: the machine permits exactly the documented transitions
QUEUED -> RUNNING -> SUCCESS | FAILED -> RETRYING -> RUNNING, and rejects
everything else rather than silently tolerating it.
"""

from __future__ import annotations

import itertools

import pytest

from shared.runs.state_machine import (
    ALLOWED_TRANSITIONS,
    InvalidRunTransitionError,
    RunState,
    assert_transition,
    can_transition,
    is_terminal,
)

LEGAL: set[tuple[RunState, RunState]] = {
    (RunState.QUEUED, RunState.RUNNING),
    (RunState.RUNNING, RunState.SUCCESS),
    (RunState.RUNNING, RunState.FAILED),
    (RunState.FAILED, RunState.RETRYING),
    (RunState.RETRYING, RunState.RUNNING),
}


@pytest.mark.parametrize(
    ("current", "target"), sorted(LEGAL, key=lambda p: (p[0].value, p[1].value))
)
def test_documented_transitions_are_allowed(current: RunState, target: RunState) -> None:
    assert can_transition(current, target)
    assert_transition(current, target)  # must not raise


@pytest.mark.parametrize(
    ("current", "target"),
    sorted(
        set(itertools.product(RunState, repeat=2)) - LEGAL,
        key=lambda p: (p[0].value, p[1].value),
    ),
)
def test_every_other_transition_is_rejected(current: RunState, target: RunState) -> None:
    """Exhaustive: all 25 pairs minus the 5 legal ones must raise."""
    assert not can_transition(current, target)
    with pytest.raises(InvalidRunTransitionError):
        assert_transition(current, target)


def test_success_is_terminal() -> None:
    assert is_terminal(RunState.SUCCESS)
    assert ALLOWED_TRANSITIONS[RunState.SUCCESS] == frozenset()


def test_failed_is_not_terminal_because_it_can_retry() -> None:
    # A failed run is recoverable; only SUCCESS ends the lifecycle.
    assert not is_terminal(RunState.FAILED)
    assert RunState.RETRYING in ALLOWED_TRANSITIONS[RunState.FAILED]


def test_retry_loop_is_reachable() -> None:
    """RUNNING -> FAILED -> RETRYING -> RUNNING closes the retry cycle."""
    state = RunState.RUNNING
    for nxt in (RunState.FAILED, RunState.RETRYING, RunState.RUNNING):
        assert_transition(state, nxt)
        state = nxt
    assert state is RunState.RUNNING


def test_error_message_names_the_allowed_targets() -> None:
    with pytest.raises(InvalidRunTransitionError) as excinfo:
        assert_transition(RunState.QUEUED, RunState.SUCCESS)
    message = str(excinfo.value)
    assert "QUEUED" in message and "SUCCESS" in message
    assert "RUNNING" in message  # tells the caller what *is* allowed


def test_transition_table_covers_every_state() -> None:
    # A new state added to the enum without a transition rule would KeyError
    # at runtime; catch that here instead.
    assert set(ALLOWED_TRANSITIONS) == set(RunState)
