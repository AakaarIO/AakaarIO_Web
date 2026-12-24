import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { todayIn } from "@/shared/lib/timezone";

import type { ApiTask } from "@/features/crm/api";
import { crmApi } from "@/shared/lib/api-client";
import { useAuthStore } from "@/store/auth-store";

/** Tasks (CRM API: /api/v1/tasks). The list itself is `useTasks` in features/crm. */

export type Stage = ApiTask["stage"];
export type Priority = ApiTask["priority"];

export interface TaskInput {
  title: string;
  description: string | null;
  due_date: string | null;
  assigned_to: string | null;
  session_id: string | null;
  team_id: string | null;
  priority: Priority;
  kind: ApiTask["kind"];
  size: ApiTask["size"];
  /** Only when creating: also make an issue here. */
  github_repo_id?: number | null;
}

export interface TaskEvent {
  id: string;
  kind: "created" | "stage" | "due_date" | "assigned_to" | "session_id" | "team_id" | "size" | "github";
  before: string | null;
  after: string | null;
  by: string;
  at: string;
}

export const STAGES: { id: Stage; label: string; color: string; badge: string }[] = [
  { id: "todo", label: "To do", color: "#3b82f6", badge: "border-blue-500/25 bg-blue-500/10 text-blue-400" },
  { id: "in_progress", label: "In progress", color: "#f59e0b", badge: "border-amber-500/25 bg-amber-500/10 text-amber-400" },
  { id: "review", label: "In review", color: "#9b6cff", badge: "border-violet-500/25 bg-violet-500/10 text-violet-400" },
  { id: "done", label: "Done", color: "#22c55e", badge: "border-emerald-500/25 bg-emerald-500/10 text-emerald-400" },
];
export const stageMeta = (stage: Stage) => STAGES.find((s) => s.id === stage) ?? STAGES[0];
export const SIZES = { S: "Small", M: "Medium", L: "Large" } as const;

/** Today in the company's time zone, as YYYY-MM-DD. */
/** Today in the person's time zone (the server judges "late" the same way). */
export const todayIso = () => todayIn();
export const isLate = (task: ApiTask) => !task.submitted_at && task.stage !== "done" && Boolean(task.due_date) && task.due_date! < todayIso();

/** "1 Jan", with the year when it isn't this year ("1 Jan 2020"). */
export const shortDay = (iso: string) => {
  const day = new Date(`${iso}T00:00`);
  const sameYear = day.getFullYear() === new Date().getFullYear();
  return day.toLocaleDateString("en-IN", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) });
};

/** Who the signed-in person may give work to, themselves first. */
/** Who the caller may give work to; with a session, only that session's team. */
export function useAssignable(sessionId?: string | null, teamId?: string | null) {
  const enabled = useAuthStore((state) => Boolean(state.accessToken));
  const query = new URLSearchParams({ ...(sessionId ? { session_id: sessionId } : {}), ...(teamId ? { team_id: teamId } : {}) }).toString();
  return useQuery({
    queryKey: ["crm", "tasks-assignable", sessionId ?? null, teamId ?? null],
    queryFn: () => crmApi<{ id: string; name: string }[]>(`/api/v1/tasks/assignable${query ? `?${query}` : ""}`),
    enabled,
    staleTime: 60_000,
  });
}

export function useTaskEvents(id: string) {
  return useQuery({ queryKey: ["crm", "task-events", id], queryFn: () => crmApi<TaskEvent[]>(`/api/v1/tasks/${id}/events`) });
}

/**
 * The server decides where a task lands (finishing your own sends it for
 * review), so these show its answer rather than guessing ahead of it.
 */
export function useWorkMutations() {
  const client = useQueryClient();
  const onSuccess = () =>
    Promise.all(
      [["crm", "tasks"], ["crm", "task-events"], ["orion", "sessions"], ["orion", "access"], ["orion", "performance"]].map((queryKey) =>
        client.invalidateQueries({ queryKey }),
      ),
    );
  return {
    create: useMutation({ mutationFn: (body: TaskInput) => crmApi<ApiTask>("/api/v1/tasks", { method: "POST", body }), onSuccess }),
    update: useMutation({
      mutationFn: ({ id, ...body }: Partial<TaskInput> & { id: string; stage?: Stage }) =>
        crmApi<ApiTask>(`/api/v1/tasks/${id}`, { method: "PATCH", body }),
      onSuccess,
    }),
    remove: useMutation({ mutationFn: (id: string) => crmApi<void>(`/api/v1/tasks/${id}`, { method: "DELETE" }), onSuccess }),
  };
}
