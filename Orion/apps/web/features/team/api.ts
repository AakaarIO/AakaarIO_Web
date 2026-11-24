import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { crmApi } from "@/shared/lib/api-client";
import { useAuthStore } from "@/store/auth-store";

/** Teams and Sync-up rooms (CRM API: /api/v1/teams, /api/v1/syncup). */

export type TeamRole = "lead" | "member";
export type RoomAccess = "team" | "members";
/** How people meet. `meet_url` is the join link for all three. */
export type Video = "google_meet" | "zoom" | "link";

export interface Person {
  id: string;
  name: string;
  email: string;
}

export interface TeamMember extends Person {
  role: TeamRole;
}

export interface Team {
  id: string;
  name: string;
  description: string | null;
  members: TeamMember[];
  can_manage: boolean;
}

export interface TeamInput {
  name: string;
  description: string | null;
  members: { user_id: string; role: TeamRole }[];
}

export interface Meeting {
  id: string;
  room_id: string;
  title: string;
  agenda: string | null;
  start_at: string;
  end_at: string;
  invitees: string[];
  video: Video | null;
  meet_url: string | null;
  google_html_link: string | null;
  synced_to_google: boolean;
  can_edit: boolean;
  warning?: string | null;
}

export interface Room {
  id: string;
  name: string;
  description: string | null;
  access: RoomAccess;
  team: { id: string; name: string } | null;
  members: Person[];
  can_manage: boolean;
  upcoming: number;
  next_meeting: Meeting | null;
}

export interface RoomInput {
  name: string;
  description: string | null;
  team_id: string | null;
  access: RoomAccess;
  member_ids: string[];
}

export interface MeetingInput {
  title: string;
  agenda: string | null;
  start_at: string;
  end_at: string;
  /** null: everyone in the room. */
  attendee_ids: string[] | null;
  video: Video | "none";
  /** For "link": the https meeting link. */
  video_url: string | null;
}

const keys = {
  teams: ["orion", "teams"] as const,
  people: ["orion", "people"] as const,
  rooms: ["orion", "syncup", "rooms"] as const,
  meetings: (roomId: string, when: "upcoming" | "past") => ["orion", "syncup", "meetings", roomId, when] as const,
};

function useSignedIn() {
  return useAuthStore((state) => Boolean(state.accessToken));
}

// ── teams ────────────────────────────────────────────────────────────────────
export function useTeams() {
  const enabled = useSignedIn();
  return useQuery({ queryKey: keys.teams, queryFn: () => crmApi<Team[]>("/api/v1/teams"), enabled });
}

export function usePeople() {
  const enabled = useSignedIn();
  return useQuery({ queryKey: keys.people, queryFn: () => crmApi<Person[]>("/api/v1/teams/people"), enabled });
}

