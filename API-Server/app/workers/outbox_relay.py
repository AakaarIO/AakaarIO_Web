# app/workers/outbox_relay.py
# Ships integration_outbox rows to Orion's ingest API (Agent 6's CRM).
#
#   python -m app.workers.outbox_relay      # its own process (OUTBOX_RELAY=external)
#   OUTBOX_RELAY=inline (default)           # a thread in the API process
#
# Idle (sends nothing) until ORION_INGEST_URL and ORION_INGEST_API_KEY are set;
# events keep accumulating in the outbox meanwhile, nothing is lost.
#
# Guarantees (Orion/docs/AAKAARIO_INTEGRATION.md §2.1, §7):
#   * at-least-once, in id order; Orion dedupes on event_id, so retries are safe
#   * N relays drain in parallel without double-sending (FOR UPDATE SKIP LOCKED)
#   * batches are bounded (<= 500 events, <= 1 MB) and carry a deterministic
#     Idempotency-Key, so a retried batch is recognised as the same batch
#   * high-frequency llm.usage events are rolled up per user per minute here
#   * failures back off exponentially with full jitter; an Orion outage only
#     grows the outbox, it never blocks a user-facing request

import hashlib
import json
import logging
import os
import random
import signal
import threading
import time
import uuid
from collections import OrderedDict
from datetime import datetime, timedelta, timezone

import httpx
from sqlalchemy import delete
from sqlmodel import Session, select

from app.core.config import ORION_INGEST_API_KEY, ORION_INGEST_URL
from app.models import engine
from app.models.integration import IntegrationOutbox
from app.services.outbox import build_envelope

log = logging.getLogger("aakaario.relay")

MAX_EVENTS = 500
MAX_BYTES = 1_000_000
TIMEOUT_SECONDS = 10.0
RETENTION = timedelta(days=7)
MAX_BACKOFF_SECONDS = 60.0

_failures = 0
_backoff_until = 0.0
_client: httpx.Client | None = None


def _http() -> httpx.Client:
    global _client
    if _client is None:
        _client = httpx.Client(timeout=TIMEOUT_SECONDS, http2=False)
    return _client


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _rollup_llm_usage(rows: list[IntegrationOutbox]) -> list[dict]:
    """
    One llm.usage envelope per (tenant, minute, model, agent) instead of one
    per call: LLM usage is the hottest event stream and Orion only needs the
    sums. Every other event passes through untouched and in order.
    """
    out: list[dict] = []
    buckets: "OrderedDict[tuple, dict]" = OrderedDict()
    for row in rows:
        env = row.envelope
        if env.get("event_type") != "llm.usage":
            out.append(env)
            continue
        p = env.get("payload", {})
        minute = str(env.get("occurred_at", ""))[:16]
        key = (env.get("tenant_key"), minute, p.get("model"), p.get("agent"))
        bucket = buckets.get(key)
        if bucket is None:
            bucket = buckets[key] = {
                "first": env, "calls": 0, "input_tokens": 0, "output_tokens": 0,
                "projects": set(),
            }
        bucket["calls"] += 1
        bucket["input_tokens"] += int(p.get("input_tokens", 0))
        bucket["output_tokens"] += int(p.get("output_tokens", 0))
        if p.get("project_id"):
            bucket["projects"].add(p["project_id"])

    for (tenant, minute, model, agent), b in buckets.items():
        first = b["first"]
        rolled = build_envelope(
            "llm.usage", tenant_key=tenant,
            subject=(first["subject"]["kind"], first["subject"]["id"]),
            payload={"minute": minute, "model": model, "agent": agent, "calls": b["calls"],
                     "input_tokens": b["input_tokens"], "output_tokens": b["output_tokens"],
                     "project_ids": sorted(b["projects"])[:20]},
        )
        # Deterministic id for the bucket, so a retried batch dedupes in Orion.
        digest = hashlib.sha256("|".join(map(str, (tenant, minute, model, agent, first["event_id"])))
                                .encode()).digest()
        value = int.from_bytes(digest[:16], "big")
        value = (value & ~(0xF << 76)) | (0x7 << 76)      # version 7
        value = (value & ~(0x3 << 62)) | (0x2 << 62)      # RFC variant
        rolled["event_id"] = str(uuid.UUID(int=value))
        rolled["occurred_at"] = first["occurred_at"]
        out.append(rolled)
    return out


def _batch_key(rows: list[IntegrationOutbox]) -> str:
    digest = hashlib.sha256(",".join(str(r.event_id) for r in rows).encode()).digest()
    return str(uuid.UUID(bytes=digest[:16]))


