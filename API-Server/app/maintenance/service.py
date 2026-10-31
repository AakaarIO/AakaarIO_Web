# app/maintenance/service.py
#
# Projects, members & permissions, components, ownership verification and the
# activity log — the Maintenance IO control plane's core.
#
# Permissions are enforced HERE (every API route goes through `access()`), not
# by hiding buttons. Roles, lowest to highest: viewer < developer < admin < owner.
#
#   view                 viewer      see health, incidents, checks
#   read_logs            developer   evidence bodies, telemetry details
#   manage_components    developer   add / configure / pause components, run checks
#   propose_repair       developer   create repair proposals, run diagnosis
#   approve_repair       admin       approve, reject, execute repairs
#   connect_integrations admin       credentials, notification channels
#   change_policies      admin       automation policy, alerting rules
#   manage_members       admin       invite / change / remove members (not owners)
#   edit_commerce        admin       (reserved — Maintenance IO never edits inventory)
#   delete_project       owner
#
# Someone who isn't a member gets 404 for the project — not 403 — so ids can't
# be probed.

from __future__ import annotations

import json
import re
from datetime import timedelta
from typing import Optional
from urllib.parse import urlsplit

from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from app.maintenance import components as reg
from app.maintenance import netguard
from app.maintenance.models import (
    ENVIRONMENTS, PROJECT_TYPES, ROLES, MaintActivity, MaintCheck, MaintComponent, MaintIncident, MaintMember, MaintProject, MaintRepair, iso, utcnow,
)
from app.sitehost import vault
from app.sitehost.runtime import ctx

PERMS = {
    "view": "viewer", "read_logs": "developer", "manage_components": "developer", "propose_repair": "developer",
    "approve_repair": "admin", "connect_integrations": "admin", "change_policies": "admin", "manage_members": "admin",
    "edit_commerce": "admin", "delete_project": "owner",
}
MAX_PROJECTS = 50
MAX_COMPONENTS = 25
MAX_MEMBERS = 50
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+\Z")
DEFAULT_POLICY = {"auto_recheck": True, "auto_pause_flapping": False}
DEFAULT_ALERTING = {"quiet_start": None, "quiet_end": None, "tz_offset_min": 0, "escalate_after_min": 60, "max_reminders": 3}


class MaintError(Exception):
    def __init__(self, code: str, message: str, status: int = 400):
        super().__init__(message)
        self.code, self.message, self.status = code, message, status


def session() -> Session:
    # Objects stay readable after commit: code here snapshots rows
    # (Model.model_validate(row.model_dump())) after saving them.
    return Session(ctx.engine, expire_on_commit=False)


def rank(role: str) -> int:
    return ROLES.index(role) if role in ROLES else -1


# ── access ───────────────────────────────────────────────────────────────────
class Access:
    def __init__(self, project: MaintProject, member: MaintMember, user: dict):
        self.project, self.member, self.user = project, member, user
        self.role = member.role
        self.email = member.email
        self.uid = str(user.get("uid"))

    def can(self, perm: str) -> bool:
        return rank(self.role) >= rank(PERMS[perm])

    def need(self, perm: str) -> None:
        if not self.can(perm):
            raise MaintError("FORBIDDEN", f"Your role ({self.role}) can't do that — it needs {PERMS[perm]} or higher.", 403)

    @property
    def actor(self) -> str:
        return self.email or self.uid


def _email(user: dict) -> str:
    return str(user.get("email") or "").strip().lower()


def _email_proven(s: Session, uid: str, email: str) -> bool:
    from uuid import UUID

    from app.models.user import User

    try:
        u = s.exec(select(User).where(User.uid == UUID(uid))).first()
    except ValueError:
        return False
    return bool(u and u.email_verified and u.email.strip().lower() == email)


