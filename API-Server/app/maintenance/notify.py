# app/maintenance/notify.py
#
# Telling the right people, once.
#
#   in-app    every member gets the notice (admins only for "awaiting approval")
#   email     the project's email channel(s) — members only (SMTP from .env)
#   slack     an incoming-webhook URL (sealed), {"text": …}
#   webhook   any URL (sealed) — JSON, signed: X-Aakaar-Signature: sha256=HMAC
#
# When: an incident opens / reopens / gets worse / needs approval / gets a
# repair result / is resolved, plus reminders for unresolved CRITICAL
# incidents after `escalate_after_min` (at most `max_reminders`). Nothing is
# sent twice for the same incident event. Quiet hours hold back non-critical
# external notifications (in-app still records them). Each delivery is
# recorded with its status (sent / failed / skipped + why).

from __future__ import annotations

import hashlib
import hmac
import json
import logging
import os
from datetime import datetime, timedelta
from typing import Optional

from sqlmodel import select

from app.maintenance import netguard
from app.maintenance.models import MaintChannel, MaintIncident, MaintNotice, MaintProject, iso, utcnow
from app.maintenance.service import MaintError, log_activity, member_emails, session
from app.sitehost import vault

log = logging.getLogger("aakaario.maintenance.notify")
SEV_RANK = {"info": 0, "warning": 1, "critical": 2}
HEADLINE = {
    "opened": "{sev}: {title}", "reopened": "{sev} (reopened): {title}", "escalated": "{sev} — getting worse: {title}",
    "resolved": "Resolved: {title}", "reminder": "Still unresolved — {sev}: {title}", "awaiting_approval": "Approval needed: {title}",
    "repair": "Repair update: {title}",
}


def frontend_url() -> str:
    try:
        from app.core.config import FRONTEND_URL

        return FRONTEND_URL
    except Exception:  # noqa: BLE001
        return os.getenv("FRONTEND_URL", "http://localhost:8080")


def _quiet(project: MaintProject, now: Optional[datetime] = None) -> bool:
    al = project.alerting or {}
    start, end = al.get("quiet_start"), al.get("quiet_end")
    if start is None or end is None or start == end:
        return False
    local = (now or utcnow()) + timedelta(minutes=int(al.get("tz_offset_min") or 0))
    h = local.hour
    return start <= h < end if start < end else (h >= start or h < end)


def compose(project: MaintProject, inc: MaintIncident, kind: str, extra: str = "") -> tuple[str, str]:
    d = inc.diagnosis or {}
    sev = inc.severity.capitalize()
    title = HEADLINE.get(kind, "{sev}: {title}").format(sev=sev, title=inc.title)
    can = d.get("can_repair") or []
    link = f"{frontend_url()}/maintenance?project={project.id}&incident={inc.id}"
    lines = [
        f"Project: {project.name}" + (f" ({project.environment})" if project.environment != "production" else "") + (f" · {inc.affected}" if inc.affected else ""),
        f"What happened: {inc.title}" + (f" — {inc.occurrences} observations" if inc.occurrences > 1 else ""),
        f"Severity: {sev}. Impact: {inc.impact or 'see the incident'}",
        *([f"Details: {inc.detail[:400]}"] if inc.detail else []),
        f"Started: {iso(inc.first_seen)}",
    ]
    if d.get("summary"):
        lines.append(f"Probable cause: {d['summary']}" + (" (hypothesis — see evidence)" if (d.get('hypotheses') or [{}])[0].get('confidence') != 'high' else ""))
    if d.get("next_steps"):
        lines.append(f"Recommended action: {d['next_steps'][0]}")
    lines.append("Maintenance IO can " + ("propose a rollback — it needs your approval." if "rollback_release" in can else "run more checks; the fix needs a person." if kind != "resolved" else "keep monitoring."))
    if extra:
        lines.append(extra)
    lines.append(f"Status: {inc.status.replace('_', ' ')} · {link}")
    return title, "\n".join(lines)


def _record(project_id, incident_id, channel, recipient, event, title, body, severity, status="sent", detail=""):
    with session() as s:
        s.add(MaintNotice(project_id=project_id, incident_id=incident_id, channel=channel, recipient=recipient[:200], event=event, title=title[:300], body=body[:4000], severity=severity, status=status, detail=detail[:500]))
        s.commit()


def _send_email(to: str, subject: str, body: str) -> tuple[str, str]:
    if not os.getenv("SMTP_HOST") or not os.getenv("SMTP_USER"):
        return "skipped", "Email isn't configured on the server (SMTP_HOST / SMTP_USER)."
    try:
        from app.core.email import send_email

        send_email(to, f"[Maintenance IO] {subject}", body)
        return "sent", ""
    except Exception as e:  # noqa: BLE001
        return "failed", f"{type(e).__name__}: {str(e)[:200]}"


