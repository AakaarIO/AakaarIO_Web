"""CRM API — business operations. Runs on :8000.

Phase 1 mounts auth only; leads/deals/contacts/companies/tasks/automations
arrive in later phases.
"""

from __future__ import annotations

from fastapi import FastAPI

from apps.crm_api.routers import (
    access,
    aegis,
    agreements,
    analytics,
    auth,
    automation_store,
    automations,
    calendar,
    companies,
    company,
    contacts,
    deals,
    github,
    habits,
    leads,
    mail,
    meeting_attendance,
    notes,
    nova,
    people_ops,
    performance,
    pipeline_stages,
    session_resources,
    sessions,
    syncup,
    tasks,
    team_access,
    teams,
    vault,
)
from apps.crm_api.services.automation import automation_ticker
from shared.api import create_app

app: FastAPI = create_app(
    title="ORION CRM API",
    description="Business operations: leads, deals, contacts, companies, tasks, automations.",
    routers=[
        aegis.router,
        auth.router,
        leads.router,
        contacts.router,
        companies.router,
        company.router,
        deals.router,
        tasks.router,
        pipeline_stages.router,
        analytics.router,
        automation_store.router,
        automations.router,
        calendar.router,
        team_access.router,
        team_access.people_router,
        teams.router,
        syncup.router,
        access.router,
        sessions.router,
        session_resources.router,
        performance.router,
        vault.router,
        github.router,
        nova.router,
        people_ops.router,
        mail.router,
        agreements.router,
        meeting_attendance.router,
        notes.router,
        habits.router,
    ],
    background=[automation_ticker],
    service="crm-api",
    port=8000,
)

__all__ = ["app"]
