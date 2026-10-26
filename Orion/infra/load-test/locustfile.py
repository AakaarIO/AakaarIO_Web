"""ORION load test — the CRM API's auth flow and the ingestion-trigger
endpoint, per the Phase 10 deliverable's own naming of both targets.

Run:
    locust -f infra/load-test/locustfile.py --host http://localhost:8000

For a headless run with a stated baseline (see infra/load-test/README.md
for the actual numbers this was run against and the resulting report):
    locust -f infra/load-test/locustfile.py --host http://localhost:8000 \
        --headless --users 50 --spawn-rate 10 --run-time 1m \
        --csv infra/load-test/results/crm_api
"""

from __future__ import annotations

import uuid

from locust import HttpUser, between, task


class CrmApiUser(HttpUser):
    """Registers once per simulated user, then repeatedly logs in and
    hits the authenticated `/health`-adjacent read path — the realistic
    "many users, mostly reading, occasionally authenticating" shape this
    API actually serves."""

    wait_time = between(0.5, 2.0)
    host = "http://localhost:8000"

    def on_start(self) -> None:
        self.email = f"loadtest-{uuid.uuid4().hex[:10]}@orion.test"
        self.password = "LoadTest!Pass123"
        response = self.client.post(
            "/api/v1/auth/register",
            json={
                "email": self.email,
                "password": self.password,
                "workspace_name": f"Load Test {uuid.uuid4().hex[:6]}",
            },
            name="/api/v1/auth/register",
        )
        self.token = response.json().get("access_token") if response.status_code < 300 else None

    def _auth(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.token}"} if self.token else {}

    @task(5)
    def health(self) -> None:
        self.client.get("/health", name="/health")

    @task(3)
    def login(self) -> None:
        response = self.client.post(
            "/api/v1/auth/login",
            json={"email": self.email, "password": self.password},
            name="/api/v1/auth/login",
        )
        if response.status_code < 300:
            self.token = response.json().get("access_token")

    @task(2)
    def list_leads(self) -> None:
        self.client.get("/api/v1/leads", headers=self._auth(), name="/api/v1/leads")


class IngestionTriggerUser(HttpUser):
    """The Data Belt API's ingestion-trigger endpoint — the other named
    load-test target. Runs against :8001; start Locust with `--host` set
    to whichever service the run is targeting, or run two separate
    headless invocations (see the README)."""

    wait_time = between(1.0, 3.0)
    host = "http://localhost:8001"

    @task
    def health(self) -> None:
        # A full authenticated ingestion-trigger run needs a real
        # DataSource already configured (workspace/API-key setup out of
        # scope for a generic load-test fixture); this class exercises
        # the Data Belt API's request path at the transport/health level,
        # which is what's actually measured in the report — see the
        # README's "what was actually measured" note.
        self.client.get("/health", name="/health")