def _post(url: str, payload: dict, secret: str = "") -> tuple[str, str]:
    body = json.dumps(payload).encode()
    headers = {"Content-Type": "application/json"}
    if secret:
        headers["X-Aakaar-Signature"] = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    f = netguard.fetch(url, method="POST", headers=headers, body=body, timeout=10, max_bytes=64 * 1024, max_redirects=0)
    if not f.ok_transport:
        return "failed", f.error or "unreachable"
    return ("sent", "") if 200 <= (f.status or 0) < 300 else ("failed", f"HTTP {f.status}")


def deliver(project: MaintProject, inc: Optional[MaintIncident], event: str, title: str, body: str, severity: str, admins_only: bool = False, only: Optional[str] = None) -> int:
    """In-app for members, then each enabled channel at or above its severity. Returns deliveries attempted.

    only=<channel id>: just that channel, no in-app notices, no quiet hours (channel tests).
    """
    incident_id = inc.id if inc else None
    if not only:
        for email in member_emails(project.id, "admin" if admins_only else "viewer"):
            _record(project.id, incident_id, "in_app", email, event, title, body, severity)
    quiet = _quiet(project) and severity != "critical" and not only
    with session() as s:
        q = select(MaintChannel).where(MaintChannel.project_id == project.id)
        q = q.where(MaintChannel.id == only) if only else q.where(MaintChannel.enabled == True)  # noqa: E712
        channels = [MaintChannel.model_validate(c.model_dump()) for c in s.exec(q).all()]
    sent = 0
    for ch in channels:
        if SEV_RANK.get(severity, 1) < SEV_RANK.get(ch.min_severity, 1) and event not in ("resolved", "awaiting_approval", "report", "test"):
            continue
        label = ch.label or ch.kind
        if quiet:
            _record(project.id, incident_id, ch.kind, label, event, title, body, severity, "skipped", "Quiet hours (only critical alerts go out).")
            continue
        sent += 1
        try:
            if ch.kind == "email":
                allowed = set(member_emails(project.id, "admin" if admins_only else "viewer"))
                for to in [r for r in (ch.recipients or sorted(allowed)) if r in allowed]:
                    st, why = _send_email(to, title, body)
                    _record(project.id, incident_id, "email", to, event, title, body, severity, st, why)
            elif ch.kind == "slack":
                st, why = _post(vault.open_(ch.target_enc), {"text": f"*{title}*\n{body}"})
                _record(project.id, incident_id, "slack", label, event, title, body, severity, st, why)
            elif ch.kind == "teams":  # Teams incoming webhook / Workflows: a text message
                st, why = _post(vault.open_(ch.target_enc), {"text": f"**{title}**\n\n" + body.replace("\n", "\n\n")})
                _record(project.id, incident_id, "teams", label, event, title, body, severity, st, why)
            elif ch.kind == "webhook":
                payload = {"event": event, "title": title, "body": body, "severity": severity, "project": {"id": project.id, "name": project.name},
                           "incident": {"id": inc.id, "status": inc.status, "category": inc.category} if inc else None, "sent_at": iso(utcnow())}
                st, why = _post(vault.open_(ch.target_enc), payload, vault.open_(ch.secret_enc) if ch.secret_enc else "")
                _record(project.id, incident_id, "webhook", label, event, title, body, severity, st, why)
        except Exception as e:  # noqa: BLE001 — a broken channel must not stop the others
            _record(project.id, incident_id, ch.kind, label, event, title, body, severity, "failed", f"{type(e).__name__}: {str(e)[:200]}")
    return sent


def incident(project: MaintProject, inc: MaintIncident, kind: str, extra: str = "") -> None:
    """Announce an incident event — once per (incident, event) except repair updates."""
    if inc.severity == "info":
        return
    key = f"{kind}:{inc.severity}" if kind == "escalated" else kind
    if kind not in ("repair", "reminder"):
        with session() as s:
            row = s.get(MaintIncident, inc.id)
            sent = dict(row.notified or {})
            if kind != "reopened" and sent.get(key):
                return
            sent[key] = iso(utcnow())
            row.notified = sent
            s.add(row)
            s.commit()
    title, body = compose(project, inc, kind, extra)
    deliver(project, inc, kind, title, body, "info" if kind == "resolved" else inc.severity, admins_only=kind == "awaiting_approval")
    log_activity(project.id, "notified", f"Notified: {title}", "system", incident_id=inc.id, event=kind)


