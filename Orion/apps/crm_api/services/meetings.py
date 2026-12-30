"""Video and calendar for ORION meetings: Google Calendar (with Meet) and Zoom.

Shared by the Calendar and Sync-up routes so both follow one set of rules:
a meeting is always saved in ORION; Google and Zoom are best effort, and a
failure comes back as a warning, never as a lost meeting.
"""

from __future__ import annotations

import logging
import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from apps.crm_api.models.calendar_event import CalendarEvent
from apps.crm_api.services.work import zone_of
from shared.db.models.integration_connection import IntegrationConnection
from shared.integrations import google_calendar as gc
from shared.integrations import zoom as zm
from shared.integrations.connected_account import Credentials, seal, unseal

log = logging.getLogger(__name__)

#: What the video/calendar providers raise; callers catch this one tuple.
ProviderError = (gc.GoogleError, zm.ZoomError)


async def connection(
    db: AsyncSession, ws: uuid.UUID, provider: str = gc.PROVIDER
) -> IntegrationConnection | None:
    return (
        await db.execute(
            select(IntegrationConnection).where(
                IntegrationConnection.workspace_id == ws,
                IntegrationConnection.provider == provider,
            )
        )
    ).scalar_one_or_none()


async def _access_token(
    db: AsyncSession,
    conn: IntegrationConnection,
    fresh: Callable[[Credentials], tuple[Credentials, bool]],
    error: type[Exception],
) -> str:
    try:
        creds, changed = await run_in_threadpool(fresh, unseal(conn.encrypted_credential))  # type: ignore[arg-type]
    except error as exc:
        conn.status, conn.last_check_ok, conn.last_error = "error", False, str(exc)
        await db.flush()
        raise
    if changed:
        conn.encrypted_credential = seal(creds)
    return creds.access_token


async def google(db: AsyncSession, ws: uuid.UUID) -> tuple[IntegrationConnection, str] | None:
    """(connection, access token) when the workspace has Google Calendar connected."""
    conn = await connection(db, ws)
    if conn is None or not conn.encrypted_credential or not gc.configured():
        return None
    return conn, await _access_token(db, conn, gc.fresh, gc.GoogleError)


async def zoom(db: AsyncSession, ws: uuid.UUID) -> tuple[IntegrationConnection, str] | None:
    """(connection, access token) when the workspace has Zoom connected."""
    conn = await connection(db, ws, zm.PROVIDER)
    if conn is None or not conn.encrypted_credential or not zm.configured():
        return None
    return conn, await _access_token(db, conn, zm.fresh, zm.ZoomError)


def _event_kw(e: CalendarEvent, with_meet: bool, timezone: str) -> dict[str, Any]:
    return {
        "timezone": timezone,
        "title": e.title,
        "start": e.start_at,
        "end": e.end_at,
        "notes": e.notes,
        "location": e.location,
        "invitees": list(e.invitees or []),
        "with_meet": with_meet,
        "all_day": bool(e.all_day),
    }


async def _record(
    db: AsyncSession, conn: IntegrationConnection, ok: bool, error: str | None
) -> None:
    conn.last_check_at, conn.last_check_ok, conn.last_error = datetime.now(UTC), ok, error
    if ok:
        conn.status = "connected"
    await db.flush()


async def publish(
    db: AsyncSession, ws: uuid.UUID, e: CalendarEvent, *, google_meet: bool, new: bool,
    notify: bool = True,
) -> str | None:
    """Create or update the event on Google. Returns a warning for the user, or None.
    notify=False: Google adds it to the guests' calendars without emailing them."""
    try:
        g = await google(db, ws)
        if g:
            conn, token = g
            tz = str(await zone_of(db, ws, e.created_by))  # the organiser's zone
            if new or not e.google_event_id:
                kw = _event_kw(e, google_meet, tz)
                res = await run_in_threadpool(gc.create_event, token, notify=notify, **kw)
            else:
                res = await run_in_threadpool(
                    gc.update_event,
                    token,
                    e.google_event_id,
                    **_event_kw(e, google_meet and not e.meet_url, tz),
                )
            e.google_event_id, e.google_html_link = res["id"], res["html_link"]
            if google_meet and res["meet_url"]:
                e.meet_url, e.video = res["meet_url"], "google_meet"
            if new and e.video == "google_meet" and not e.location:
                e.location = "Google Meet"
            await _record(db, conn, True, None)
            await _skip_the_lobby(conn, token, e)
            return None
        if new and google_meet:
            return (
                "Saved in ORION only — connect Google Calendar to add a Meet link and email invites"
            )
        if not new and e.google_event_id:
            return "Updated in ORION only — Google Calendar is no longer connected"
        return None
    except gc.GoogleError as exc:
        return f"{'Saved' if new else 'Updated'} in ORION, but not on Google: {exc}"


