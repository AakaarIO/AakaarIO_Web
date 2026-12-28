"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { crmApi } from "@/shared/lib/api-client";
import { useAuthStore } from "@/store/auth-store";

/** Meeting attendance through ORION's Join button (routers/meeting_attendance.py). */
const key = ["orion", "meetings"] as const;
const M = "/api/v1/meetings";

function useSignedIn() {
  return useAuthStore((s) => Boolean(s.accessToken));
}

export interface Presence {
  event_id: string | null;
  title: string;
  start_at: string;
  end_at: string;
  in_meeting: boolean;
  joined_at: string;
  seconds: number;
}

/** A meeting I'm invited to that is starting or under way, which I haven't been in yet. */
export interface Starting {
  event_id: string;
  title: string;
  start_at: string;
  end_at: string;
  live: boolean;
}

export function useActiveMeeting() {
  const enabled = useSignedIn();
  return useQuery({
    queryKey: [...key, "active"],
    queryFn: () => crmApi<{ active: Presence | null; next?: Starting | null }>(`${M}/me/active`),
    enabled,
    refetchInterval: 30_000,
  });
}

export const joinMeeting = (eventId: string) =>
  crmApi<Presence & { url: string | null }>(`${M}/${eventId}/join`, { method: "POST" });
export const heartbeat = (eventId: string) => crmApi<Presence>(`${M}/${eventId}/heartbeat`, { method: "POST" });

export function useLeaveMeeting() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (eventId: string) => crmApi<Presence>(`${M}/${eventId}/leave`, { method: "POST" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
}

/** Call after any Join button, so the "In meeting" bar appears straight away. */
export function useRefreshPresence() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: [...key, "active"] });
}

export type Status = "invited" | "joined" | "left" | "not_joined";

export interface Counts {
  invited: number;
  joined: number;
  active: number;
  left: number;
  not_joined: number;
  waiting: number;
}

export interface MeetingRow {
  id: string;
  title: string;
  start_at: string;
  end_at: string;
  state: "live" | "upcoming" | "ended";
  organiser: string;
  sync_up: boolean;
  counts: Counts;
}

export function useMeetingsAttendance(days: number, enabled: boolean) {
  const signedIn = useSignedIn();
  return useQuery({
    queryKey: [...key, "list", days],
    queryFn: () => crmApi<{ meetings: MeetingRow[]; as_of: string }>(`${M}/attendance?days=${days}`),
    enabled: signedIn && enabled,
    refetchInterval: 10_000,
    refetchOnWindowFocus: true,
  });
}

export interface PersonRow {
  user_id: string;
  name: string;
  invited: number;
  joined: number;
  missed: number;
  minutes: number;
  rate: number | null;
}

export function usePeopleAttendance(days: number, enabled: boolean) {
  const signedIn = useSignedIn();
  return useQuery({
    queryKey: [...key, "people", days],
    queryFn: () => crmApi<{ days: number; people: PersonRow[] }>(`${M}/attendance/people?days=${days}`),
    enabled: signedIn && enabled,
    refetchInterval: 30_000,
  });
}

export interface MeetingDetail {
  id: string;
  title: string;
  start_at: string;
  end_at: string;
  state: "live" | "upcoming" | "ended";
  counts: Counts;
  participants: {
    user_id: string;
    name: string;
    invited: boolean;
    organiser: boolean;
    status: Status;
    first_joined_at: string | null;
    left_at: string | null;
    joins: number;
    minutes: number;
  }[];
  history: { name: string; kind: "join" | "leave" | "timeout"; at: string }[];
  as_of: string;
}

export function useMeetingDetail(id: string | null) {
  const signedIn = useSignedIn();
  return useQuery({
    queryKey: [...key, "detail", id],
    queryFn: () => crmApi<MeetingDetail>(`${M}/${id}/attendance`),
    enabled: signedIn && Boolean(id),
    refetchInterval: 10_000,
  });
}
