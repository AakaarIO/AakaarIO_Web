"""A real, file-backed `StreamBroker` — an NDJSON append-log per topic plus
a small JSON offset file per (topic, group), both under a configured base
directory. No server, but genuinely durable: `commit` fsyncs the offset
file, so a fresh `FileStreamBroker` instance pointed at the same directory
(simulating a consumer process restart) reads back exactly the offset the
old instance last committed — the mechanism the "restart resumes from the
last committed offset" acceptance criterion needs, proven for real rather
than mocked.
"""

from __future__ import annotations

import json
import os
import re
import time
from pathlib import Path
from typing import Any

from shared.streaming.broker import BrokerError, StreamBroker, StreamMessage


# Topic and group names become file names, so they may only use these
# characters (security review F22): no separators, no "..".
_NAME = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,199}")


def _safe(name: str, what: str) -> str:
    if not _NAME.fullmatch(name or "") or ".." in name:
        raise BrokerError(f"invalid {what} name")
    return name


class FileStreamBroker(StreamBroker):
    def __init__(self, base_dir: str) -> None:
        self._base = Path(base_dir)
        (self._base / "topics").mkdir(parents=True, exist_ok=True)
        (self._base / "offsets").mkdir(parents=True, exist_ok=True)

    def _topic_path(self, topic: str) -> Path:
        return self._base / "topics" / f"{_safe(topic, 'topic')}.ndjson"

    def _offset_path(self, topic: str, group: str) -> Path:
        return self._base / "offsets" / f"{_safe(topic, 'topic')}__{_safe(group, 'group')}.json"

    def publish(self, topic: str, *, key: str, payload: dict[str, Any]) -> int:
        path = self._topic_path(topic)
        offset = self._line_count(path)
        record = {"offset": offset, "key": key, "payload": payload}
        with path.open("a", encoding="utf-8") as handle:
            handle.write(json.dumps(record) + "\n")
            handle.flush()
            os.fsync(handle.fileno())
        return offset

    def read_from(
        self, topic: str, *, offset: int, limit: int | None = None
    ) -> list[StreamMessage]:
        path = self._topic_path(topic)
        if not path.exists():
            return []
        messages = []
        with path.open(encoding="utf-8") as handle:
            for line in handle:
                line = line.strip()
                if not line:
                    continue
                record = json.loads(line)
                if record["offset"] >= offset:
                    messages.append(
                        StreamMessage(
                            topic=topic,
                            offset=record["offset"],
                            key=record["key"],
                            payload=record["payload"],
                        )
                    )
                    if limit is not None and len(messages) >= limit:
                        break
        return messages

    def commit(self, topic: str, *, group: str, offset: int) -> None:
        path = self._offset_path(topic, group)
        tmp = path.with_suffix(".tmp")
        with tmp.open("w", encoding="utf-8") as handle:
            json.dump({"offset": offset}, handle)
            handle.flush()
            os.fsync(handle.fileno())
        # On Windows, a virus scanner or search indexer can transiently
        # hold the destination file open right after it's written,
        # making `os.replace` raise `PermissionError` even though nothing
        # in this process is racing itself — observed directly during
        # Phase 10's dependency-upgrade regression run. A short retry
        # loop is the standard mitigation; each attempt is a fresh
        # atomic rename, so a retry can never leave a torn write behind.
        last_error: OSError | None = None
        for attempt in range(5):
            try:
                os.replace(tmp, path)
                return
            except PermissionError as exc:
                last_error = exc
                time.sleep(0.01 * (attempt + 1))
        raise BrokerError(f"could not commit offset for {topic}/{group}: {last_error}")

    def committed_offset(self, topic: str, *, group: str) -> int:
        path = self._offset_path(topic, group)
        if not path.exists():
            return 0
        try:
            return int(json.loads(path.read_text(encoding="utf-8"))["offset"])
        except (json.JSONDecodeError, KeyError, ValueError) as exc:
            raise BrokerError(f"corrupt offset file: {path}") from exc

    @staticmethod
    def _line_count(path: Path) -> int:
        if not path.exists():
            return 0
        with path.open(encoding="utf-8") as handle:
            return sum(1 for line in handle if line.strip())


__all__ = ["FileStreamBroker"]
