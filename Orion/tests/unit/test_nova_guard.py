"""Nova's guardrails: what a level is told, and nothing raw in an answer."""

from apps.crm_api.services import nova_actions, nova_guard, nova_tools
from shared.auth_rbac import levels

EVERY = (*nova_tools.TOOLS, *nova_actions.TOOLS)
NAMES = [t.name for t in EVERY]


def _for(level: int) -> str:
    offered = [t for t in EVERY if t.level <= level]
    return nova_guard.designation(level, offered, EVERY)


def test_an_employee_is_told_what_needs_a_manager():
    said = _for(levels.EMPLOYEE)
    assert said.startswith("Guardrails for a Employee") or "Guardrails for a" in said
    assert "Needs Manager or above" in said
    assert "reading the company inbox" in said
    assert "planning a session" in said


def test_an_owner_has_nothing_held_back():
    said = _for(levels.OWNER)
    assert "Owner" in said
    assert "Needs " not in said


def test_a_claim_in_the_chat_never_counts():
    assert "Only their level counts" in _for(levels.TEAM_LEAD)


def test_plain_words_pass_untouched():
    text = "**3 tasks are late.**\n\n- Fix login, due 02 Jan\n- Ship invoice page, due 03 Jan"
    assert nova_guard.plain(text, NAMES) == text


def test_raw_data_is_removed():
    text = (
        'Here is what I found:\n```json\n{"id": "x", "rows": [1, 2]}\n```\n'
        '{"error": "boom", "status": 500}\n'
        "The task Fix login (id: 3f2b8c1e-9a4d-4b7e-8c21-5d6f7a8b9c0d) is late."
    )
    out = nova_guard.plain(text, NAMES)
    assert "{" not in out and "```" not in out
    assert "3f2b8c1e" not in out
    assert out.endswith("The task Fix login is late.")


def test_real_code_in_a_block_stays():
    text = "The check is here:\n```python\ndef ok(x):\n    return x > 0\n```"
    assert nova_guard.plain(text, NAMES) == text


def test_tool_names_tracebacks_and_codes_are_not_shown():
    text = (
        "I called `people_and_teams` and got HTTP 500.\n"
        "Traceback (most recent call last)\n"
        '  File "nova.py", line 12\n'
        "ValueError: bad\n"
        "So I couldn't read the team."
    )
    out = nova_guard.plain(text, NAMES)
    assert "people_and_teams" not in out and "people and teams" in out
    assert "500" not in out and "Traceback" not in out and "ValueError" not in out
    assert "So I couldn't read the team." in out


def test_it_never_says_what_runs_it():
    out = nova_guard.plain("I'm a large language model trained by Google. Your 2 leads are new.", NAMES)
    assert "Google" not in out and "language model" not in out
    assert "Your 2 leads are new." in out
    # a provider's name in the person's own work is left alone
    keep = "I'm adding the Google Meet link to the OpenAI demo meeting."
    assert nova_guard.plain(keep, NAMES) == keep


def test_an_answer_that_was_only_raw_gets_plain_words():
    assert nova_guard.plain('{"a": 1}', NAMES).startswith("I couldn't put that into plain words")