def access(user: dict, project_id: str, perm: str = "view") -> Access:
    uid, email = str(user.get("uid")), _email(user)
    with session() as s:
        p = s.get(MaintProject, project_id)
        if not p:
            raise MaintError("NOT_FOUND", "Project not found.", 404)
        # A seat already bound to an account belongs to that account only; an
        # unbound invitation is matched by email (BUG-016).
        m = s.exec(select(MaintMember).where(
            MaintMember.project_id == project_id,
            (MaintMember.uid == uid) | ((MaintMember.email == email) & (MaintMember.uid.is_(None))),  # type: ignore[union-attr]
        ).order_by(MaintMember.uid.is_(None))).first()  # type: ignore[union-attr]
        if not m:
            raise MaintError("NOT_FOUND", "Project not found.", 404)
        p = MaintProject.model_validate(p.model_dump())  # snapshot before any commit expires the instance
        if m.uid is None and email and m.email == email:  # an invitation accepted by signing in
            # …but only by someone who proved they read that inbox: sign-up
            # doesn't check the address, so anyone could register it (BUG-015).
            if not _email_proven(s, uid, email):
                raise MaintError("VERIFY_EMAIL", f"Confirm {email} to accept this invitation — we'll email you a code.", 403)
            m.uid = uid
            s.add(m)
            s.commit()
            s.refresh(m)
        elif m.uid == uid and email and "@" not in m.email:  # registered by Deployer.io before we knew the email
            m.email = email
            s.add(m)
            s.commit()
            s.refresh(m)
        m = MaintMember.model_validate(m.model_dump())
    a = Access(p, m, user)
    a.need(perm)
    return a


def log_activity(project_id: str, kind: str, text: str, actor: str = "system", **data) -> None:
    with session() as s:
        s.add(MaintActivity(project_id=project_id, kind=kind, text=text[:500], actor=actor[:200], data=data))
        s.commit()


def audit(event: str, project_id: str, actor: str, **payload) -> None:
    """Privileged actions also go to the platform's immutable audit trail."""
    try:
        from app.services.audit_service import AuditService

        AuditService(ctx.engine).log(event, project_id=f"maint:{project_id}", actor_type="USER" if actor != "system" else "SYSTEM", payload={"actor": actor, **payload})
    except Exception:  # noqa: BLE001
        pass


# ── projects ─────────────────────────────────────────────────────────────────
def _clean_project(data: dict, partial: bool = False) -> dict:
    out = {}
    if not partial or "name" in data:
        name = str(data.get("name") or "").strip()
        if not 1 <= len(name) <= 80:
            raise MaintError("INVALID", "Give the project a name (up to 80 characters).")
        out["name"] = name
    if "description" in data:
        out["description"] = str(data.get("description") or "")[:500]
    if not partial or "url" in data:
        url = str(data.get("url") or "").strip().rstrip("/")
        if url:
            try:
                netguard.validate_url(url)
            except ValueError as e:
                raise MaintError("INVALID_URL", str(e)) from None
        out["url"] = url
    for key, allowed in (("environment", ENVIRONMENTS), ("project_type", PROJECT_TYPES)):
        if not partial or key in data:
            v = data.get(key) or ("production" if key == "environment" else "custom")
            if v not in allowed:
                raise MaintError("INVALID", f"{key.replace('_', ' ').capitalize()} must be one of: {', '.join(allowed)}.")
            out[key] = v
    for key in ("framework", "hosting"):
        if key in data:
            out[key] = str(data.get(key) or "")[:80]
    return out


def public_project(p: MaintProject, role: Optional[str] = None) -> dict:
    return {
        "id": p.id, "name": p.name, "description": p.description, "url": p.url, "environment": p.environment, "project_type": p.project_type,
        "framework": p.framework, "hosting": p.hosting, "source": p.source, "site_project_id": p.site_project_id, "verified": p.verified,
        "policy": {**DEFAULT_POLICY, **(p.policy or {})}, "alerting": {**DEFAULT_ALERTING, **(p.alerting or {})},
        "paused_until": iso(p.paused_until), "created_at": iso(p.created_at), "role": role,
    }


