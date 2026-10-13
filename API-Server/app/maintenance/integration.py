# app/maintenance/integration.py
#
# Deployer.io → Maintenance IO. The two share project identity and events:
#
#   on_release()          called by the Site Host engine when a production
#                         release goes live. The first time, it registers the
#                         project with default monitoring (uptime, performance,
#                         deployment, + SSL / security headers on HTTPS) —
#                         unless MAINT_AUTO_REGISTER=false. Every time, it logs
#                         the release and runs the checks right away
#                         (post-release verification).
#   deployable()          a user's Deployer.io projects with a live production
#                         release, for "Connect deployed project".
#   connect_deployed()    register one of them now.
#
# Deployer.io stays responsible for deploying; Maintenance IO only reads its
# releases and asks it to roll back (an approved repair).

from __future__ import annotations

import logging
import os
from typing import Optional

from sqlmodel import select

from app.maintenance.models import MaintComponent, MaintProject, utcnow
from app.maintenance.service import Access, MaintError, add_component, create_project, log_activity, session

log = logging.getLogger("aakaario.maintenance.integration")
ACTIVE = False  # set by api.install(): only an app running Maintenance IO reacts to releases


def _site_project(owner_uid: str, site_project_id: str) -> Optional[dict]:
    from app.sitehost import engine as site

    for p in site.list_projects(owner_uid, 200):
        if p["project_id"] == site_project_id:
            return p
    return None


def _defaults(a: Access, actor: str) -> None:
    for kind in ("uptime", "performance", "deployment") + (("ssl", "security") if a.project.url.startswith("https://") else ()):
        try:
            add_component(a, kind, {}, actor=actor)
        except MaintError as e:
            log.info("default component %s skipped: %s", kind, e.message)


def _register(owner_uid: str, email: str, site: dict, actor: str) -> dict:
    url = site["live"].get("production", "")
    user = {"uid": owner_uid, "email": email}
    proj = create_project(user, {"name": site["name"] or site["project_id"], "url": url, "environment": "production", "project_type": "custom", "hosting": "Deployer.io"},
                          source="deployer", site_project_id=site["project_id"], verified=True)
    with session() as s:
        p = MaintProject.model_validate(s.get(MaintProject, proj["id"]).model_dump())
        from app.maintenance.models import MaintMember

        m = MaintMember.model_validate(s.exec(select(MaintMember).where(MaintMember.project_id == p.id, MaintMember.role == "owner")).first().model_dump())
    _defaults(Access(p, m, user), actor)
    return proj


def _auto_analyze(project_id: str) -> None:
    """Analyse the site after a production release (the blueprint keeps up with the app).

    MAINT_AUTO_ANALYZE: true (default, background thread) · inline (tests) · false.
    At most once every 6 hours per project.
    """
    mode = (os.getenv("MAINT_AUTO_ANALYZE") or "true").strip().lower()
    if mode in ("0", "false", "no", "off"):
        return
    from datetime import timedelta

    from app.maintenance import analysis
    from app.maintenance.models import MaintAnalysis

    with session() as s:
        p = s.get(MaintProject, project_id)
        if not p or not p.url:
            return
        p = MaintProject.model_validate(p.model_dump())
        last = s.exec(select(MaintAnalysis).where(MaintAnalysis.project_id == project_id).order_by(MaintAnalysis.created_at.desc())).first()  # type: ignore[attr-defined]
        if last and utcnow() - (last.created_at if last.created_at.tzinfo else last.created_at.replace(tzinfo=utcnow().tzinfo)) < timedelta(hours=6):
            return

    def run():
        try:
            analysis.analyze(p, "Deployer.io")
        except Exception:  # noqa: BLE001
            log.exception("auto-analysis failed")

    if mode == "inline":
        run()
    else:
        import threading

        threading.Thread(target=run, name="maint-analyze", daemon=True).start()


def on_release(dep) -> None:
    """Site Host hook: a release went live (never raises — deploying must not depend on monitoring)."""
    try:
        if dep.env != "production":
            return
        with session() as s:
            proj = s.exec(select(MaintProject).where(MaintProject.source == "deployer", MaintProject.site_project_id == dep.project_id, MaintProject.owner_uid == dep.owner_uid)).first()
            proj = MaintProject.model_validate(proj.model_dump()) if proj else None
        if proj is None:
            if (os.getenv("MAINT_AUTO_REGISTER") or "true").strip().lower() in ("0", "false", "no"):
                return
            site = _site_project(dep.owner_uid, dep.project_id)
            if not site or not site["live"].get("production"):
                return
            from app.models.user import User  # the owner's email, for membership and alerts

            email = ""
            try:
                from uuid import UUID

                with session() as s:
                    u = s.exec(select(User).where(User.uid == UUID(dep.owner_uid))).first()
                    email = u.email.lower() if u else ""
            except Exception:  # noqa: BLE001
                email = ""
            proj = _register(dep.owner_uid, email, site, "Deployer.io")
            log_activity(proj["id"], "deployment", f"Registered automatically after release {(dep.commit or dep.id)[:12]} went live", "Deployer.io", deployment_id=dep.id)
            _auto_analyze(proj["id"])
            return
        log_activity(proj.id, "deployment", f"Release {(dep.commit or dep.id)[:12]} went live — running post-release checks", "Deployer.io", deployment_id=dep.id)
        with session() as s:
            for c in s.exec(select(MaintComponent).where(MaintComponent.project_id == proj.id, MaintComponent.enabled == True)).all():  # noqa: E712
                c.next_run_at = utcnow()  # verify the new release now
                s.add(c)
            s.commit()
        _auto_analyze(proj.id)
    except Exception:  # noqa: BLE001
        log.exception("maintenance on_release failed")


def deployable(user: dict) -> list[dict]:
    from app.sitehost import engine as site

    uid = str(user.get("uid"))
    with session() as s:
        linked = {p.site_project_id for p in s.exec(select(MaintProject).where(MaintProject.source == "deployer", MaintProject.owner_uid == uid)).all()}
    out = []
    for p in site.list_projects(uid, 200):
        out.append({"project_id": p["project_id"], "name": p["name"], "live": p["live"], "latest": p["latest"], "connected": p["project_id"] in linked,
                    "production_url": p["live"].get("production")})
    return out


def connect_deployed(user: dict, site_project_id: str) -> dict:
    uid = str(user.get("uid"))
    with session() as s:
        if s.exec(select(MaintProject).where(MaintProject.source == "deployer", MaintProject.site_project_id == site_project_id, MaintProject.owner_uid == uid)).first():
            raise MaintError("ALREADY_CONNECTED", "This Deployer.io project is already monitored.", 409)
    site = _site_project(uid, site_project_id)
    if not site:
        raise MaintError("NOT_FOUND", "Deployer.io project not found.", 404)
    if not site["live"].get("production"):
        raise MaintError("NOT_LIVE", "Deploy this project to production first — Maintenance IO monitors live applications.", 409)
    return _register(uid, str(user.get("email") or "").lower(), site, str(user.get("email") or uid))