def relay_once(batch_size: int = MAX_EVENTS) -> int:
    """Send one batch. Returns how many outbox rows were marked sent."""
    global _failures, _backoff_until

    if not ORION_INGEST_URL or not ORION_INGEST_API_KEY:
        return 0
    if time.monotonic() < _backoff_until:
        return 0

    with Session(engine) as session:
        stmt = (select(IntegrationOutbox)
                .where(IntegrationOutbox.sent_at.is_(None))  # type: ignore[union-attr]
                .order_by(IntegrationOutbox.id)  # type: ignore[arg-type]
                .limit(batch_size))
        if engine.dialect.name == "postgresql":
            stmt = stmt.with_for_update(skip_locked=True)
        rows = list(session.exec(stmt))
        if not rows:
            return 0

        # Respect the 1 MB cap (measured on what is actually sent).
        picked: list[IntegrationOutbox] = []
        size = 0
        for row in rows:
            n = len(json.dumps(row.envelope, separators=(",", ":")))
            if picked and size + n > MAX_BYTES:
                break
            picked.append(row)
            size += n

        events = _rollup_llm_usage(picked)
        try:
            resp = _http().post(
                ORION_INGEST_URL,
                json={"events": events},
                headers={"X-API-Key": ORION_INGEST_API_KEY, "Idempotency-Key": _batch_key(picked)},
            )
        except httpx.HTTPError as e:
            return _record_failure(session, picked, f"transport: {type(e).__name__}")

        if resp.status_code in (200, 202):
            body = {}
            try:
                body = resp.json()
            except ValueError:
                pass
            rejected = {str(r.get("event_id")): r.get("reason", "rejected")
                        for r in body.get("rejected", []) if isinstance(r, dict)}
            now = _now()
            for row in picked:
                row.sent_at = now
                row.attempts += 1
                # Rejected events are parked in Orion's DLQ; never resend forever.
                row.last_error = (rejected.get(str(row.event_id)) or None)
                session.add(row)
            session.commit()
            _failures = 0
            if rejected:
                log.warning("orion rejected %d event(s) in a batch of %d", len(rejected), len(picked))
            return len(picked)

        if resp.status_code == 413 and len(picked) > 1:
            session.rollback()
            return relay_once(batch_size=max(1, len(picked) // 2))

        retry_after = resp.headers.get("retry-after")
        return _record_failure(session, picked, f"http {resp.status_code}",
                               retry_after=float(retry_after) if retry_after and retry_after.isdigit() else None)


def _record_failure(session: Session, rows: list[IntegrationOutbox], error: str,
                    retry_after: float | None = None) -> int:
    global _failures, _backoff_until
    for row in rows:
        row.attempts += 1
        row.last_error = error[:500]
        session.add(row)
    session.commit()
    _failures += 1
    cap = min(MAX_BACKOFF_SECONDS, 0.5 * (2 ** _failures))
    wait = max(retry_after or 0.0, random.uniform(0, cap))   # full jitter
    _backoff_until = time.monotonic() + wait
    log.warning("relay batch failed (%s); backing off %.1fs", error, wait)
    return 0


def relay_until_drained(*, jitter_seconds: float = 0.0, max_batches: int = 20) -> int:
    if jitter_seconds:
        time.sleep(jitter_seconds)
    total = 0
    for _ in range(max_batches):
        sent = relay_once()
        total += sent
        if sent < MAX_EVENTS:
            break
    return total


def prune_sent(retention: timedelta = RETENTION) -> int:
    cutoff = _now() - retention
    with Session(engine) as session:
        result = session.execute(delete(IntegrationOutbox).where(
            IntegrationOutbox.sent_at.is_not(None),  # type: ignore[union-attr]
            IntegrationOutbox.sent_at < cutoff))      # type: ignore[operator]
        session.commit()
        return result.rowcount or 0


def backlog() -> dict:
    """Depth and oldest-unsent age: the relay's primary health signals (§7.3)."""
    from sqlalchemy import func

    with Session(engine) as session:
        depth, oldest = session.execute(
            select(func.count(), func.min(IntegrationOutbox.created_at))
            .where(IntegrationOutbox.sent_at.is_(None))  # type: ignore[union-attr]
        ).one()
    age = None
    if oldest is not None:
        oldest = oldest if oldest.tzinfo else oldest.replace(tzinfo=timezone.utc)
        age = (_now() - oldest).total_seconds()
    return {"depth": int(depth or 0), "oldest_unsent_seconds": age}


PRUNE_EVERY_S = 3600


def mode() -> str:
    return (os.getenv("OUTBOX_RELAY") or "inline").strip().lower()


def loop(stop: threading.Event) -> None:
    """Drain the outbox until stop is set; prune sent rows hourly."""
    # Staggered start so a fleet of relays restarted together spreads out.
    if stop.wait(random.uniform(0, 2.0)):
        return
    last_prune = 0.0
    while not stop.is_set():
        sent = 0
        try:
            sent = relay_until_drained()
            if time.monotonic() - last_prune > PRUNE_EVERY_S:
                prune_sent()
                last_prune = time.monotonic()
        except Exception:  # noqa: BLE001 — e.g. the database restarting; try again shortly
            log.exception("outbox relay pass failed")
        stop.wait(random.uniform(0.5, 1.5) if sent < MAX_EVENTS else 0)


def start_inline() -> threading.Event | None:
    """Called by the API at start-up: a relay thread, unless relays run on their own."""
    if mode() == "external" or not (ORION_INGEST_URL and ORION_INGEST_API_KEY):
        return None
    stop = threading.Event()
    threading.Thread(target=loop, args=(stop,), name="outbox-relay", daemon=True).start()
    return stop


def main() -> None:  # pragma: no cover - process entrypoint
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    log.info("outbox relay started -> %s", ORION_INGEST_URL or "(ORION_INGEST_URL unset: idle)")
    stop = threading.Event()
    for sig in (signal.SIGINT, signal.SIGTERM):
        signal.signal(sig, lambda *_: stop.set())
    loop(stop)


if __name__ == "__main__":  # pragma: no cover
    main()