def create_project(user: dict, data: dict, source: str = "external", site_project_id: Optional[str] = None, verified: bool = False) -> dict:
    uid, email = str(user.get("uid")), _email(user)
    clean = _clean_project(data)
    with session() as s:
        owned = s.exec(select(MaintProject.id).where(MaintProject.owner_uid == uid)).all()
        if len(owned) >= MAX_PROJECTS:
            raise MaintError("LIMIT", f"Up to {MAX_PROJECTS} projects per account.", 409)
        p = MaintProject(owner_uid=uid, source=source, site_project_id=site_project_id, verified=verified, policy=dict(DEFAULT_POLICY), alerting=dict(DEFAULT_ALERTING), **clean)
        s.add(p)
        s.add(MaintMember(project_id=p.id, email=email or uid, uid=uid, role="owner", added_by=email or uid))
        s.commit()
        s.refresh(p)
        p = MaintProject.model_validate(p.model_dump())
    log_activity(p.id, "project", f"Project created ({'connected from Deployer.io' if source == 'deployer' else 'external website'})", email or uid)
    return public_project(p, "owner")


def list_projects(user: dict) -> list[dict]:
    """Projects whose seat is bound to this account, plus invitations to its
    email — in full only once the email is proven (same rule as access())."""
    uid, email = str(user.get("uid")), _email(user)
    with session() as s:
        ms = s.exec(select(MaintMember).where(
            (MaintMember.uid == uid) | ((MaintMember.email == email) & (MaintMember.uid.is_(None)))  # type: ignore[union-attr]
        )).all()
        roles = {m.project_id: m.role for m in ms}
        pending = {m.project_id for m in ms if m.uid is None} if email and not _email_proven(s, uid, email) else set()
        ps = s.exec(select(MaintProject).where(MaintProject.id.in_(list(roles) or [""]))).all()  # type: ignore[attr-defined]
        out = []
        for p in sorted(ps, key=lambda p: p.created_at):
            if p.id in pending:
                out.append({"id": p.id, "name": p.name, "role": roles[p.id], "invitation": True, "verify_email": email})
            else:
                out.append(public_project(p, roles[p.id]))
        return out


def update_project(a: Access, data: dict) -> dict:
    a.need("change_policies" if ("policy" in data or "alerting" in data or "paused_until" in data) else "manage_components")
    clean = _clean_project(data, partial=True)
    with session() as s:
        p = s.get(MaintProject, a.project.id)
        if "url" in clean and clean["url"] != p.url and p.source == "external":
            p.verified = False  # a new address must be verified again
        for k, v in clean.items():
            setattr(p, k, v)
        if "policy" in data and isinstance(data["policy"], dict):
            p.policy = {**DEFAULT_POLICY, **{k: bool(v) for k, v in data["policy"].items() if k in DEFAULT_POLICY}}
        if "alerting" in data and isinstance(data["alerting"], dict):
            al = {**DEFAULT_ALERTING, **(p.alerting or {})}
            for k in ("quiet_start", "quiet_end"):
                if k in data["alerting"]:
                    v = data["alerting"][k]
                    al[k] = None if v in (None, "") else max(0, min(23, int(v)))
            for k, lo, hi in (("tz_offset_min", -720, 840), ("escalate_after_min", 10, 1440), ("max_reminders", 0, 10)):
                if k in data["alerting"]:
                    al[k] = max(lo, min(hi, int(data["alerting"][k])))
            p.alerting = al
        if "paused_until" in data:
            mins = data["paused_until"]
            p.paused_until = None if not mins else utcnow() + timedelta(minutes=max(5, min(7 * 24 * 60, int(mins))))
        p.updated_at = utcnow()
        s.add(p)
        s.commit()
        s.refresh(p)
        p = MaintProject.model_validate(p.model_dump())
    log_activity(p.id, "settings", "Project settings changed: " + ", ".join(sorted(set(clean) | ({"policy"} & set(data)) | ({"alerting"} & set(data)) | ({"maintenance window"} if "paused_until" in data else set()))), a.actor)
    return public_project(p, a.role)


