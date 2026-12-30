import { crmApi } from "@/shared/lib/api-client";
import type { CalendarEventKind } from "./types";

export interface ApiCalendarEvent {
  id: string;
  title: string;
  kind: CalendarEventKind;
  account: string | null;
  location: string | null;
  notes: string | null;
  start_at: string;
  end_at: string;
  invitees: string[];
  meet_url: string | null;
  google_html_link: string | null;
  synced_to_google: boolean;
  room_id?: string | null;
  all_day?: boolean;
  series_id?: string | null;
  /** The caller's part: they made it, they are invited, or neither. */
  your_role?: "organiser" | "invited" | null;
  /** Events the create made: more than 1 for a repeating meeting. */
  count?: number;
  warning?: string | null;
}

export interface CalendarEventInput {
  title: string;
  kind: CalendarEventKind;
  account: string | null;
  location: string | null;
  notes: string | null;
  start_at: string;
  end_at: string;
  invitees: string[];
  google_meet: boolean;
  all_day: boolean;
  /** The later dates of a repeating meeting (create only). */
  repeats?: { start_at: string; end_at: string }[];
}

export interface GoogleStatus {
  configured: boolean;
  connected: boolean;
  account: string | null;
  status: string | null;
  last_error: string | null;
  /** False: connected before ORION could open Meet rooms; reconnecting grants it. */
  instant_join?: boolean;
}

const BASE = "/api/v1/calendar";

export const listEvents = (start: Date, end: Date) =>
  crmApi<ApiCalendarEvent[]>(
    `${BASE}/events?start=${encodeURIComponent(start.toISOString())}&end=${encodeURIComponent(end.toISOString())}`,
  );
export const getEvent = (id: string) => crmApi<ApiCalendarEvent>(`${BASE}/events/${id}`);
export const createEvent = (body: CalendarEventInput) =>
  crmApi<ApiCalendarEvent>(`${BASE}/events`, { method: "POST", body });
export const updateEvent = (id: string, body: CalendarEventInput) =>
  crmApi<ApiCalendarEvent>(`${BASE}/events/${id}`, { method: "PATCH", body });
/** `following`: also delete the later dates of its repeating series. */
export const deleteEvent = (id: string, following = false) =>
  crmApi<void>(`${BASE}/events/${id}${following ? "?following=true" : ""}`, { method: "DELETE" });
export const listTeam = () => crmApi<{ email: string; name: string }[]>(`${BASE}/team`);

export const googleStatus = () => crmApi<GoogleStatus>(`${BASE}/google`);
export const googleRedirectUri = () =>
  `${window.location.origin}${(process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "")}/calendar/google`;
export const googleAuthorize = () =>
  crmApi<{ url: string }>(`${BASE}/google/authorize?redirect_uri=${encodeURIComponent(googleRedirectUri())}`);
export const googleCallback = (code: string, state: string) =>
  crmApi<{ connected: boolean; account: string }>(`${BASE}/google/callback`, {
    method: "POST",
    body: { code, state, redirect_uri: googleRedirectUri() },
  });
export const googleDisconnect = () => crmApi<void>(`${BASE}/google`, { method: "DELETE" });