async def _skip_the_lobby(conn: IntegrationConnection, token: str, e: CalendarEvent) -> None:
    """Open the meeting's Meet room so invited people aren't kept on "ask to join".

    Only when the connection was given that permission (connections made
    before it was asked for don't have it until Google is reconnected). The
    meeting is already saved, so a failure here is logged and nothing more.
    """
    if e.video != "google_meet" or not e.meet_url or gc.MEET_SCOPE not in (conn.scopes or []):
        return
    try:
        await run_in_threadpool(gc.open_room, token, e.meet_url)
    except (gc.GoogleError, httpx.HTTPError) as exc:
        log.warning("Couldn't open the Meet room for event %s: %s", e.id, exc)


def _zoom_kw(e: CalendarEvent) -> dict[str, Any]:
    return {"title": e.title, "start": e.start_at, "end": e.end_at, "agenda": e.notes}


async def publish_zoom(db: AsyncSession, ws: uuid.UUID, e: CalendarEvent) -> str | None:
    """Give the meeting a Zoom meeting (or update it). Returns a warning, or None."""
    try:
        z = await zoom(db, ws)
        if z is None:
            return "Saved without a Zoom link — connect Zoom to create Zoom meetings"
        conn, token = z
        if e.zoom_meeting_id:
            await run_in_threadpool(zm.update_meeting, token, e.zoom_meeting_id, **_zoom_kw(e))
        else:
            made = await run_in_threadpool(zm.create_meeting, token, **_zoom_kw(e))
            e.zoom_meeting_id, e.meet_url, e.location = made["id"], made["join_url"], "Zoom"
        await _record(db, conn, True, None)
        return None
    except zm.ZoomError as exc:
        return f"Saved in ORION, but not on Zoom: {exc}"


async def drop_zoom(db: AsyncSession, ws: uuid.UUID, e: CalendarEvent) -> None:
    """Delete the meeting's Zoom meeting, if it has one. Raises zm.ZoomError."""
    if not e.zoom_meeting_id:
        return
    z = await zoom(db, ws)
    if z:
        await run_in_threadpool(zm.delete_meeting, z[1], e.zoom_meeting_id)
    e.zoom_meeting_id = None


async def start_link(db: AsyncSession, ws: uuid.UUID, e: CalendarEvent, *, host: bool) -> str:
    """The link to open: Zoom's fresh host link for a host, else the join link.
    Raises zm.ZoomError if the host link can't be fetched."""
    if host and e.video == "zoom" and e.zoom_meeting_id:
        z = await zoom(db, ws)
        if z:
            return await run_in_threadpool(zm.host_url, z[1], e.zoom_meeting_id)
    return e.meet_url or ""


async def cancel(db: AsyncSession, ws: uuid.UUID, e: CalendarEvent) -> None:
    """Cancel on Google (Google emails the guests) and Zoom.
    Raises gc.GoogleError or zm.ZoomError."""
    await drop_zoom(db, ws, e)
    if not e.google_event_id:
        return
    g = await google(db, ws)
    if g:
        await run_in_threadpool(gc.delete_event, g[1], e.google_event_id)


__all__ = [
    "ProviderError",
    "cancel",
    "connection",
    "drop_zoom",
    "google",
    "publish",
    "publish_zoom",
    "start_link",
    "zoom",
]