def delete_project(a: Access) -> None:
    a.need("delete_project")
    from app.maintenance.models import MaintChannel, MaintEvent, MaintNotice, MaintSignal

    with session() as s:
        incident_ids = [i.id for i in s.exec(select(MaintIncident).where(MaintIncident.project_id == a.project.id)).all()]
        for model, col in ((MaintCheck, MaintCheck.project_id), (MaintComponent, MaintComponent.project_id), (MaintIncident, MaintIncident.project_id), (MaintRepair, MaintRepair.project_id),
                           (MaintChannel, MaintChannel.project_id), (MaintNotice, MaintNotice.project_id), (MaintSignal, MaintSignal.project_id), (MaintMember, MaintMember.project_id)):
            for row in s.exec(select(model).where(col == a.project.id)).all():
                s.delete(row)
        for row in s.exec(select(MaintEvent).where(MaintEvent.incident_id.in_(incident_ids or [""]))).all():  # type: ignore[attr-defined]
            s.delete(row)
        s.delete(s.get(MaintProject, a.project.id))
        s.commit()
    audit("MAINT_PROJECT_DELETED", a.project.id, a.actor, name=a.project.name)


# ── ownership verification (external sites) ─────────────────────────────────
def verification_instructions(p: MaintProject) -> dict:
    host = urlsplit(p.url).hostname or ""
    return {
        "verified": p.verified, "token": p.verify_token,
        "methods": [
            {"type": "file", "where": f"{p.url}/.well-known/aakaar-verify.txt", "value": f"aakaar-verify={p.verify_token}"},
            {"type": "meta", "where": "<head> of your homepage", "value": f'<meta name="aakaar-verification" content="{p.verify_token}">'},
            {"type": "dns", "where": f"TXT _aakaar-maintenance.{host}", "value": f"aakaar-verify={p.verify_token}"},
        ],
    }


def verify_ownership(a: Access) -> dict:
    a.need("connect_integrations")
    p = a.project
    if p.verified:
        return verification_instructions(p)
    if not p.url:
        raise MaintError("NO_URL", "Add the website address first.")
    token = f"aakaar-verify={p.verify_token}"
    found, tried = None, []
    f = netguard.fetch(f"{p.url}/.well-known/aakaar-verify.txt", timeout=10, max_bytes=4096)
    tried.append(f"file: {f.status or f.error}")
    if f.status == 200 and token in f.text():
        found = "file"
    if not found:
        f = netguard.fetch(p.url, timeout=10)
        tried.append(f"meta: {f.status or f.error}")
        if f.status and re.search(rf'<meta[^>]+name=["\']aakaar-verification["\'][^>]+content=["\']{re.escape(p.verify_token)}["\']', f.text(), re.I):
            found = "meta"
    if not found:
        try:
            from app.sitehost import domains as dns

            host = urlsplit(p.url).hostname
            txt = dns.lookup(f"_aakaar-maintenance.{host}", "TXT")
            tried.append(f"dns: {len(txt)} TXT record(s)")
            if any(t.strip('"') == token for t in txt):
                found = "dns"
        except Exception as e:  # noqa: BLE001
            tried.append(f"dns: {type(e).__name__}")
    if not found:
        raise MaintError("NOT_VERIFIED", "The verification token wasn't found yet (" + "; ".join(tried) + "). Add one of the records, then try again.", 409)
    with session() as s:
        row = s.get(MaintProject, p.id)
        row.verified = True
        s.add(row)
        s.commit()
    log_activity(p.id, "verified", f"Ownership verified ({found})", a.actor)
    audit("MAINT_OWNERSHIP_VERIFIED", p.id, a.actor, method=found)
    p.verified = True
    return verification_instructions(p)


# ── members ──────────────────────────────────────────────────────────────────
def list_members(a: Access) -> list[dict]:
    with session() as s:
        rows = s.exec(select(MaintMember).where(MaintMember.project_id == a.project.id).order_by(MaintMember.created_at)).all()  # type: ignore[arg-type]
    return [{"id": m.id, "email": m.email, "role": m.role, "joined": m.uid is not None, "added_by": m.added_by, "created_at": iso(m.created_at)} for m in rows]


