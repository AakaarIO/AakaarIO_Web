# app/agents/boss/worker.py
#
# The Boss worker as its own process — the API only records runs.
#
#     python -m app.agents.boss.worker [--concurrency 4] [--poll 2.0]
#
# With BOSS_WORKER=external the API never drives a run: a new run is a row in
# boss_runs, and one or more workers (here or on other machines sharing the
# database) pick it up:
#
#   claim     workflow._acquire: one UPDATE … WHERE the lease is free, so two
#             workers never drive the same run
#   heartbeat while a run works, its lease is renewed every LEASE/3
#   recover   a run whose lease ran out lost its driver; any worker picks it
#             up again from the state it reached (each step is resumable)
#   shutdown  SIGINT/SIGTERM: stop claiming, finish the steps in hand, exit
#
# With BOSS_WORKER=inline (the default) the API process does the same on
# threads, which is fine for one machine and for development.

from __future__ import annotations

import argparse
import asyncio
import logging
import signal
import threading

from app.agents.boss import workflow

log = logging.getLogger("aakaario.boss.worker")


class BossWorker:
    def __init__(self, concurrency: int = 4, poll: float = 2.0) -> None:
        self.concurrency = max(1, concurrency)
        self.poll = poll
        self.stop = threading.Event()
        self._busy: dict[str, threading.Thread] = {}

    def _drive(self, run_id: str) -> None:
        try:
            asyncio.run(workflow.advance(run_id))
        except Exception:  # noqa: BLE001 — advance() records its own failures
            log.exception("boss run %s: driver crashed", run_id)

    def tick(self) -> int:
        """Start drivers for claimable runs while there is room. Returns how many started."""
        self._busy = {k: t for k, t in self._busy.items() if t.is_alive()}
        room = self.concurrency - len(self._busy)
        started = 0
        if room <= 0:
            return 0
        for run_id in workflow.claimable(limit=room * 2):
            if run_id in self._busy or started >= room:
                continue
            t = threading.Thread(target=self._drive, args=(run_id,), name=f"boss-{run_id[:8]}", daemon=True)
            t.start()
            self._busy[run_id] = t
            started += 1
        return started

    def run(self) -> None:
        log.info("boss worker %s: up to %d runs at a time", workflow.WORKER_ID, self.concurrency)
        while not self.stop.is_set():
            try:
                self.tick()
            except Exception:  # noqa: BLE001 — a bad poll (e.g. the database restarting) must not kill the worker
                log.exception("boss worker poll failed")
            self.stop.wait(self.poll)
        log.info("boss worker stopping: finishing %d run(s) in hand", len(self._busy))
        for t in list(self._busy.values()):
            t.join()


def main() -> None:  # pragma: no cover - process entrypoint
    parser = argparse.ArgumentParser(description="AakaarIO Boss worker")
    parser.add_argument("--concurrency", type=int, default=4)
    parser.add_argument("--poll", type=float, default=2.0)
    args = parser.parse_args()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")

    # Runs reach agents, Site Host and Maintenance exactly as in the API: load
    # the app once (it also migrates the database outside production).
    from app.cai import app as asgi_app  # noqa: PLC0415
    from app.sitehost.runtime import ctx  # noqa: PLC0415

    ctx.asgi_app = asgi_app
    worker = BossWorker(args.concurrency, args.poll)
    for sig in (signal.SIGINT, signal.SIGTERM):
        signal.signal(sig, lambda *_: worker.stop.set())
    worker.run()


if __name__ == "__main__":  # pragma: no cover
    main()
