import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { crmApi } from "@/shared/lib/api-client";
import { useAuthStore } from "@/store/auth-store";

/** Work sessions, their saved reports, and performance (CRM API). */

export interface SessionTask {
  id: string;
  title: string;
  assignee?: string | null;
}

export interface Progress {
  total: number;
  added_later: number;
  done: number;
  done_in_period: number;
  review: number;
  late: number;
  remaining: number;
  percent: number;
  /** Where the session should be by now, from the working days gone. */
  expected: number;
  health: "empty" | "on_track" | "at_risk" | "complete";
  summary: string;
  finished: SessionTask[];
  late_tasks: SessionTask[];
  next_tasks: SessionTask[];
  /** Only for Managers and above, and only people they manage. */
  people?: { id: string | null; name: string; total: number; done: number; late: number }[];
}

export interface Report extends Progress {
  kind: "mid_week" | "week" | "final";
  week: number;
  as_of: string;
}

export interface WorkSession {
  id: string;
  name: string;
  goal: string | null;
  team: { id: string; name: string } | null;
  starts_on: string;
  ends_on: string;
  days: number;
  state: "upcoming" | "active" | "ended" | "closed";
  can_manage: boolean;
  progress: Progress;
  reports?: Report[];
  next_report?: Pick<Report, "kind" | "week" | "as_of"> | null;
}

export interface SessionInput {
  name: string;
  goal: string | null;
  team_id: string | null;
  starts_on: string;
  ends_on: string;
}

export interface Month {
  month: string;
  weeks: { starts_on: string; ends_on: string; due: number; done: number; on_time: number; late: number; missed: number }[];
  sessions: WorkSession[];
}

const KEY = ["orion", "sessions"] as const;

export function useSessions() {
  const enabled = useAuthStore((state) => Boolean(state.accessToken));
  return useQuery({ queryKey: [...KEY, "list"], queryFn: () => crmApi<WorkSession[]>("/api/v1/sessions"), enabled });
}

export function useSession(id: string | null) {
  return useQuery({ queryKey: [...KEY, id], queryFn: () => crmApi<WorkSession>(`/api/v1/sessions/${id}`), enabled: Boolean(id) });
}

export function useMonth(month: string) {
  return useQuery({ queryKey: [...KEY, "month", month], queryFn: () => crmApi<Month>(`/api/v1/sessions/month?month=${month}`) });
}

export function useSessionMutations() {
  const client = useQueryClient();
  const onSuccess = () => Promise.all([KEY, ["crm", "tasks"]].map((queryKey) => client.invalidateQueries({ queryKey })));
  return {
    create: useMutation({ mutationFn: (body: SessionInput) => crmApi<WorkSession>("/api/v1/sessions", { method: "POST", body }), onSuccess }),
    update: useMutation({
      mutationFn: ({ id, ...body }: { id: string; name?: string; goal?: string | null; ends_on?: string }) =>
        crmApi<WorkSession>(`/api/v1/sessions/${id}`, { method: "PATCH", body }),
      onSuccess,
    }),
    close: useMutation({
      mutationFn: ({ id, carry_to }: { id: string; carry_to: string | null }) =>
        crmApi<WorkSession>(`/api/v1/sessions/${id}/close`, { method: "POST", body: { carry_to } }),
      onSuccess,
    }),
    remove: useMutation({ mutationFn: (id: string) => crmApi<void>(`/api/v1/sessions/${id}`, { method: "DELETE" }), onSuccess }),
  };
}

// ── performance ──────────────────────────────────────────────────────────────
export interface Figures {
  id: string;
  name: string;
  level: number;
  done: number;
  points: number;
  early: number;
  on_time: number;
  late: number;
  no_due_date: number;
  on_time_percent: number | null;
  average_delay_days: number;
  open: number;
  overdue: number;
  in_review: number;
  sent_back: number;
  extensions: number;
}

export interface Profile extends Figures {
  email: string;
  from: string;
  to: string;
  trend: { week: string; done: number; in_time: number; late: number }[];
  recent: {
    id: string;
    title: string;
    size: "S" | "M" | "L";
    kind: "task" | "bug";
    original_due_date: string | null;
    handed_in: string;
    timeliness: "early" | "on_time" | "late" | null;
    days_late: number | null;
    extended: boolean;
  }[];
}

export function useTeamPerformance(days: number) {
  return useQuery({ queryKey: ["orion", "performance", "all", days], queryFn: () => crmApi<{ people: Figures[] }>(`/api/v1/performance?days=${days}`) });
}

export function useProfile(id: string, days: number) {
  return useQuery({
    queryKey: ["orion", "performance", id, days],
    queryFn: () => crmApi<Profile>(`/api/v1/performance/${id}?days=${days}`),
    // each read of someone else's profile is written to the audit log
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
}