export function useTeamMutations() {
  const client = useQueryClient();
  // a team change can change who is in a full-team room
  const invalidate = () =>
    Promise.all([client.invalidateQueries({ queryKey: keys.teams }), client.invalidateQueries({ queryKey: keys.rooms })]);
  const create = useMutation({
    mutationFn: (body: TeamInput) => crmApi<Team>("/api/v1/teams", { method: "POST", body }),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: async ({ id, ...body }: TeamInput & { id: string }) => {
      await crmApi<Team>(`/api/v1/teams/${id}`, { method: "PATCH", body: { name: body.name, description: body.description } });
      return crmApi<Team>(`/api/v1/teams/${id}/members`, { method: "PUT", body: { members: body.members } });
    },
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => crmApi<void>(`/api/v1/teams/${id}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });
  return { create, update, remove };
}

// ── Sync-up ──────────────────────────────────────────────────────────────────
export function useRooms() {
  const enabled = useSignedIn();
  return useQuery({ queryKey: keys.rooms, queryFn: () => crmApi<Room[]>("/api/v1/syncup/rooms"), enabled });
}

export function useMeetings(roomId: string | null, when: "upcoming" | "past" = "upcoming") {
  const enabled = useSignedIn() && Boolean(roomId);
  return useQuery({
    queryKey: keys.meetings(roomId ?? "", when),
    queryFn: () => crmApi<Meeting[]>(`/api/v1/syncup/rooms/${roomId}/meetings?when=${when}`),
    enabled,
  });
}

/** A capsule's bookings between two instants (the week view). */
export function useMeetingsBetween(roomId: string | null, start: Date, end: Date) {
  const enabled = useSignedIn() && Boolean(roomId);
  const range = { start: start.toISOString(), end: end.toISOString() };
  return useQuery({
    queryKey: ["orion", "syncup", "meetings", roomId ?? "", "range", range.start, range.end] as const,
    queryFn: () => crmApi<Meeting[]>(`/api/v1/syncup/rooms/${roomId}/meetings?${new URLSearchParams(range)}`),
    enabled,
  });
}

export function useRoomMutations() {
  const client = useQueryClient();
  const invalidate = () => client.invalidateQueries({ queryKey: keys.rooms });
  const create = useMutation({
    mutationFn: (body: RoomInput) => crmApi<Room>("/api/v1/syncup/rooms", { method: "POST", body }),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: RoomInput & { id: string }) =>
      crmApi<Room>(`/api/v1/syncup/rooms/${id}`, { method: "PATCH", body }),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => crmApi<void>(`/api/v1/syncup/rooms/${id}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });
  return { create, update, remove };
}

export function useMeetingMutations(roomId: string) {
  const client = useQueryClient();
  const invalidate = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ["orion", "syncup", "meetings", roomId] }),
      client.invalidateQueries({ queryKey: keys.rooms }),
    ]);
  const schedule = useMutation({
    mutationFn: (body: MeetingInput) =>
      crmApi<Meeting>(`/api/v1/syncup/rooms/${roomId}/meetings`, { method: "POST", body }),
    onSuccess: invalidate,
  });
  const reschedule = useMutation({
    mutationFn: ({ id, ...body }: MeetingInput & { id: string }) =>
      crmApi<Meeting>(`/api/v1/syncup/rooms/${roomId}/meetings/${id}`, { method: "PATCH", body }),
    onSuccess: invalidate,
  });
  const cancel = useMutation({
    mutationFn: (id: string) => crmApi<void>(`/api/v1/syncup/rooms/${roomId}/meetings/${id}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });
  return { schedule, reschedule, cancel };
}

/** The link to open now: Zoom's host link for the organiser and managers, else the join link. */
export interface StartLink {
  url: string;
  host: boolean;
  video: Video | null;
  warning: string | null;
}

export const startMeeting = (roomId: string, meetingId: string) =>
  crmApi<StartLink>(`/api/v1/syncup/rooms/${roomId}/meetings/${meetingId}/start`, { method: "POST" });

// ── video apps: Zoom (connected here) and Google Calendar (connected on Calendar) ──
export interface AppStatus {
  configured: boolean;
  connected: boolean;
  account: string | null;
  status: string | null;
  last_error: string | null;
}

export function useVideoApps() {
  const enabled = useSignedIn();
  const zoom = useQuery({ queryKey: ["orion", "video", "zoom"], queryFn: () => crmApi<AppStatus>("/api/v1/calendar/zoom"), enabled });
  const google = useQuery({ queryKey: ["orion", "video", "google"], queryFn: () => crmApi<AppStatus>("/api/v1/calendar/google"), enabled });
  return { zoom: zoom.data ?? null, google: google.data ?? null, refetch: () => Promise.all([zoom.refetch(), google.refetch()]) };
}

export const zoomRedirectUri = () =>
  `${window.location.origin}${(process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/$/, "")}/sync-up/zoom`;
export const zoomAuthorize = () =>
  crmApi<{ url: string }>(`/api/v1/calendar/zoom/authorize?redirect_uri=${encodeURIComponent(zoomRedirectUri())}`);
export const zoomCallback = (code: string, state: string) =>
  crmApi<{ connected: boolean; account: string }>("/api/v1/calendar/zoom/callback", {
    method: "POST",
    body: { code, state, redirect_uri: zoomRedirectUri() },
  });
export const zoomDisconnect = () => crmApi<void>("/api/v1/calendar/zoom", { method: "DELETE" });