def set_member(a: Access, email: str, role: str) -> list[dict]:
    a.need("manage_members")
    email = (email or "").strip().lower()
    if not EMAIL_RE.match(email):
        raise MaintError("INVALID", "Enter a valid email address.")
    if role not in ROLES or role == "owner":
        raise MaintError("INVALID", "Role must be viewer, developer or admin.")
    if rank(role) > rank(a.role):
        raise MaintError("FORBIDDEN", "You can't give someone a higher role than your own.", 403)
    with session() as s:
        m = s.exec(select(MaintMember).where(MaintMember.project_id == a.project.id, MaintMember.email == email)).first()
        if m and m.role == "owner":
            raise MaintError("FORBIDDEN", "The owner's role can't be changed.", 403)
        if not m:
            if len(s.exec(select(MaintMember.id).where(MaintMember.project_id == a.project.id)).all()) >= MAX_MEMBERS:
                raise MaintError("LIMIT", f"Up to {MAX_MEMBERS} members.", 409)
            m = MaintMember(project_id=a.project.id, email=email, role=role, added_by=a.actor)
        else:
            m.role = role
        s.add(m)
        try:
            s.commit()
        except IntegrityError:
            # The same address invited twice at once: the other request made
            # the seat — apply this role to it instead of failing (BUG-017).
            s.rollback()
            m = s.exec(select(MaintMember).where(MaintMember.project_id == a.project.id, MaintMember.email == email)).one()
            if m.role == "owner":
                raise MaintError("FORBIDDEN", "The owner's role can't be changed.", 403) from None
            m.role = role
            s.add(m)
            s.commit()
    log_activity(a.project.id, "member", f"{email} is now {role}", a.actor)
    audit("MAINT_MEMBER_SET", a.project.id, a.actor, email=email, role=role)
    return list_members(a)


def remove_member(a: Access, member_id: int) -> list[dict]:
    a.need("manage_members")
    with session() as s:
        m = s.get(MaintMember, member_id)
        if not m or m.project_id != a.project.id:
            raise MaintError("NOT_FOUND", "Member not found.", 404)
        if m.role == "owner":
            raise MaintError("FORBIDDEN", "The owner can't be removed.", 403)
        if rank(m.role) > rank(a.role):
            raise MaintError("FORBIDDEN", "You can't remove someone with a higher role.", 403)
        email = m.email
        s.delete(m)
        s.commit()
    log_activity(a.project.id, "member", f"{email} removed", a.actor)
    return list_members(a)


def member_emails(project_id: str, min_role: str = "viewer") -> list[str]:
    with session() as s:
        rows = s.exec(select(MaintMember).where(MaintMember.project_id == project_id)).all()
    return [m.email for m in rows if rank(m.role) >= rank(min_role) and "@" in m.email]


# ── components ───────────────────────────────────────────────────────────────
def _secrets(c: MaintComponent) -> dict:
    if not c.secret_enc:
        return {}
    try:
        return json.loads(vault.open_(c.secret_enc))
    except Exception:  # noqa: BLE001
        return {}


SETUP_STATES = ("not_configured", "awaiting_credentials", "configured_not_tested", "active", "degraded", "failed", "disabled")


def setup_state(c: MaintComponent) -> str:
    """A component's setup state, from what actually happened — a widget existing never makes it "active"."""
    if not c.enabled or c.status == "paused":
        return "disabled"
    if c.status == "unsupported":
        return "not_configured"
    if c.status == "pending":
        detail = (c.status_detail or "").lower()
        if any(w in detail for w in ("credential", "key", "token", "secret", "snippet", "connect")):
            return "awaiting_credentials"
        return "configured_not_tested"
    if c.status == "passing":
        return "active"
    if c.status == "failing":
        return "degraded" if c.consecutive_failures < 3 else "failed"
    if c.status == "error":
        return "failed"
    return "configured_not_tested"


