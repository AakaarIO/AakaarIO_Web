import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { crmApi } from "@/shared/lib/api-client";
import { optimisticList, tempId } from "@/shared/lib/optimistic";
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
  level: number;
  level_name: string;
  /** Whether you may open this person's performance. */
  performance: boolean;
}

export interface Team {
  id: string;
  name: string;
  description: string | null;
  members: TeamMember[];
  /** The Managers (or above) these people report to. */
  managers: { id: string; name: string }[];
  can_manage: boolean;
  /** Whether you may see the team's tasks and sessions. */
  can_see_work: boolean;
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
  all_day?: boolean;
  /** Shared by the dates of one repeating meeting. */
  series_id?: string | null;
  /** Meetings the create made: more than 1 for a series. */
  count?: number;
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
  all_day?: boolean;
  /** The later dates of a repeating meeting (create only). */
  repeats?: { start_at: string; end_at: string }[];
}

/** Book a meeting (or a series) in a capsule, from anywhere (Calendar uses it too). */
export const scheduleInRoom = (roomId: string, body: MeetingInput) =>
  crmApi<Meeting>(`/api/v1/syncup/rooms/${roomId}/meetings`, { method: "POST", body });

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
  // a team change can change who is in a full-team room, so rooms refresh too
  const people = () => client.getQueryData<Person[]>(keys.people) ?? [];
  const toMembers = (members: TeamInput["members"]): TeamMember[] =>
    members.flatMap(({ user_id, role }) => {
      const person = people().find((p) => p.id === user_id);
      return person ? [{ level: 1, level_name: "", performance: false, ...person, role }] : [];
    });
  const create = useMutation({
    mutationFn: (body: TeamInput) => crmApi<Team>("/api/v1/teams", { method: "POST", body }),
    ...optimisticList<Team, TeamInput>(client, keys.teams, (list, body) => [
      ...list,
      { id: tempId(), name: body.name, description: body.description, members: toMembers(body.members), managers: [], can_manage: true, can_see_work: true },
    ], "Couldn't create the team", [keys.rooms]),
  });
  const update = useMutation({
    mutationFn: async ({ id, ...body }: TeamInput & { id: string }) => {
      await crmApi<Team>(`/api/v1/teams/${id}`, { method: "PATCH", body: { name: body.name, description: body.description } });
      return crmApi<Team>(`/api/v1/teams/${id}/members`, { method: "PUT", body: { members: body.members } });
    },
    ...optimisticList<Team, TeamInput & { id: string }>(client, keys.teams, (list, { id, ...body }) =>
      list.map((t) => (t.id === id ? { ...t, name: body.name, description: body.description, members: toMembers(body.members) } : t)),
    "Couldn't save the team", [keys.rooms]),
  });
  const remove = useMutation({
    mutationFn: (id: string) => crmApi<void>(`/api/v1/teams/${id}`, { method: "DELETE" }),
    ...optimisticList<Team, string>(client, keys.teams, (list, id) => list.filter((t) => t.id !== id),
      "Couldn't delete the team", [keys.rooms]),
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
  const create = useMutation({
    mutationFn: (body: RoomInput) => crmApi<Room>("/api/v1/syncup/rooms", { method: "POST", body }),
    // a new room has no id until the server answers, so it appears on success
    onSuccess: () => client.invalidateQueries({ queryKey: keys.rooms }),
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: RoomInput & { id: string }) =>
      crmApi<Room>(`/api/v1/syncup/rooms/${id}`, { method: "PATCH", body }),
    ...optimisticList<Room, RoomInput & { id: string }>(client, keys.rooms, (list, { id, name, description, access }) =>
      list.map((r) => (r.id === id ? { ...r, name, description, access } : r)), "Couldn't save the capsule"),
  });
  const remove = useMutation({
    mutationFn: (id: string) => crmApi<void>(`/api/v1/syncup/rooms/${id}`, { method: "DELETE" }),
    ...optimisticList<Room, string>(client, keys.rooms, (list, id) => list.filter((r) => r.id !== id),
      "Couldn't delete the capsule"),
  });
  return { create, update, remove };
}

