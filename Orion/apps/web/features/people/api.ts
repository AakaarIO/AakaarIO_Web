"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { crmApi } from "@/shared/lib/api-client";
import { useAuthStore } from "@/store/auth-store";

/** Leave, attendance and notifications: one server module (routers/people_ops.py). */
const key = ["orion", "people"] as const;

function useSignedIn() {
  return useAuthStore((s) => Boolean(s.accessToken));
}

// ── notifications ─────────────────────────────────────────────────────────
export type Category = "task" | "leave" | "meeting" | "attendance" | "team" | "automation";

export interface Note {
  id: string;
  category: Category;
  event: string;
  title: string;
  body: string;
  facts: [string, string][];
  link: string | null;
  read: boolean;
  at: string;
  email: "pending" | "sent" | "failed" | "skipped";
  sent_at: string | null;
}

export interface Inbox {
  items: Note[];
  unread: number;
}

export function useInbox(opts: { unread?: boolean; category?: Category | "all"; limit?: number; emailed?: boolean; q?: string } = {}) {
  const enabled = useSignedIn();
  const params = new URLSearchParams();
  if (opts.unread) params.set("unread", "true");
  if (opts.category && opts.category !== "all") params.set("category", opts.category);
  if (opts.emailed) params.set("emailed", "true");
  if (opts.q?.trim()) params.set("q", opts.q.trim());
  params.set("limit", String(opts.limit ?? 30));
  return useQuery({
    queryKey: [...key, "inbox", opts.unread ?? false, opts.category ?? "all", opts.limit ?? 30, opts.emailed ?? false, opts.q ?? ""],
    queryFn: () => crmApi<Inbox>(`/api/v1/notifications?${params}`),
    enabled,
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  });
}

export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (what: { ids?: string[]; all?: boolean }) =>
      crmApi<{ marked: number }>("/api/v1/notifications/read", {
        method: "POST",
        body: { ids: what.ids ?? [], all: what.all ?? false },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [...key, "inbox"] }),
  });
}

export interface Preferences {
  email: Record<Category, boolean>;
  labels: Record<Category, string>;
  manages_people: boolean;
}

export function usePreferences() {
  const enabled = useSignedIn();
  return useQuery({
    queryKey: [...key, "preferences"],
    queryFn: () => crmApi<Preferences>("/api/v1/notifications/preferences"),
    enabled,
  });
}

export function useSetPreference() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (email: Partial<Record<Category, boolean>>) =>
      crmApi<Preferences>("/api/v1/notifications/preferences", { method: "PUT", body: { email } }),
    onSuccess: (data) => qc.setQueryData([...key, "preferences"], data),
  });
}

export interface LogItem {
  id: string;
  to: string;
  category: Category;
  event: string;
  title: string;
  status: "pending" | "sent" | "failed" | "skipped";
  attempts: number;
  error: string | null;
  at: string;
  sent_at: string | null;
  next_try: string | null;
}

export interface DeliveryLog {
  last_7_days: Record<"sent" | "pending" | "failed" | "skipped", number>;
  items: LogItem[];
}

export function useDeliveryLog(state: string, enabled: boolean) {
  const signedIn = useSignedIn();
  const q = state === "all" ? "" : `&state=${state}`;
  return useQuery({
    queryKey: [...key, "log", state],
    queryFn: () => crmApi<DeliveryLog>(`/api/v1/notifications/log?limit=100${q}`),
    enabled: signedIn && enabled,
    refetchInterval: 20_000,
  });
}

export function useRetryFailed() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[] = []) =>
      crmApi<{ queued: number }>("/api/v1/notifications/log/retry", { method: "POST", body: { ids } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [...key, "log"] }),
  });
}

// ── leave ─────────────────────────────────────────────────────────────────
export type LeaveKind = "casual" | "sick" | "earned" | "unpaid" | "other";
export type LeaveState = "pending" | "approved" | "rejected" | "cancelled";

export const LEAVE_KINDS: { id: LeaveKind; label: string }[] = [
  { id: "casual", label: "Casual leave" },
  { id: "sick", label: "Sick leave" },
  { id: "earned", label: "Earned leave" },
  { id: "unpaid", label: "Unpaid leave" },
  { id: "other", label: "Other" },
];

export interface Leave {
  id: string;
  user_id: string;
  person: string;
  kind: LeaveKind;
  kind_label: string;
  starts_on: string;
  ends_on: string;
  half_day: boolean;
  days: number;
  reason: string | null;
  status: LeaveState;
  decided_by: string;
  /** Who the person sent it to, when they chose someone. */
  approver_id: string | null;
  approver: string;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string | null;
  can_decide: boolean;
}

export function useMyLeave() {
  const enabled = useSignedIn();
  return useQuery({
    queryKey: [...key, "leave", "mine"],
    queryFn: () => crmApi<{ requests: Leave[]; taken_this_year: Partial<Record<LeaveKind, number>> }>("/api/v1/leave"),
    enabled,
  });
}