def public_component(c: MaintComponent, last: Optional[MaintCheck] = None) -> dict:
    d = reg.REGISTRY.get(c.kind, {})
    secrets = _secrets(c)
    return {
        "id": c.id, "kind": c.kind, "name": c.name or d.get("name", c.kind), "config": c.config, "enabled": c.enabled, "interval_s": c.interval_s,
        "status": c.status, "setup": setup_state(c), "status_detail": c.status_detail, "last_checked_at": iso(c.last_checked_at), "next_run_at": iso(c.next_run_at),
        "consecutive_failures": c.consecutive_failures,
        "secrets_set": {f["name"]: f["name"] in secrets for f in d.get("fields", []) if f["type"] == "secret"},
        "last": {"ok": last.ok, "summary": last.summary, "latency_ms": last.latency_ms, "status_code": last.status_code, "checked_at": iso(last.checked_at)} if last else None,
    }


def list_components(a: Access) -> list[dict]:
    with session() as s:
        rows = s.exec(select(MaintComponent).where(MaintComponent.project_id == a.project.id).order_by(MaintComponent.created_at)).all()  # type: ignore[arg-type]
        out = []
        for c in rows:
            last = s.exec(select(MaintCheck).where(MaintCheck.component_id == c.id).order_by(MaintCheck.checked_at.desc())).first()  # type: ignore[attr-defined]
            out.append(public_component(c, last))
    return out


def add_component(a: Access, kind: str, raw: dict, interval_s: Optional[int] = None, name: str = "", actor: Optional[str] = None) -> dict:
    a.need("manage_components")
    d = next((x for x in reg.public_registry(a.project) if x["key"] == kind), None)
    if not d:
        raise MaintError("UNKNOWN_COMPONENT", "Unknown component.")
    if not d["available"]:
        raise MaintError("UNAVAILABLE", d["reason"] or "This component isn't available.", 409)
    if kind in ("commerce", "api") and a.project.source == "external" and not a.project.verified and _wants_credentials(kind, raw):
        raise MaintError("NOT_VERIFIED", "Verify that you own this website before storing credentials for it (Settings → Verify ownership).", 409)
    if not a.project.url and kind not in ("commerce", "frontend", "deployment"):
        raise MaintError("NO_URL", "Add the project's website address first.")
    defn = reg.REGISTRY[kind]
    try:
        cfg, secrets = reg.validate_config(defn, raw, a.project.url)
    except reg.ConfigError as e:
        raise MaintError("INVALID_CONFIG", e.message) from None
    if kind == "commerce" and not cfg.get("store_url"):
        raise MaintError("INVALID_CONFIG", "Add the store address or products endpoint.")
    interval = max(defn["min_interval"], min(86400, int(interval_s or defn["interval"])))
    with session() as s:
        if len(s.exec(select(MaintComponent.id).where(MaintComponent.project_id == a.project.id)).all()) >= MAX_COMPONENTS:
            raise MaintError("LIMIT", f"Up to {MAX_COMPONENTS} components per project.", 409)
        c = MaintComponent(project_id=a.project.id, kind=kind, name=(name or defn["name"])[:80], config=cfg, interval_s=interval,
                           secret_enc=vault.seal(json.dumps(secrets)) if secrets else "", next_run_at=utcnow(),
                           status="pending", status_detail="Waiting for the first check" if not defn.get("telemetry") else defn.get("waiting", "Waiting for the first event from the browser snippet"))
        s.add(c)
        s.commit()
        s.refresh(c)
        c = MaintComponent.model_validate(c.model_dump())
    log_activity(a.project.id, "component", f"Added {c.name}", actor or a.actor, component_id=c.id)
    return public_component(c)


def _wants_credentials(kind, raw):
    return any(raw.get(k) for k in ("token", "consumer_key", "consumer_secret", "auth_header_value"))


