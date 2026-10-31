"""`FileStreamBroker` — real, file-backed, no server. Proves the durable
offset-commit mechanism the "restart resumes from last committed offset"
acceptance criterion depends on."""

from __future__ import annotations

from pathlib import Path

from shared.streaming.file_broker import FileStreamBroker


def test_publish_assigns_sequential_offsets(tmp_path: Path) -> None:
    broker = FileStreamBroker(str(tmp_path))
    offsets = [broker.publish("orders", key=str(i), payload={"id": i}) for i in range(5)]
    assert offsets == [0, 1, 2, 3, 4]


def test_read_from_returns_messages_at_or_after_offset(tmp_path: Path) -> None:
    broker = FileStreamBroker(str(tmp_path))
    for i in range(5):
        broker.publish("orders", key=str(i), payload={"id": i})
    messages = broker.read_from("orders", offset=2)
    assert [m.offset for m in messages] == [2, 3, 4]


def test_read_from_respects_limit(tmp_path: Path) -> None:
    broker = FileStreamBroker(str(tmp_path))
    for i in range(10):
        broker.publish("orders", key=str(i), payload={"id": i})
    messages = broker.read_from("orders", offset=0, limit=3)
    assert [m.offset for m in messages] == [0, 1, 2]


def test_read_from_nonexistent_topic_is_empty(tmp_path: Path) -> None:
    broker = FileStreamBroker(str(tmp_path))
    assert broker.read_from("never-published", offset=0) == []


def test_committed_offset_defaults_to_zero(tmp_path: Path) -> None:
    broker = FileStreamBroker(str(tmp_path))
    assert broker.committed_offset("orders", group="g1") == 0


def test_commit_survives_a_fresh_broker_instance_same_directory(tmp_path: Path) -> None:
    """Simulates a consumer process restart: a brand new `FileStreamBroker`
    pointed at the same directory must see the previous instance's commit."""
    broker = FileStreamBroker(str(tmp_path))
    for i in range(5):
        broker.publish("orders", key=str(i), payload={"id": i})
    broker.commit("orders", group="g1", offset=3)

    restarted = FileStreamBroker(str(tmp_path))
    assert restarted.committed_offset("orders", group="g1") == 3
    resumed = restarted.read_from("orders", offset=restarted.committed_offset("orders", group="g1"))
    assert [m.offset for m in resumed] == [3, 4]


def test_different_groups_track_independent_offsets(tmp_path: Path) -> None:
    broker = FileStreamBroker(str(tmp_path))
    for i in range(5):
        broker.publish("orders", key=str(i), payload={"id": i})
    broker.commit("orders", group="g1", offset=2)
    broker.commit("orders", group="g2", offset=4)
    assert broker.committed_offset("orders", group="g1") == 2
    assert broker.committed_offset("orders", group="g2") == 4
