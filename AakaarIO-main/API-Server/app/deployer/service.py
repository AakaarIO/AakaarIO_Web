import hashlib
import json
import re
from datetime import timedelta

from fastapi import HTTPException
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlmodel import select, func

from .contracts import DeploymentCreate
from .models import (
    Application,
    Deployment,
    DeploymentLog,
    DeploymentAudit,
    SecretReference,
    now,
)
from .security import decrypt, encrypt

TERMINAL = {"live", "retired", "failed", "cancelled", "expired"}
TRANSITIONS = {
    "queued": {"validating", "rolling_back", "cancelled"},
    "validating": {"building", "deploying", "failed", "cancelled"},
    "building": {"deploying", "failed", "cancelled"},
    "rolling_back": {"deploying", "failed", "cancelled"},
    "deploying": {"verifying", "failed", "cancelled"},
    "verifying": {"activating", "failed", "cancelled"},
    "activating": {"live", "failed"},
    "live": {"expired", "retired"},
}


def owned(session, application_id, owner):
    app = session.get(Application, application_id)
    if not app or app.owner_id != str(owner):
        raise HTTPException(404, "Application not found")
    return app


def release(session, app_id, deployment_id):
    row = session.get(Deployment, deployment_id)
    if not row or row.application_id != app_id:
        raise HTTPException(404, "Deployment not found")
    return row


def audit(session, app_id, actor, action, target):
    session.add(
        DeploymentAudit(
            application_id=app_id, actor=str(actor), action=action, target=target
        )
    )


def public(row):
    return row.model_dump(exclude={"source", "secrets", "request_hash", "request_key"})


def transition(session, row, target, message=""):
    if target not in TRANSITIONS.get(row.status, set()):
        raise RuntimeError(f"Invalid deployment transition {row.status} -> {target}")
    old = row.status
    statement = update(Deployment).where(
        Deployment.id == row.id, Deployment.status == old
    )
    if target == "activating":
        statement = statement.where(Deployment.cancel_requested == False)  # noqa: E712
    result = session.execute(
        statement.values(status=target).execution_options(synchronize_session=False)
    )
    if result.rowcount != 1:
        if target == "activating":
            from .provider import Cancelled

            raise Cancelled()
        raise RuntimeError("Deployment state changed concurrently")
    row.status = target
    if target in TERMINAL:
        row.finished_at = now()
    session.add(row)
    session.add(
        DeploymentLog(
            deployment_id=row.id,
            stage=target,
            message=message or target.replace("_", " ").capitalize(),
        )
    )
    audit(session, row.application_id, "worker", target, row.id)
    session.commit()


def enqueue(
    session, settings, app_id, owner, body, key, rollback=None, promotion=False
):
    owned(session, app_id, owner)
    if not re.fullmatch(r"[A-Za-z0-9_.:-]{8,128}", key):
        raise HTTPException(422, "Idempotency-Key must contain 8–128 safe characters")
    payload = body.model_dump()
    request_hash = hashlib.sha256(
        json.dumps(
            {"body": payload, "rollback": rollback, "promotion": promotion},
            sort_keys=True,
        ).encode()
    ).hexdigest()
    existing = session.exec(
        select(Deployment).where(
            Deployment.application_id == app_id, Deployment.request_key == key
        )
    ).first()
    if existing:
        if existing.request_hash != request_hash:
            raise HTTPException(
                409, "Idempotency key was already used for a different request"
            )
        return existing
    if not settings.enabled or not settings.domain:
        raise HTTPException(
            503, "Deployment provider is not configured; see the deployment runbook"
        )
    # Lock the application row across quota checking and enqueueing (also serializes SQLite writers).
    session.execute(
        update(Application)
        .where(Application.id == app_id)
        .values(name=Application.name)
    )
    existing = session.exec(
        select(Deployment).where(
            Deployment.application_id == app_id, Deployment.request_key == key
        )
    ).first()
    if existing:
        if existing.request_hash != request_hash:
            raise HTTPException(
                409, "Idempotency key was already used for a different request"
            )
        return existing
    pending = session.exec(
        select(func.count())
        .select_from(Deployment)
        .where(Deployment.application_id == app_id, Deployment.status.notin_(TERMINAL))
    ).one()
    retained = session.exec(
        select(func.count())
        .select_from(Deployment)
        .where(Deployment.application_id == app_id)
    ).one()
    if pending >= settings.max_pending or retained >= 100:
        raise HTTPException(
            429, "Application deployment quota reached (5 pending / 100 retained)"
        )
    values = {}
    for secret in session.exec(
        select(SecretReference).where(
            SecretReference.application_id == app_id,
            SecretReference.environment == body.environment,
        )
    ):
        values[secret.name] = decrypt(secret.ciphertext, settings.key)["value"]
    missing = set(body.config.required_env) - values.keys()
    if missing:
        raise HTTPException(
            422, "Missing required runtime variables: " + ", ".join(sorted(missing))
        )
    source_hash = hashlib.sha256(
        json.dumps(body.files, sort_keys=True).encode()
    ).hexdigest()
    row = Deployment(
        application_id=app_id,
        environment=body.environment,
        request_key=key,
        request_hash=request_hash,
        source_hash=source_hash,
        revision=body.revision,
        source=body.files,
        config=body.config.model_dump(),
        secrets=encrypt(values, settings.key) if values else "",
        rollback_of=rollback,
        operation="promote" if promotion else "rollback" if rollback else "deploy",
        expires_at=now() + timedelta(days=7) if body.environment == "preview" else None,
    )
    if rollback:
        previous = release(session, app_id, rollback)
        if (
            previous.status not in {"live", "retired"}
            or not previous.artifact
            or (not promotion and previous.environment != body.environment)
        ):
            raise HTTPException(
                409, "Rollback requires a successful artifact from the same environment"
            )
        # Rollback is application-only; current runtime secrets are deliberately snapshotted above.
        row.artifact, row.framework = previous.artifact, previous.framework
        # Point directly at the immutable original, including when restoring a prior rollback.
        row.rollback_of = previous.rollback_of or previous.id
    session.add(row)
    audit(
        session,
        app_id,
        owner,
        "promotion_requested"
        if promotion
        else "rollback_requested"
        if rollback
        else "deployment_requested",
        row.id,
    )
    try:
        session.commit()
    except IntegrityError:
        session.rollback()
        existing = session.exec(
            select(Deployment).where(
                Deployment.application_id == app_id, Deployment.request_key == key
            )
        ).first()
        if existing and existing.request_hash == request_hash:
            return existing
        raise HTTPException(
            409, "Concurrent deployment request; use a new idempotency key"
        )
    session.refresh(row)
    return row


def retry_body(row):
    return DeploymentCreate(
        environment=row.environment,
        revision=row.revision,
        files=row.source,
        config=row.config,
    )