def update_component(a: Access, component_id: str, raw: dict) -> dict:
    a.need("manage_components")
    with session() as s:
        c = s.get(MaintComponent, component_id)
        if not c or c.project_id != a.project.id:
            raise MaintError("NOT_FOUND", "Component not found.", 404)
        defn = reg.REGISTRY[c.kind]
        changed = []
        if "config" in raw:
            if c.kind in ("commerce", "api") and a.project.source == "external" and not a.project.verified and _wants_credentials(c.kind, raw["config"] or {}):
                raise MaintError("NOT_VERIFIED", "Verify that you own this website before storing credentials for it.", 409)
            try:
                cfg, secrets = reg.validate_config(defn, {**c.config, **(raw["config"] or {})}, a.project.url)
            except reg.ConfigError as e:
                raise MaintError("INVALID_CONFIG", e.message) from None
            old = _secrets(c)
            merged = {**old, **secrets}
            for name in raw.get("clear_secrets") or []:
                merged.pop(name, None)
            c.config, c.secret_enc = cfg, vault.seal(json.dumps(merged)) if merged else ""
            changed.append("configuration")
        if "enabled" in raw:
            c.enabled = bool(raw["enabled"])
            c.status = c.status if c.enabled else "paused"
            if c.enabled and c.status == "paused":
                c.status = "pending"
            changed.append("enabled" if c.enabled else "paused")
            if c.enabled:
                c.next_run_at = utcnow()
        if "interval_s" in raw:
            c.interval_s = max(defn["min_interval"], min(86400, int(raw["interval_s"])))
            changed.append(f"every {c.interval_s}s")
        if "name" in raw:
            c.name = str(raw["name"] or defn["name"])[:80]
        c.updated_at = utcnow()
        s.add(c)
        s.commit()
        s.refresh(c)
        c = MaintComponent.model_validate(c.model_dump())
    log_activity(a.project.id, "component", f"{c.name}: {', '.join(changed) or 'updated'}", a.actor, component_id=c.id)
    return public_component(c)


def set_active(a: Access, active: bool) -> dict:
    """Turn a project's monitoring on or off (every component), e.g. from the project list."""
    a.need("manage_components")
    with session() as s:
        comps = s.exec(select(MaintComponent).where(MaintComponent.project_id == a.project.id)).all()
        if active and not comps:
            raise MaintError("NO_COMPONENTS", "Add a monitoring component first.", 409)
        for c in comps:
            c.enabled = bool(active)
            if active:
                c.status, c.next_run_at = ("pending" if c.status == "paused" else c.status), utcnow()
            else:
                c.status = "paused"
            c.updated_at = utcnow()
            s.add(c)
        s.commit()
    log_activity(a.project.id, "project", f"Monitoring {'activated' if active else 'paused'} ({len(comps)} component{'s' if len(comps) != 1 else ''})", a.actor)
    return {"active": bool(active) and bool(comps), "components": len(comps)}


def remove_component(a: Access, component_id: str) -> None:
    a.need("manage_components")
    with session() as s:
        c = s.get(MaintComponent, component_id)
        if not c or c.project_id != a.project.id:
            raise MaintError("NOT_FOUND", "Component not found.", 404)
        name = c.name
        for row in s.exec(select(MaintCheck).where(MaintCheck.component_id == c.id)).all():
            s.delete(row)
        s.delete(c)
        s.commit()
    log_activity(a.project.id, "component", f"Removed {name} (its credentials were deleted)", a.actor)


def checks(a: Access, component_id: str, limit: int = 50) -> list[dict]:
    with session() as s:
        c = s.get(MaintComponent, component_id)
        if not c or c.project_id != a.project.id:
            raise MaintError("NOT_FOUND", "Component not found.", 404)
        rows = s.exec(select(MaintCheck).where(MaintCheck.component_id == component_id).order_by(MaintCheck.checked_at.desc()).limit(limit)).all()  # type: ignore[attr-defined]
    detail = a.can("read_logs")
    return [{"id": r.id, "ok": r.ok, "summary": r.summary, "status_code": r.status_code, "latency_ms": r.latency_ms, "attempts": r.attempts,
             "checked_at": iso(r.checked_at), "findings": r.findings, "evidence": r.evidence if detail else None} for r in rows]


def activity(a: Access, limit: int = 100) -> list[dict]:
    with session() as s:
        rows = s.exec(select(MaintActivity).where(MaintActivity.project_id == a.project.id).order_by(MaintActivity.at.desc()).limit(limit)).all()  # type: ignore[attr-defined]
    return [{"kind": r.kind, "text": r.text, "actor": r.actor, "at": iso(r.at), "data": r.data} for r in rows]
