"""Control-plane integration tests. Fake provider boundaries never assert a real live URL."""

import json
from pathlib import Path
import sys
import tempfile
import unittest
from datetime import timedelta
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from cryptography.fernet import Fernet
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlmodel import Session, create_engine

from app.api.deployments import deploymentAPI
from app.core.config import limiter, rate_limit_handler
from app.core.deps import require_user
from app.models import get_session
from app.deployer.contracts import BuildConfig
from app.deployer.frameworks import plan
from app.deployer.migrate import migrate
from app.deployer.models import Deployment, now
from app.deployer.provider import ProviderError, DockerProvider
from app.deployer.security import encrypt, decrypt, redact
from app.deployer.service import transition
from app.deployer.settings import Settings
from app.deployer.worker import Worker
from slowapi.errors import RateLimitExceeded


class FakeProvider:
    def __init__(self):
        self.events = []
        self.fail = None
        self.cancel = None
        self.healthy_result = True

    def build(self, row, values, check, log):
        check()
        self.events.append("build")
        log("dependencies installed")
        if self.fail == "build":
            raise ProviderError("BUILD_FAILED", "Build failed")
        return "sha256:" + row.source_hash

    def provision(self, row, values, check):
        check()
        self.events.append("provision")
        row.runtime_id, row.url = "test-" + row.id, "https://test.invalid/" + row.id
        if self.cancel:
            self.cancel(row)
        if self.fail == "provision":
            raise ProviderError("PROVIDER_ERROR", "Provider unavailable")

    def verify(self, row, check):
        check()
        self.events.append("verify")
        if self.fail == "verify":
            raise ProviderError("HEALTH_CHECK_FAILED", "Unhealthy")

    def activate(self, row, domains=()):
        self.events.append("activate")
        if self.fail == "activate":
            raise ProviderError("ACTIVATION_FAILED", "Ingress failed")

    def restore(self, row, previous, domains=()):
        self.events.append("restore")
        if self.fail == "restore":
            raise ProviderError("RECOVERY_REQUIRED", "Restore failed")

    def cleanup(self, row):
        self.events.append("cleanup")

    def discard_artifact(self, row):
        self.events.append("discard")

    def healthy(self, row, url=None):
        return self.healthy_result

    def metrics(self, row):
        return {"CPUPerc": "1%"}

    def runtime_logs(self, row, values):
        return "Ready"


class DeploymentTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.engine = create_engine(
            "sqlite:///" + str(Path(self.directory.name) / "test.db"),
            connect_args={"check_same_thread": False},
        )
        migrate(self.engine)
        self.settings = Settings(
            enabled=True,
            domain="apps.example.com",
            root=Path(self.directory.name),
            key=Fernet.generate_key().decode(),
        )
        self.settings_patch = patch(
            "app.api.deployments.Settings.load", return_value=self.settings
        )
        self.settings_patch.start()
        self.app = FastAPI()
        self.app.state.limiter = limiter
        self.app.add_exception_handler(RateLimitExceeded, rate_limit_handler)
        limiter.enabled = False
        self.app.include_router(deploymentAPI)
        self.app.dependency_overrides[require_user] = lambda: {"uid": "alice"}

        def sessions():
            with Session(self.engine) as session:
                yield session

        self.app.dependency_overrides[get_session] = sessions
        self.client = TestClient(self.app)
        result = self.client.post(
            "/api/v1/app/deployer/applications", json={"name": "Demo"}
        )
        self.assertEqual(result.status_code, 201, result.text)
        self.id = result.json()["id"]
        self.base = "/api/v1/app/deployer/applications/" + self.id
        self.provider = FakeProvider()
        self.worker = Worker(self.engine, self.settings, self.provider)

    def tearDown(self):
        self.client.close()
        self.settings_patch.stop()
        self.engine.dispose()
        self.directory.cleanup()
        limiter.enabled = True

    def create(self, key="request-0001", **kwargs):
        body = {
            "files": {"index.html": "<h1>Hello</h1>"},
            "environment": "production",
            **kwargs,
        }
        return self.client.post(
            self.base + "/deployments", json=body, headers={"Idempotency-Key": key}
        )

    def get(self, id):
        return self.client.get(self.base + "/deployments/" + id).json()

    def test_build_profile_persists_and_is_owner_scoped(self):
        result = self.client.put(
            self.base + "/build-settings",
            json={"root_directory": "apps/web", "next_output": "static"},
        )
        self.assertEqual(result.status_code, 200, result.text)
        self.assertEqual(
            self.client.get(self.base + "/build-settings").json()["root_directory"],
            "apps/web",
        )
        migrate(self.engine)  # Existing schema upgrades are additive and repeatable.
        self.app.dependency_overrides[require_user] = lambda: {"uid": "bob"}
        self.assertEqual(
            self.client.get(self.base + "/build-settings").status_code, 404
        )
        self.assertEqual(
            self.client.put(self.base + "/build-settings", json={}).status_code, 404
        )

    def test_service_root_and_next_static_export(self):
        from app.deployer.frameworks import service_source

        files = {
            "apps/web/package.json": json.dumps(
                {"dependencies": {"next": "1"}, "scripts": {"build": "next build"}}
            ),
            "apps/web/package-lock.json": "{}",
            "apps/api/server.py": "private backend source",
        }
        config = BuildConfig(root_directory="apps/web", next_output="static")
        self.assertNotIn("apps/api/server.py", service_source(files, config))
        recipe = plan(files, config, self.settings)
        self.assertEqual(
            recipe.start, ["node", "/opt/aakaar-static.cjs", "out", "3000"]
        )
        self.assertIn("out/index.html", recipe.build)
        with self.assertRaises(ValueError):
            plan(files, BuildConfig(root_directory="missing"), self.settings)
        for value in ("../api", "/tmp", "apps/../api", "apps\\web"):
            with self.assertRaises(ValueError):
                BuildConfig(root_directory=value)

    def test_domain_removal_waits_for_ingress(self):
        created = self.create().json()
        self.worker.run_once()
        domain = self.client.post(
            self.base + "/domains", json={"hostname": "www.example.org"}
        ).json()
        response = self.client.delete(self.base + "/domains/" + domain["id"])
        self.assertEqual(response.status_code, 202)
        self.assertEqual(
            self.client.post(
                self.base + "/domains/" + domain["id"] + "/verify"
            ).status_code,
            409,
        )
        self.provider.fail = "activate"
        self.worker.reconcile_domains()
        self.assertEqual(len(self.client.get(self.base + "/domains").json()), 1)
        self.provider.fail = None
        self.worker.reconcile_domains()
        self.assertEqual(self.client.get(self.base + "/domains").json(), [])
        self.assertEqual(self.get(created["id"])["status"], "live")

    def test_dns_plan_requires_approval_and_preserves_records(self):
        from app.deployer.dns_provider import reconcile_dns
        from app.deployer.models import DNSConnection

        zone_id = "a" * 32
        records = {}

        class FakeDNS:
            def zones(self):
                return [{"id": zone_id, "name": "example.org"}]

            def records(self, zone, name):
                return records.get(name, [])

            def create(self, zone, record):
                records.setdefault(record["name"], []).append(
                    {"type": record["type"], "content": record["value"]}
                )

        dns = FakeDNS()
        with (
            patch("app.api.deployments.CloudflareDNS", return_value=dns),
            patch("app.api.deployments.adapter", return_value=dns),
            patch("app.deployer.dns_provider.adapter", return_value=dns),
        ):
            token = "scoped-provider-token"
            response = self.client.put(
                self.base + "/dns/connection", json={"token": token}
            )
            self.assertEqual(response.status_code, 200, response.text)
            with Session(self.engine) as session:
                connection = session.get(DNSConnection, self.id)
                self.assertNotIn(token, connection.ciphertext)
            domain = self.client.post(
                self.base + "/domains", json={"hostname": "www.example.org"}
            ).json()
            job = self.client.post(
                self.base + "/dns/plans",
                json={"domain_id": domain["id"], "zone_id": zone_id},
            )
            self.assertEqual(job.status_code, 201, job.text)
            reconcile_dns(self.engine, self.settings)
            self.assertEqual(records, {})
            path = self.base + "/dns/plans/" + job.json()["id"] + "/approve"
            self.assertEqual(self.client.post(path).status_code, 202)
            self.assertEqual(
                self.client.delete(self.base + "/dns/connection").status_code, 409
            )
            self.assertEqual(
                self.client.delete(self.base + "/domains/" + domain["id"]).status_code,
                409,
            )
            # External records changed after review: the worker must refuse to overwrite.
            records["www.example.org"] = [{"type": "A", "content": "203.0.113.25"}]
            reconcile_dns(self.engine, self.settings)
            self.assertEqual(
                self.client.get(self.base + "/dns").json()["changes"][0]["status"],
                "failed",
            )
            self.assertEqual(len(records), 1)
            records.clear()
            job = self.client.post(
                self.base + "/dns/plans",
                json={"domain_id": domain["id"], "zone_id": zone_id},
            ).json()
            self.client.post(self.base + "/dns/plans/" + job["id"] + "/approve")
            reconcile_dns(self.engine, self.settings)
            reconcile_dns(self.engine, self.settings)
            state = self.client.get(self.base + "/dns")
            self.assertNotIn(token, state.text)
            self.assertEqual(state.json()["changes"][0]["status"], "applied")
            self.assertEqual(sum(map(len, records.values())), 2)
            self.app.dependency_overrides[require_user] = lambda: {"uid": "bob"}
            self.assertEqual(self.client.get(self.base + "/dns").status_code, 404)
            self.assertEqual(
                self.client.post(
                    self.base + "/dns/plans/" + job["id"] + "/approve"
                ).status_code,
                404,
            )

    def test_static_lifecycle_and_provenance(self):
        created = self.create()
        self.assertEqual(created.status_code, 202, created.text)
        self.worker.run_once()
        row = self.get(created.json()["id"])
        self.assertEqual(row["status"], "live")
        self.assertEqual(row["framework"], "static")
        self.assertEqual(
            self.provider.events, ["build", "provision", "verify", "activate"]
        )
        self.assertNotIn("source", row)
        self.assertNotIn("secrets", row)
        self.assertEqual(len(row["source_hash"]), 64)

    def test_node_next_and_python_plans(self):
        for kind, deps in [
            ("node", {"express": "1"}),
            ("next", {"next": "1"}),
            ("vite", {"vite": "1"}),
        ]:
            with self.subTest(kind=kind):
                files = {
                    "package.json": json.dumps(
                        {
                            "dependencies": deps,
                            "scripts": {"build": "build", "start": "start"},
                        }
                    ),
                    "package-lock.json": "{}",
                }
                recipe = plan(files, BuildConfig(), self.settings)
                self.assertEqual(recipe.framework, kind)
                self.assertIn("npm ci", recipe.build)
                result = self.create(key="request-" + kind, files=files)
                self.assertEqual(result.status_code, 202)
                self.worker.run_once()
                self.assertEqual(self.get(result.json()["id"])["status"], "live")
        recipe = plan(
            {"requirements.txt": "flask==3 --hash=sha256:123"},
            BuildConfig(start_command="gunicorn app:app"),
            self.settings,
        )
        self.assertIn("--require-hashes", recipe.build)

    def test_duplicate_is_idempotent_and_conflict_is_rejected(self):
        one, two = self.create(), self.create()
        self.assertEqual(one.json()["id"], two.json()["id"])
        self.assertEqual(self.create(files={"index.html": "changed"}).status_code, 409)

    def test_ownership_hides_every_application_resource(self):
        deployment = self.create().json()["id"]
        self.app.dependency_overrides[require_user] = lambda: {"uid": "bob"}
        for suffix in [
            "",
            "/deployments",
            "/deployments/" + deployment,
            "/deployments/" + deployment + "/logs",
            "/secrets/production",
            "/domains",
        ]:
            self.assertEqual(
                self.client.get(self.base + suffix).status_code, 404, suffix
            )
        self.assertEqual(self.create().status_code, 404)

    def test_missing_auth_and_forged_token(self):
        del self.app.dependency_overrides[require_user]
        self.assertEqual(self.client.get(self.base).status_code, 401)
        self.assertEqual(
            self.client.get(
                self.base, headers={"Authorization": "Bearer forged"}
            ).status_code,
            401,
        )

    def test_missing_lockfile_is_failed_before_build(self):
        row = self.create(
            files={"package.json": '{"dependencies":{"next":"1"}}'}
        ).json()
        self.worker.run_once()
        self.assertEqual(self.get(row["id"])["status"], "failed")
        self.assertNotIn("build", self.provider.events)

    def test_build_and_provider_failures(self):
        for stage in ("build", "provision", "verify"):
            with self.subTest(stage=stage):
                self.provider.fail = stage
                row = self.create(key="failure-" + stage).json()
                self.worker.run_once()
                self.assertEqual(self.get(row["id"])["status"], "failed")
                self.assertIn("cleanup", self.provider.events)
                self.assertNotIn("activate", self.provider.events)

    def test_failed_readiness_preserves_previous_release(self):
        first = self.create().json()
        self.worker.run_once()
        self.provider.fail = "verify"
        second = self.create(key="request-0002").json()
        self.worker.run_once()
        app = self.client.get(self.base).json()
        env = next(env for env in app["environments"] if env["name"] == "production")
        self.assertEqual(env["active_id"], first["id"])
        self.assertEqual(self.get(second["id"])["status"], "failed")

    def test_failed_activation_restores_traffic(self):
        self.provider.fail = "activate"
        row = self.create().json()
        self.worker.run_once()
        self.assertEqual(self.get(row["id"])["status"], "failed")
        self.assertIn("restore", self.provider.events)

    def test_rollback_reuses_artifact_without_building(self):
        row = self.create().json()
        self.worker.run_once()
        self.provider.events.clear()
        result = self.client.post(
            self.base + "/deployments/" + row["id"] + "/rollback",
            headers={"Idempotency-Key": "rollback-001"},
        )
        self.assertEqual(result.status_code, 202, result.text)
        self.worker.run_once()
        self.assertEqual(self.get(result.json()["id"])["status"], "live")
        self.assertNotIn("build", self.provider.events)

    def test_queued_cancellation(self):
        row = self.create().json()
        self.client.post(self.base + "/deployments/" + row["id"] + "/cancel")
        self.worker.run_once()
        self.assertEqual(self.get(row["id"])["status"], "cancelled")
        self.assertNotIn("build", self.provider.events)

    def test_inflight_cancellation(self):
        row = self.create().json()
        self.provider.cancel = lambda release: self.client.post(
            self.base + "/deployments/" + release.id + "/cancel"
        )
        self.worker.run_once()
        self.assertEqual(self.get(row["id"])["status"], "cancelled")
        self.assertNotIn("activate", self.provider.events)

    def test_activation_cancellation_fence(self):
        row = self.create().json()
        with Session(self.engine) as session:
            record = session.get(Deployment, row["id"])
            record.status = "activating"
            session.add(record)
            session.commit()
        self.assertEqual(
            self.client.post(
                self.base + "/deployments/" + row["id"] + "/cancel"
            ).status_code,
            409,
        )

    def test_restart_recovery_fails_interrupted_release(self):
        row = self.create().json()
        with Session(self.engine) as session:
            record = session.get(Deployment, row["id"])
            record.status = "building"
            session.add(record)
            session.commit()
        self.worker.recover()
        self.assertEqual(self.get(row["id"])["error_code"], "WORKER_INTERRUPTED")

    def test_required_environment_and_secret_snapshot(self):
        response = self.create(config={"required_env": ["DATABASE_URL"]})
        self.assertEqual(response.status_code, 422)
        value = "postgres://user:secret@database.example/db"
        self.assertEqual(
            self.client.put(
                self.base + "/secrets/production/DATABASE_URL", json={"value": value}
            ).status_code,
            200,
        )
        response = self.create(config={"required_env": ["DATABASE_URL"]})
        self.assertEqual(response.status_code, 202)
        self.assertNotIn(value, self.client.get(self.base + "/secrets/production").text)
        with Session(self.engine) as session:
            row = session.get(Deployment, response.json()["id"])
            self.assertNotIn(value, row.secrets)
            self.assertEqual(
                decrypt(row.secrets, self.settings.key)["DATABASE_URL"], value
            )

    def test_validation_does_not_echo_credentials(self):
        value = "AKIA" + "A" * 16
        response = self.create(files={"index.html": value})
        self.assertEqual(response.status_code, 422)
        self.assertNotIn(value, response.text)

    def test_source_path_and_secret_rejections(self):
        for path in (
            "../escape",
            "/absolute",
            "a\\b",
            "a/../b",
            ".env",
            "node_modules/file",
            "a.pem",
            "a//b",
        ):
            with self.subTest(path=path):
                self.assertEqual(self.create(files={path: "abc"}).status_code, 422)

    def test_quotas_and_provider_configuration(self):
        for n in range(5):
            self.assertEqual(self.create(key="quota-00" + str(n)).status_code, 202)
        self.assertEqual(self.create(key="quota-006").status_code, 429)
        with patch("app.api.deployments.Settings.load", return_value=Settings()):
            self.assertEqual(self.create(key="disabled-001").status_code, 503)

    def test_unsupported_strategies_and_migrations_are_rejected(self):
        self.assertEqual(self.create(strategy="canary").status_code, 422)
        self.assertEqual(
            self.create(config={"migration_command": "drop database"}).status_code, 422
        )

    def test_domains_do_not_claim_dns_or_tls_success(self):
        result = self.client.post(
            self.base + "/domains", json={"hostname": "app.example.org"}
        )
        self.assertEqual(result.status_code, 201)
        self.assertEqual(result.json()["status"], "pending_dns")
        self.assertEqual(result.json()["certificate_status"], "pending")
        self.assertEqual(len(result.json()["records"]), 2)
        self.assertEqual(
            self.client.post(
                self.base + "/domains", json={"hostname": "evil` || Host(`internal"}
            ).status_code,
            422,
        )

    def test_audit_is_append_only(self):
        with self.engine.begin() as connection:
            with self.assertRaises(Exception):
                connection.execute(text("DELETE FROM deploy_audit"))

    def test_invalid_transition_rejected(self):
        row = self.create().json()
        with Session(self.engine) as session:
            with self.assertRaises(RuntimeError):
                transition(session, session.get(Deployment, row["id"]), "live")

    def test_redaction_and_encryption(self):
        secret = "highly-sensitive-value"
        self.assertNotIn(secret, redact("output " + secret, [secret]))
        self.assertNotIn("abc", redact("token=abc"))
        token = encrypt({"value": secret}, self.settings.key)
        self.assertEqual(decrypt(token, self.settings.key)["value"], secret)
        with self.assertRaises(Exception):
            decrypt(token, Fernet.generate_key().decode())

    def test_failed_domain_verification_never_activates(self):
        domain = self.client.post(
            self.base + "/domains", json={"hostname": "app.example.org"}
        ).json()
        self.client.post(self.base + "/domains/" + domain["id"] + "/verify")
        with patch(
            "app.deployer.domains.verify_dns", return_value=(False, "TXT missing")
        ):
            self.worker.reconcile_domains()
        result = self.client.get(self.base + "/domains").json()[0]
        self.assertEqual(result["status"], "pending_dns")
        self.assertNotIn("activate", self.provider.events)

    def test_promote_reuses_image_with_target_secret_snapshot(self):
        row = self.create(environment="preview").json()
        self.worker.run_once()
        self.client.put(
            self.base + "/secrets/production/API_TOKEN",
            json={"value": "production-token"},
        )
        self.provider.events.clear()
        result = self.client.post(
            self.base + "/deployments/" + row["id"] + "/promote",
            json={"environment": "production"},
            headers={"Idempotency-Key": "promote-0001"},
        )
        self.assertEqual(result.status_code, 202, result.text)
        self.worker.run_once()
        with Session(self.engine) as session:
            target = session.get(Deployment, result.json()["id"])
            self.assertEqual(target.status, "live")
            self.assertEqual(target.operation, "promote")
            self.assertEqual(
                decrypt(target.secrets, self.settings.key)["API_TOKEN"],
                "production-token",
            )
            source = session.get(Deployment, row["id"])
            source.expires_at = now() - timedelta(days=1)
            session.add(source)
            session.commit()
        self.assertNotIn("build", self.provider.events)
        self.provider.events.clear()
        self.worker.monitor()
        self.assertNotIn(
            "discard",
            self.provider.events,
            "Promoted images must survive original preview expiry",
        )

    def test_old_runtime_retires_but_artifact_can_rollback(self):
        first = self.create().json()
        self.worker.run_once()
        self.create(key="newer-0001")
        self.worker.run_once()
        self.create(key="newer-0002")
        self.worker.run_once()
        self.worker.monitor()
        self.assertEqual(self.get(first["id"])["status"], "retired")
        response = self.client.post(
            self.base + "/deployments/" + first["id"] + "/rollback",
            headers={"Idempotency-Key": "rollback-old"},
        )
        self.assertEqual(response.status_code, 202)
        self.worker.run_once()
        self.assertEqual(self.get(response.json()["id"])["status"], "live")

    def test_health_crash_records_unhealthy(self):
        row = self.create().json()
        self.worker.run_once()
        self.provider.healthy_result = False
        with Session(self.engine) as session:
            record = session.get(Deployment, row["id"])
            record.checked_at = None
            session.add(record)
            session.commit()
        self.worker.monitor()
        self.assertEqual(self.get(row["id"])["health"], "unhealthy")

    def test_dns_rebinding_to_private_address_rejected(self):
        from app.deployer.http_checks import probe

        with patch(
            "app.deployer.http_checks.socket.getaddrinfo",
            return_value=[(2, 1, 6, "", ("169.254.169.254", 443))],
        ):
            with self.assertRaises(ValueError):
                probe("https://app.example.org", "/", 200, "release-id")

    def test_tls_failure_never_marks_custom_domain_active(self):
        self.create()
        self.worker.run_once()
        domain = self.client.post(
            self.base + "/domains", json={"hostname": "app.example.org"}
        ).json()
        self.client.post(self.base + "/domains/" + domain["id"] + "/verify")
        with (
            patch("app.deployer.domains.verify_dns", return_value=(True, "Verified")),
            patch("app.deployer.domains.inspect_certificate", side_effect=OSError()),
        ):
            self.worker.reconcile_domains()
        result = self.client.get(self.base + "/domains").json()[0]
        self.assertEqual(result["status"], "verified")
        self.assertEqual(result["certificate_status"], "pending_or_failed")

    def test_provider_runtime_has_no_host_mounts_or_privileges(self):
        provider = DockerProvider(self.settings)
        args = provider.limits(BuildConfig(), readonly=True)
        self.assertIn("--read-only", args)
        self.assertIn("no-new-privileges", args)
        self.assertIn("runsc", args)
        self.assertNotIn("--privileged", args)
        self.assertNotIn("--volume", args)
        self.assertNotIn("--mount", args)

    def test_body_size_enforced_before_parsing(self):
        response = self.client.post(
            self.base + "/deployments",
            content=b"x" * 2_200_001,
            headers={
                "Content-Type": "application/json",
                "Idempotency-Key": "large-request",
            },
        )
        self.assertEqual(response.status_code, 413)

    def test_unrecoverable_activation_blocks_success(self):
        row = self.create().json()
        with Session(self.engine) as session:
            record = session.get(Deployment, row["id"])
            record.status = "activating"
            session.add(record)
            session.commit()
        self.provider.fail = "restore"
        with self.assertRaises(ProviderError):
            self.worker.recover()
        self.assertEqual(self.get(row["id"])["status"], "activating")

    def test_network_cleanup_failure_preserves_host_firewall(self):
        provider = DockerProvider(self.settings)
        with (
            patch.object(provider, "docker", side_effect=["", "", "still-present"]),
            patch.object(provider, "command") as command,
        ):
            with self.assertRaises(ProviderError):
                provider.remove_network("a" * 32)
            command.assert_not_called()

    def test_commit_acknowledgement_failure_does_not_undo_live_release(self):
        row = self.create().json()

        def uncertain_commit(session, record, target, message=""):
            transition(session, record, target, message)
            if target == "live":
                raise RuntimeError("Connection lost after commit acknowledgement")

        with patch("app.deployer.worker.transition", side_effect=uncertain_commit):
            self.worker.run_once()
        self.assertEqual(self.get(row["id"])["status"], "live")
        self.assertNotIn("restore", self.provider.events)
        self.assertNotIn("cleanup", self.provider.events)


if __name__ == "__main__":
    unittest.main(verbosity=2)