export function useTeamLeave(state: LeaveState | "all") {
  const enabled = useSignedIn();
  const q = state === "all" ? "" : `?state=${state}`;
  return useQuery({
    queryKey: [...key, "leave", "team", state],
    queryFn: () => crmApi<{ requests: Leave[]; manages: boolean }>(`/api/v1/leave/team${q}`),
    enabled,
    refetchInterval: 30_000,
  });
}

export interface LeaveInput {
  kind: LeaveKind;
  starts_on: string;
  ends_on: string;
  half_day: boolean;
  reason?: string;
  /** Who to send it to. Left out: everyone who can decide it. */
  approver_id?: string;
}

export interface LeaveApprover {
  id: string;
  name: string;
  level_name: string;
  manages_you: boolean;
}

/** Who you can send a leave request to: whoever manages you, and every Admin and Owner. */
export function useLeaveApprovers() {
  const enabled = useSignedIn();
  return useQuery({
    queryKey: [...key, "leave", "approvers"],
    queryFn: () => crmApi<{ approvers: LeaveApprover[] }>("/api/v1/leave/approvers"),
    enabled,
    staleTime: 60_000,
  });
}

export function useLeaveActions() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: [...key, "leave"] });
  return {
    ask: useMutation({
      mutationFn: (body: LeaveInput) => crmApi<Leave>("/api/v1/leave", { method: "POST", body }),
      onSuccess: done,
    }),
    decide: useMutation({
      mutationFn: ({ id, verdict, note }: { id: string; verdict: "approve" | "reject"; note?: string }) =>
        crmApi<Leave>(`/api/v1/leave/${id}/${verdict}`, { method: "POST", body: { note: note || null } }),
      onSuccess: done,
    }),
    cancel: useMutation({
      mutationFn: (id: string) => crmApi<Leave>(`/api/v1/leave/${id}/cancel`, { method: "POST" }),
      onSuccess: done,
    }),
  };
}

// ── attendance ────────────────────────────────────────────────────────────
export interface Attendance {
  id: string;
  user_id: string;
  person: string;
  day: string;
  in_at: string;
  in_where: string;
  in_map: string | null;
  out_at: string | null;
  out_where: string | null;
  out_map: string | null;
  hours: number;
}

export interface TeamDay {
  day: string;
  manages: boolean;
  people: {
    user_id: string;
    name: string;
    state: "in" | "out" | "absent" | "on_leave";
    record: Attendance | null;
  }[];
}

/** Your leave as it bears on punching in today. */
export interface LeaveToday {
  /** on_leave: approved leave covers today. returning: it has ended and this is your first day back. */
  state: "on_leave" | "returning";
  id: string;
  kind_label: string;
  starts_on: string;
  ends_on: string;
  when: string;
}

export interface LeaveNowRow {
  id: string;
  user_id: string;
  person: string;
  kind_label: string;
  starts_on: string;
  ends_on: string;
  half_day: boolean;
  days: number;
}

/** Who is away today and next, for the people you look after (Admins and Owners: everyone). */
export function useLeaveNow() {
  const enabled = useSignedIn();
  return useQuery({
    queryKey: [...key, "leave", "now"],
    queryFn: () => crmApi<{ manages: boolean; today: LeaveNowRow[]; upcoming: LeaveNowRow[]; pending: number }>("/api/v1/leave/now"),
    enabled,
    refetchInterval: 60_000,
  });
}

export function useToday() {
  const enabled = useSignedIn();
  return useQuery({
    queryKey: [...key, "attendance", "today"],
    queryFn: () => crmApi<{ day: string; record: Attendance | null; leave: LeaveToday | null }>("/api/v1/attendance/today"),
    enabled,
  });
}

export function useMyAttendance(days = 30) {
  const enabled = useSignedIn();
  return useQuery({
    queryKey: [...key, "attendance", "mine", days],
    queryFn: () => crmApi<{ records: Attendance[] }>(`/api/v1/attendance?days=${days}`),
    enabled,
  });
}

export function useTeamAttendance(day: string) {
  const enabled = useSignedIn();
  return useQuery({
    queryKey: [...key, "attendance", "team", day],
    queryFn: () => crmApi<TeamDay>(`/api/v1/attendance/team?day=${day}`),
    enabled: enabled && Boolean(day),
    refetchInterval: 30_000,
  });
}

export interface Spot {
  lat?: number;
  lng?: number;
  accuracy?: number;
  place?: string;
}

export function usePunch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ which, spot, fromLeave }: { which: "in" | "out"; spot: Spot; fromLeave?: boolean }) =>
      crmApi<Attendance>(`/api/v1/attendance/punch-${which}`, { method: "POST", body: { ...spot, ...(fromLeave ? { from_leave: true } : {}) } }),
    // Coming back from leave changes the leave too.
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
}

/** The browser's location, if the person allows it; never blocks a punch for long. */
export function currentSpot(timeoutMs = 8000): Promise<Spot> {
  return new Promise((resolve) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return resolve({});
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          accuracy: Math.round(pos.coords.accuracy),
        }),
      () => resolve({}),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 60_000 },
    );
  });
}
