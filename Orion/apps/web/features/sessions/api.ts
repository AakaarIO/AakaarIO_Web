import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ApiError, CRM_API_URL, crmApi } from "@/shared/lib/api-client";
import { friendlyApiMessage } from "@/shared/lib/friendly-error";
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

/** Someone in the session's team (everyone, for a company-wide session). */
export interface SessionMember {
  id: string;
  name: string;
  role: "lead" | "member" | null;
  /** Tasks in this session assigned to them, and how many are done. */
  tasks: number;
  done: number;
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
  members?: SessionMember[];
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
      mutationFn: ({ id, ...body }: { id: string; name?: string; goal?: string | null; ends_on?: string; team_id?: string | null }) =>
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

// ── resources: documents, links and queries ──────────────────────────────────
export interface SessionFile {
  id: string;
  kind: "file" | "link";
  name: string;
  size: number | null;
  url: string | null;
  note: string | null;
  by: string;
  at: string;
  can_delete: boolean;
}

export interface QueryReply {
  id: string;
  body: string;
  by: string;
  mine: boolean;
  at: string;
  can_delete: boolean;
}

export interface SessionQuery {
  id: string;
  title: string;
  body: string | null;
  status: "open" | "resolved";
  by: string;
  mine: boolean;
  at: string;
  resolved_by: string;
  resolved_at: string | null;
  can_manage: boolean;
  replies: QueryReply[];
}

export interface Resources {
  files: SessionFile[];
  queries: SessionQuery[];
  can_add: boolean;
  max_file: number;
  used: number;
  quota: number;
}

const resourcesKey = (id: string) => [...KEY, id, "resources"] as const;

export function useResources(id: string) {
  return useQuery({
    queryKey: resourcesKey(id),
    queryFn: () => crmApi<Resources>(`/api/v1/sessions/${id}/resources`),
    // "Not on this team" won't change by asking again.
    retry: (count, error) => !(error instanceof ApiError && error.status === 403) && count < 2,
  });
}

/** Raw-bytes calls (upload, download) that crmApi's JSON client doesn't cover. */
async function bytes(path: string, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${CRM_API_URL}/api/v1/sessions${path}`, {
      ...init,
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${useAuthStore.getState().accessToken}`,
        "Content-Type": "application/octet-stream",
        ...(init.headers ?? {}),
      },
    });
  } catch {
    throw new ApiError(0, friendlyApiMessage(0, null));
  }
  if (response.ok) return response;
  const payload: unknown = await response.json().catch(() => null);
  throw new ApiError(response.status, friendlyApiMessage(response.status, payload), payload);
}

/** The document's bytes, decrypted by the API. */
export async function fetchSessionFile(sessionId: string, file: SessionFile): Promise<Blob> {
  const r = await bytes(`/${sessionId}/files/${file.id}/content`, { method: "GET" });
  return r.blob();
}

/** Save to disk. Pass `blob` when it has already been fetched (the viewer has it). */
export async function downloadSessionFile(sessionId: string, file: SessionFile, blob?: Blob): Promise<void> {
  const url = URL.createObjectURL(blob ?? (await fetchSessionFile(sessionId, file)));
  const a = document.createElement("a");
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function useResourceMutations(sessionId: string) {
  const client = useQueryClient();
  const onSuccess = () => client.invalidateQueries({ queryKey: resourcesKey(sessionId) });
  const base = `/api/v1/sessions/${sessionId}`;
  return {
    upload: useMutation({
      mutationFn: async ({ file, note }: { file: File; note?: string }) => {
        const q = new URLSearchParams({ name: file.name });
        if (note) q.set("note", note);
        const r = await bytes(`/${sessionId}/files?${q.toString()}`, { method: "POST", body: file });
        return (await r.json()) as SessionFile;
      },
      onSuccess,
    }),
    addLink: useMutation({
      mutationFn: (body: { name: string; url: string; note?: string | null }) => crmApi<SessionFile>(`${base}/links`, { method: "POST", body }),
      onSuccess,
    }),
    removeFile: useMutation({ mutationFn: (id: string) => crmApi<void>(`${base}/files/${id}`, { method: "DELETE" }), onSuccess }),
    ask: useMutation({
      mutationFn: (body: { title: string; body?: string | null }) => crmApi<{ id: string }>(`${base}/queries`, { method: "POST", body }),
      onSuccess,
    }),
    setStatus: useMutation({
      mutationFn: ({ id, status }: { id: string; status: "open" | "resolved" }) => crmApi<{ id: string }>(`${base}/queries/${id}`, { method: "PATCH", body: { status } }),
      onSuccess,
    }),
    removeQuery: useMutation({ mutationFn: (id: string) => crmApi<void>(`${base}/queries/${id}`, { method: "DELETE" }), onSuccess }),
    reply: useMutation({
      mutationFn: ({ id, body }: { id: string; body: string }) => crmApi<{ id: string }>(`${base}/queries/${id}/replies`, { method: "POST", body: { body } }),
      onSuccess,
    }),
    removeReply: useMutation({
      mutationFn: ({ queryId, id }: { queryId: string; id: string }) => crmApi<void>(`${base}/queries/${queryId}/replies/${id}`, { method: "DELETE" }),
      onSuccess,
    }),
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