export function useMeetingMutations(roomId: string) {
  const client = useQueryClient();
  const meetingsKey = ["orion", "syncup", "meetings", roomId] as const;
  const schedule = useMutation({
    mutationFn: (body: MeetingInput) => scheduleInRoom(roomId, body),
    // the server decides which list (upcoming, a date range) a new meeting lands in
    onSuccess: () =>
      Promise.all([client.invalidateQueries({ queryKey: meetingsKey }), client.invalidateQueries({ queryKey: keys.rooms })]),
  });
  const reschedule = useMutation({
    mutationFn: ({ id, ...body }: MeetingInput & { id: string }) =>
      crmApi<Meeting>(`/api/v1/syncup/rooms/${roomId}/meetings/${id}`, { method: "PATCH", body }),
    ...optimisticList<Meeting, MeetingInput & { id: string }>(client, meetingsKey, (list, { id, title, agenda, start_at, end_at }) =>
      list.map((m) => (m.id === id ? { ...m, title, agenda, start_at, end_at } : m)),
    "Couldn't update the meeting", [keys.rooms]),
  });
  const cancel = useMutation({
    mutationFn: (id: string) => crmApi<void>(`/api/v1/syncup/rooms/${roomId}/meetings/${id}`, { method: "DELETE" }),
    ...optimisticList<Meeting, string>(client, meetingsKey, (list, id) => list.filter((m) => m.id !== id),
      "Couldn't cancel the meeting", [keys.rooms]),
  });
  /** Cancel a date of a series and every later date. */
  const cancelFollowing = useMutation({
    mutationFn: (id: string) =>
      crmApi<void>(`/api/v1/syncup/rooms/${roomId}/meetings/${id}?following=true`, { method: "DELETE" }),
    onSettled: () =>
      Promise.all([client.invalidateQueries({ queryKey: meetingsKey }), client.invalidateQueries({ queryKey: keys.rooms })]),
  });
  return { schedule, reschedule, cancel, cancelFollowing };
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

// ── team access (CRM API: /api/v1/teams/{id}/access) ─────────────────────────
/** One thing on the list an Owner or Admin can hand a team. */
export interface AccessItem {
  id: string;
  group: string;
  label: string;
  description: string;
  /** Items it can't work without; giving it gives them too. */
  needs: string[];
  /** False when the person setting it doesn't hold it themselves. */
  grantable: boolean;
}
export interface AccessGrant { item: string; applies_to: "members" | "leads" }
export interface AccessPerson { user_id: string; item: string; effect: "grant" | "exclude" }
export interface TeamAccess {
  team_id: string;
  items: AccessItem[];
  grants: AccessGrant[];
  people: AccessPerson[];
  /** The company keeps the GitHub page for teams given it. */
  github_by_team: boolean;
}

const accessKey = (teamId: string) => ["orion", "team-access", teamId] as const;

/** Owners and Admins only; the server refuses the rest. */
export function useTeamAccess(teamId: string, enabled: boolean) {
  return useQuery({ queryKey: accessKey(teamId), queryFn: () => crmApi<TeamAccess>(`/api/v1/teams/${teamId}/access`), enabled });
}

export function useTeamAccessMutations(teamId: string) {
  const client = useQueryClient();
  // what people may do changed: menus and pages read it again
  const refresh = () => Promise.all([client.invalidateQueries({ queryKey: accessKey(teamId) }), client.invalidateQueries({ queryKey: ["orion", "access"] })]);
  return {
    save: useMutation({
      mutationFn: (body: { grants: AccessGrant[]; people: AccessPerson[] }) => crmApi<TeamAccess>(`/api/v1/teams/${teamId}/access`, { method: "PUT", body }),
      onSuccess: refresh,
    }),
    setGithubByTeam: useMutation({
      mutationFn: (on: boolean) => crmApi<{ github_by_team: boolean }>("/api/v1/teams/access/settings", { method: "PUT", body: { github_by_team: on } }),
      onSuccess: () => client.invalidateQueries({ queryKey: ["orion", "team-access"] }),
    }),
  };
}
