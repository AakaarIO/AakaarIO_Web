"""A database newer than the code (after a rollback) must not block start-up."""

from __future__ import annotations

from alembic.config import Config
from alembic.script import ScriptDirectory
from shared.db.migrate import unknown_revisions

SCRIPT = ScriptDirectory.from_config(Config("alembic.ini"))


def test_known_revisions_are_upgraded_normally() -> None:
    head = SCRIPT.get_current_head()
    assert head is not None
    assert unknown_revisions([head], SCRIPT) == []
    assert unknown_revisions([], SCRIPT) == []  # a brand-new database


def test_a_revision_from_a_newer_release_is_detected() -> None:
    assert unknown_revisions(["9999_from_the_future"], SCRIPT) == ["9999_from_the_future"]
