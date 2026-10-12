"""Run with python -m app.deployer.worker on the dedicated deployment host.

One worker owns this provider. The cross-process filesystem lock covers external
side effects as well as database writes; never run replicas on independent disks.
"""

import contextlib
from datetime import timedelta
import os
import time

from sqlmodel import Session, select
from sqlalchemy import update

from .contracts import BuildConfig
from .frameworks import plan
from .models import (
    Application,
    Deployment,
    DeploymentLog,
    Domain,
    Environment,
    WorkerHeartbeat,
    RuntimeSample,
    now,
)
from .provider import DockerProvider, ProviderError, Cancelled
from .security import decrypt, redact
from .service import TERMINAL, transition
from .settings import Settings


@contextlib.contextmanager
def worker_lock(root):
    root.mkdir(parents=True, exist_ok=True)
    with (root / "worker.lock").open("a+b") as lock:
        if os.name == "nt":
            import msvcrt

            lock.seek(0)
            lock.write(b"0")
            lock.flush()
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.flock(lock.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield


class Worker:
    def __init__(self, engine, settings, provider):
        self.engine, self.settings, self.provider = engine, settings, provider

    def heartbeat(self, status="ready"):
        with Session(self.engine) as session:
            row = session.get(WorkerHeartbeat, "docker") or WorkerHeartbeat()
            row.checked_at, row.status = now(), status
            session.add(row)
            session.commit()

    def discard_artifact(self, row):
        with Session(self.engine) as session:
            reference = session.exec(
                select(Deployment.id).where(
                    Deployment.rollback_of == row.id,
                    Deployment.status.notin_({"failed", "cancelled", "expired"}),
                )
            ).first()
        if not reference:
            self.provider.discard_artifact(row)

    def domains(self, session, row):
        if row.environment != "production":
            return []
        return [
            d.hostname
            for d in session.exec(
                select(Domain).where(
                    Domain.application_id == row.application_id,
                    Domain.status.in_(["verified", "active"]),
                )
            )
        ]

    def recover(self):
        """The exclusive lock proves the old worker cannot still switch traffic."""
        for temporary in (self.settings.root / "work").glob("runtime-*"):
            if temporary.is_file():
                temporary.unlink()
        with Session(self.engine) as session:
            for row in session.exec(
                select(Deployment).where(
                    Deployment.status.notin_(TERMINAL | {"queued"})
                )
            ).all():
                env = session.exec(
                    select(Environment).where(
                        Environment.application_id == row.application_id,
                        Environment.name == row.environment,
                    )
                ).one()
                previous = (
                    session.get(Deployment, env.active_id) if env.active_id else None
                )
                if row.status == "activating":
                    # If restoration fails, stop recovery and leave the row for operator intervention.
                    self.provider.restore(row, previous, self.domains(session, row))
                self.provider.cleanup(row)
                self.discard_artifact(row)
                row.error_code = "WORKER_INTERRUPTED"
                row.error = "Worker restarted; incomplete release cleaned up. Retry using the same immutable source."
                transition(session, row, "failed", row.error)

    def run_once(self):
        self.heartbeat()
        with Session(self.engine) as session:
            row = session.exec(
                select(Deployment)
                .where(Deployment.status == "queued")
                .order_by(Deployment.created_at, Deployment.id)
            ).first()
            if not row:
                return False
            env = session.exec(
                select(Environment).where(
                    Environment.application_id == row.application_id,
                    Environment.name == row.environment,
                )
            ).one()
            previous = session.get(Deployment, env.active_id) if env.active_id else None
            values = {}
            activation_started = False

            def check():
                with Session(self.engine) as fresh:
                    current = fresh.get(Deployment, row.id)
                    if current.cancel_requested:
                        raise Cancelled()
                self.heartbeat("busy")

            def log(message):
                with Session(self.engine) as logs:
                    logs.add(
                        DeploymentLog(
                            deployment_id=row.id,
                            stage="building",
                            message=redact(message, values.values()),
                        )
                    )
                    logs.commit()

            try:
                check()
                row.started_at = now()
                row.attempts += 1
                transition(
                    session,
                    row,
                    "rolling_back" if row.operation == "rollback" else "validating",
                )
                values = decrypt(row.secrets, self.settings.key)
                if not row.rollback_of:
                    recipe = plan(row.source, BuildConfig(**row.config), self.settings)
                    row.framework = recipe.framework
                    transition(session, row, "building")
                    row.artifact = self.provider.build(row, values, check, log)
                check()
                transition(session, row, "deploying")
                self.provider.provision(row, values, check)
                transition(session, row, "verifying")
                self.provider.verify(row, check)
                check()
                # After this boundary cancellation is refused. Recovery owns any failed switch.
                transition(session, row, "activating")
                activation_started = True
                self.provider.activate(row, self.domains(session, row))
                env.previous_id, env.active_id = env.active_id, row.id
                session.add(env)
                row.health, row.checked_at = "healthy", now()
                transition(session, row, "live", "Verified over HTTPS; release is live")
            except Exception as exc:
                session.rollback()
                session.refresh(row)
                # A database connection can fail after the server committed. Read back
                # before undoing an externally visible release in that ambiguous case.
                if row.status == "live":
                    return True
                if activation_started:
                    try:
                        self.provider.restore(row, previous, self.domains(session, row))
                    except Exception:
                        # Keep activating: recovery will retry restoration, never silently skip it.
                        row.error_code, row.error = (
                            "RECOVERY_REQUIRED",
                            "Traffic restoration failed; operator intervention required",
                        )
                        session.add(row)
                        session.commit()
                        raise ProviderError(row.error_code, row.error) from None
                try:
                    self.provider.cleanup(row)
                    self.discard_artifact(row)
                except Exception:
                    row.error_code = "CLEANUP_REQUIRED"
                if isinstance(exc, Cancelled):
                    transition(
                        session,
                        row,
                        "cancelled",
                        "Cancelled before production activation",
                    )
                else:
                    row.error_code = row.error_code or (
                        exc.code
                        if isinstance(exc, ProviderError)
                        else "VALIDATION_FAILED"
                        if isinstance(exc, ValueError)
                        else "WORKER_ERROR"
                    )
                    row.error = (
                        redact(str(exc), values.values())
                        if isinstance(exc, (ProviderError, ValueError))
                        else "Deployment failed; inspect worker diagnostics"
                    )
                    transition(session, row, "failed", row.error)
            return True

    def monitor(self):
        with Session(self.engine) as session:
            abandoned = session.exec(
                select(Deployment).where(
                    Deployment.error_code == "CLEANUP_REQUIRED",
                    Deployment.status.in_({"failed", "cancelled"}),
                )
            ).all()
            for row in abandoned:
                try:
                    self.provider.cleanup(row)
                    self.discard_artifact(row)
                except ProviderError:
                    continue
                row.error_code = "DEPLOYMENT_FAILED" if row.status == "failed" else ""
                session.add(row)
                session.add(
                    DeploymentLog(
                        deployment_id=row.id,
                        stage="cleanup",
                        message="Abandoned resource cleanup completed",
                    )
                )
                session.commit()
            for row in session.exec(
                select(Deployment).where(Deployment.status == "live")
            ).all():
                env = session.exec(
                    select(Environment).where(
                        Environment.application_id == row.application_id,
                        Environment.name == row.environment,
                    )
                ).one()
                if row.environment != "preview" and row.id not in {
                    env.active_id,
                    env.previous_id,
                }:
                    self.provider.cleanup(row)
                    transition(
                        session,
                        row,
                        "retired",
                        "Runtime retired; immutable artifact retained for rollback",
                    )
                    continue
                if row.expires_at and row.expires_at < now():
                    # Enqueue takes the same application lock. A promotion cannot
                    # appear between reference checking and preview artifact removal.
                    session.execute(
                        update(Application)
                        .where(Application.id == row.application_id)
                        .values(name=Application.name)
                    )
                    self.provider.cleanup(row)
                    self.discard_artifact(row)
                    env = session.exec(
                        select(Environment).where(
                            Environment.application_id == row.application_id,
                            Environment.name == row.environment,
                        )
                    ).one()
                    if env.active_id == row.id:
                        env.active_id = None
                    if env.previous_id == row.id:
                        env.previous_id = None
                    session.add(env)
                    transition(
                        session, row, "expired", "Preview expired after seven days"
                    )
                    continue
                if row.checked_at and row.checked_at > now() - timedelta(seconds=60):
                    continue
                healthy = self.provider.healthy(row)
                row.checked_at = now()
                row.health_failures = 0 if healthy else row.health_failures + 1
                row.health = "healthy" if healthy else "unhealthy"
                if row.health_failures == 3:
                    session.add(
                        DeploymentLog(
                            deployment_id=row.id,
                            stage="monitoring",
                            message="Three health checks failed; Maintenance Agent should inspect and request an authorized rollback",
                        )
                    )
                session.add(row)
                values = decrypt(row.secrets, self.settings.key)
                try:
                    sample = session.get(RuntimeSample, row.id) or RuntimeSample(
                        deployment_id=row.id
                    )
                    sample.checked_at = now()
                    sample.metrics = self.provider.metrics(row)
                    sample.logs = self.provider.runtime_logs(row, values)
                    session.add(sample)
                except ProviderError:
                    pass
                session.commit()

    def reconcile_domains(self):
        from .domains import verify_dns, inspect_certificate

        with Session(self.engine) as session:
            rows = session.exec(
                select(Domain).where(
                    Domain.status.in_(["checking", "verified", "active", "removing"])
                )
            ).all()
            for domain in rows:
                session.exec(
                    update(Application)
                    .where(Application.id == domain.application_id)
                    .values(name=Application.name)
                )
                session.refresh(domain)
                if domain.checked_at and domain.checked_at > now() - timedelta(
                    minutes=10
                ):
                    continue
                if domain.status == "removing":
                    env = session.exec(
                        select(Environment).where(
                            Environment.application_id == domain.application_id,
                            Environment.name == "production",
                        )
                    ).one()
                    active = (
                        session.get(Deployment, env.active_id)
                        if env.active_id
                        else None
                    )
                    try:
                        if active:
                            self.provider.activate(
                                active, self.domains(session, active)
                            )
                    except ProviderError:
                        # Keep the claim on the hostname until ingress acknowledges removal.
                        continue
                    session.delete(domain)
                    session.commit()
                    continue
                domain.checked_at = now()
                valid, diagnostic = verify_dns(domain, self.settings)
                domain.diagnostic = diagnostic
                env = session.exec(
                    select(Environment).where(
                        Environment.application_id == domain.application_id,
                        Environment.name == "production",
                    )
                ).one()
                active = (
                    session.get(Deployment, env.active_id) if env.active_id else None
                )
                if not valid:
                    domain.status, domain.certificate_status = (
                        "pending_dns",
                        "unverified",
                    )
                    session.add(domain)
                    session.commit()
                    if active:
                        self.provider.activate(active, self.domains(session, active))
                    continue
                domain.status = "verified"
                session.add(domain)
                session.commit()
                if active:
                    self.provider.activate(active, self.domains(session, active))
                    try:
                        domain.certificate_expires_at = inspect_certificate(
                            domain.hostname
                        )
                        if not self.provider.healthy(
                            active, "https://" + domain.hostname
                        ):
                            raise ValueError(
                                "Custom domain has not confirmed this release"
                            )
                        domain.status, domain.certificate_status = "active", "valid"
                        domain.diagnostic = "Ownership, release routing and trusted TLS certificate confirmed"
                    except (OSError, ValueError):
                        domain.certificate_status = "pending_or_failed"
                        domain.diagnostic = "TLS or release routing is not confirmed; check DNS, ACME and ingress logs"
                    session.add(domain)
                    session.commit()


def main():
    from app.models import engine

    settings = Settings.load()
    if not settings.enabled:
        raise SystemExit("DEPLOY_ENABLED is false")
    # Install schema with `python -m app.deployer.migrate` as the migration role first.
    provider = DockerProvider(settings)
    provider.preflight()
    worker = Worker(engine, settings, provider)
    with worker_lock(settings.root):
        worker.recover()
        while True:
            worker.run_once()
            worker.monitor()
            from .dns_provider import reconcile_dns

            reconcile_dns(engine, settings)
            worker.reconcile_domains()
            time.sleep(2)


if __name__ == "__main__":
    main()