def escalate() -> int:
    """Reminders for unresolved critical incidents. Returns reminders sent."""
    from app.maintenance.incidents import OPEN_STATES

    now = utcnow()
    n = 0
    with session() as s:
        rows = s.exec(select(MaintIncident).where(MaintIncident.severity == "critical", MaintIncident.status.in_(OPEN_STATES))).all()  # type: ignore[attr-defined]
        rows = [MaintIncident.model_validate(r.model_dump()) for r in rows]
    for inc in rows:
        with session() as s:
            project = s.get(MaintProject, inc.project_id)
            project = MaintProject.model_validate(project.model_dump()) if project else None
        if not project:
            continue
        al = project.alerting or {}
        after, max_n = int(al.get("escalate_after_min") or 60), int(al.get("max_reminders") if al.get("max_reminders") is not None else 3)
        sent = dict(inc.notified or {})
        reminders = int(sent.get("reminders", 0))
        last = sent.get("last_reminder") or sent.get("opened") or sent.get("reopened") or iso(inc.first_seen)
        last_dt = datetime.fromisoformat(str(last).replace("Z", "+00:00"))
        if reminders >= max_n or now - last_dt < timedelta(minutes=after):
            continue
        with session() as s:
            row = s.get(MaintIncident, inc.id)
            row.notified = {**(row.notified or {}), "reminders": reminders + 1, "last_reminder": iso(now)}
            s.add(row)
            s.commit()
        mins = int((now - (inc.first_seen if inc.first_seen.tzinfo else inc.first_seen.replace(tzinfo=now.tzinfo))).total_seconds() // 60)
        incident(project, inc, "reminder", f"Unresolved for {mins} minutes (reminder {reminders + 1} of {max_n}).")
        n += 1
    return n


# ── channels ─────────────────────────────────────────────────────────────────
def public_channel(c: MaintChannel) -> dict:
    target = ""
    if c.target_enc:
        try:
            t = vault.open_(c.target_enc)
            target = t.split("//", 1)[-1].split("/", 1)[0] + "/…"
        except Exception:  # noqa: BLE001
            target = "…"
    return {"id": c.id, "kind": c.kind, "label": c.label, "recipients": c.recipients, "target": target, "signed": bool(c.secret_enc),
            "min_severity": c.min_severity, "enabled": c.enabled, "created_at": iso(c.created_at)}


def list_channels(project_id: str) -> list[dict]:
    with session() as s:
        return [public_channel(c) for c in s.exec(select(MaintChannel).where(MaintChannel.project_id == project_id).order_by(MaintChannel.created_at)).all()]  # type: ignore[arg-type]


def add_channel(a, data: dict) -> dict:
    a.need("connect_integrations")
    kind = data.get("kind")
    if kind not in ("email", "slack", "teams", "webhook"):
        raise MaintError("INVALID", "Channel must be email, slack, teams or webhook.")
    sev = data.get("min_severity") or "warning"
    if sev not in SEV_RANK:
        raise MaintError("INVALID", "Severity must be info, warning or critical.")
    ch = MaintChannel(project_id=a.project.id, kind=kind, label=str(data.get("label") or kind.capitalize())[:60], min_severity=sev)
    if kind == "email":
        members = set(member_emails(a.project.id))
        rec = [str(r).strip().lower() for r in (data.get("recipients") or [])]
        bad = [r for r in rec if r not in members]
        if bad:
            raise MaintError("INVALID", f"Emails go to project members only — invite {', '.join(bad[:3])} first.")
        ch.recipients = rec
    else:
        url = str(data.get("url") or "").strip()
        try:
            netguard.validate_url(url)
            if not url.startswith("https://"):
                raise ValueError("Use an https:// webhook address.")
            netguard.resolve_public(netguard.validate_url(url)[1])
        except (ValueError, netguard.Blocked, LookupError) as e:
            raise MaintError("INVALID_URL", str(e)) from None
        if kind == "slack" and not url.startswith("https://hooks.slack.com/"):
            raise MaintError("INVALID_URL", "Use a Slack incoming-webhook URL (https://hooks.slack.com/…).")
        teams_host = (netguard.validate_url(url)[1] or "")
        if kind == "teams" and not (teams_host.endswith(".webhook.office.com") or teams_host.endswith(".logic.azure.com") or teams_host.endswith(".powerplatform.com") or teams_host == "outlook.office.com"):
            raise MaintError("INVALID_URL", "Use a Microsoft Teams incoming-webhook or Workflows URL (…webhook.office.com / …logic.azure.com).")
        ch.target_enc = vault.seal(url)
        if kind == "webhook":
            import secrets as _secrets

            secret = str(data.get("secret") or _secrets.token_urlsafe(24))
            ch.secret_enc = vault.seal(secret)
    with session() as s:
        s.add(ch)
        s.commit()
        s.refresh(ch)
        out = public_channel(ch)
    if kind == "webhook":
        out["secret"] = vault.open_(ch.secret_enc)  # shown once, for verifying signatures
    log_activity(a.project.id, "channel", f"Added {kind} notifications ({ch.label})", a.actor)
    return out


def update_channel(a, channel_id: str, data: dict) -> dict:
    a.need("connect_integrations")
    with session() as s:
        ch = s.get(MaintChannel, channel_id)
        if not ch or ch.project_id != a.project.id:
            raise MaintError("NOT_FOUND", "Channel not found.", 404)
        if "enabled" in data:
            ch.enabled = bool(data["enabled"])
        if data.get("min_severity") in SEV_RANK:
            ch.min_severity = data["min_severity"]
        if "recipients" in data and ch.kind == "email":
            members = set(member_emails(a.project.id))
            ch.recipients = [r for r in (str(x).strip().lower() for x in data["recipients"]) if r in members]
        s.add(ch)
        s.commit()
        s.refresh(ch)
        return public_channel(ch)


def remove_channel(a, channel_id: str) -> None:
    a.need("connect_integrations")
    with session() as s:
        ch = s.get(MaintChannel, channel_id)
        if not ch or ch.project_id != a.project.id:
            raise MaintError("NOT_FOUND", "Channel not found.", 404)
        label = ch.label
        s.delete(ch)
        s.commit()
    log_activity(a.project.id, "channel", f"Removed notifications ({label}); its webhook address was deleted", a.actor)


def test_channel(a, channel_id: str) -> dict:
    a.need("connect_integrations")
    with session() as s:
        ch = s.get(MaintChannel, channel_id)
        if not ch or ch.project_id != a.project.id:
            raise MaintError("NOT_FOUND", "Channel not found.", 404)
        label = ch.label
        before = s.exec(select(MaintNotice.id).order_by(MaintNotice.id.desc())).first() or 0  # type: ignore[attr-defined]
    title = f"Test notification for {a.project.name}"
    body = f"This is a test from Maintenance IO, sent by {a.actor}. If you can read it, this channel works."
    deliver(a.project, None, "test", title, body, "critical", only=channel_id)
    with session() as s:
        rows = s.exec(select(MaintNotice).where(MaintNotice.id > before, MaintNotice.project_id == a.project.id, MaintNotice.channel != "in_app")).all()  # type: ignore[operator]
    return {"channel": label, "results": [{"channel": r.channel, "recipient": r.recipient, "status": r.status, "detail": r.detail} for r in rows]}


def inbox(user: dict, limit: int = 50) -> dict:
    email = str(user.get("email") or "").lower()
    with session() as s:
        rows = s.exec(select(MaintNotice).where(MaintNotice.channel == "in_app", MaintNotice.recipient == email).order_by(MaintNotice.at.desc()).limit(limit)).all()  # type: ignore[attr-defined]
        projects = {p.id: p.name for p in s.exec(select(MaintProject).where(MaintProject.id.in_({r.project_id for r in rows} or {""}))).all()}  # type: ignore[attr-defined]
    return {
        "unread": sum(1 for r in rows if not r.read),
        "items": [{"id": r.id, "project_id": r.project_id, "project": projects.get(r.project_id, ""), "incident_id": r.incident_id, "event": r.event, "title": r.title,
                   "body": r.body, "severity": r.severity, "read": r.read, "at": iso(r.at)} for r in rows],
    }


def mark_read(user: dict, ids: Optional[list] = None) -> None:
    email = str(user.get("email") or "").lower()
    with session() as s:
        q = select(MaintNotice).where(MaintNotice.channel == "in_app", MaintNotice.recipient == email, MaintNotice.read == False)  # noqa: E712
        if ids:
            q = q.where(MaintNotice.id.in_(ids))  # type: ignore[attr-defined]
        for r in s.exec(q).all():
            r.read = True
            s.add(r)
        s.commit()


def deliveries(project_id: str, limit: int = 100) -> list[dict]:
    with session() as s:
        rows = s.exec(select(MaintNotice).where(MaintNotice.project_id == project_id, MaintNotice.channel != "in_app").order_by(MaintNotice.at.desc()).limit(limit)).all()  # type: ignore[attr-defined]
    return [{"channel": r.channel, "recipient": r.recipient, "event": r.event, "title": r.title, "status": r.status, "detail": r.detail, "at": iso(r.at)} for r in rows]
