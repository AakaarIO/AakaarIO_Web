"""`capture_changes` — pure snapshot diffing, no DB or broker involved."""

from __future__ import annotations

from apps.databelt_api.cdc.diff import capture_changes


def test_new_keys_are_inserts() -> None:
    events = capture_changes({}, {"1": {"id": 1, "name": "a"}}, table="customers")
    assert len(events) == 1
    assert events[0].op == "INSERT"
    assert events[0].before is None
    assert events[0].after == {"id": 1, "name": "a"}


def test_changed_rows_are_updates() -> None:
    previous = {"1": {"id": 1, "name": "old"}}
    current = {"1": {"id": 1, "name": "new"}}
    events = capture_changes(previous, current, table="customers")
    assert len(events) == 1
    assert events[0].op == "UPDATE"
    assert events[0].before == previous["1"]
    assert events[0].after == current["1"]


def test_unchanged_rows_produce_no_event() -> None:
    row = {"id": 1, "name": "same"}
    events = capture_changes({"1": row}, {"1": dict(row)}, table="customers")
    assert events == []


def test_removed_keys_are_deletes() -> None:
    previous = {"1": {"id": 1, "name": "a"}}
    events = capture_changes(previous, {}, table="customers")
    assert len(events) == 1
    assert events[0].op == "DELETE"
    assert events[0].before == previous["1"]
    assert events[0].after is None


def test_mixed_insert_update_delete_in_one_diff() -> None:
    previous = {"1": {"v": "a"}, "2": {"v": "b"}}
    current = {"2": {"v": "b2"}, "3": {"v": "c"}}
    events = capture_changes(previous, current, table="t")
    ops = {(e.op, e.key) for e in events}
    assert ops == {("DELETE", "1"), ("UPDATE", "2"), ("INSERT", "3")}


def test_event_order_is_deterministic() -> None:
    previous = {"3": {"v": 1}, "1": {"v": 1}}
    current = {"3": {"v": 2}, "2": {"v": 1}}
    events = capture_changes(previous, current, table="t")
    # inserts/updates sorted by key, then deletes sorted by key.
    assert [(e.op, e.key) for e in events] == [("INSERT", "2"), ("UPDATE", "3"), ("DELETE", "1")]
