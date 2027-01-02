import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { ApiError, CRM_API_URL, crmApi, refreshSession } from "@/shared/lib/api-client";
import { friendlyApiMessage } from "@/shared/lib/friendly-error";
import { useAuthStore } from "@/store/auth-store";

/** Nova, the AI assistant (CRM API: /api/v1/nova). */

export interface NovaOverview {
  ready: boolean;
  used: number;
  /** Questions a month for the whole company; null = no limit. */
  limit: number | null;
  repositories: string[];
  github_connected: boolean;
}

export interface Source {
  label: string;
  href: string;
}

export interface TaskDraft {
  title: string;
  description: string | null;
  assigned_to: string | null;
  assignee: string | null;
  due_date: string | null;
  priority: "low" | "medium" | "high";
  kind: "task" | "bug";
}

export type StepState = "waiting" | "running" | "done" | "failed" | "skipped";
export type PlanState = "proposed" | "running" | "done" | "failed" | "cancelled" | "stopped" | "replaced";

/** One change Nova planned. Nothing happens until the person presses Run. */
export interface PlanStep {
  action: "create_team" | "add_to_team" | "create_task" | "update_task" | "create_session" | "schedule_meeting" | "create_capsule" | "schedule_capsule_meeting" | "update_meeting" | "create_lead" | "draft_email_reply" | "mark_email";
  /** What the step does, with **bold** names. */
  summary: string;
  /** The page opened while it runs. */
  page: string;
  state: StepState;
  /** Where to see what it made or changed, once done. */
  href?: string | null;
  /** The id of that card on the page (data-nova-id). */
  ref?: string | null;
  /** Why it failed, or a warning. */
  note?: string | null;
}

export interface Plan {
  state: PlanState;
  steps: PlanStep[];
}

export interface NovaMessage {
  id: string;
  role: "user" | "nova";
  text: string;
  sources?: Source[];
  drafts?: TaskDraft[];
  plan?: Plan;
  /** Questions Nova needs answered before it plans, and ready answers for each. */
  asked?: string[];
  choices?: string[][];
}

export interface ChatRow {
  id: string;
  title: string;
  updated_at: string;
}

/** What arrives while Nova answers, in order. */
export type NovaEvent = {
  chat_id?: string;
  doing?: string[];
  text?: string;
  done?: boolean;
  /** The answer with anything raw removed; replaces what streamed. */
  clean?: string;
  id?: string;
  sources?: Source[];
  drafts?: TaskDraft[];
  plan?: Plan;
  asked?: string[];
  choices?: string[][];
  /** Drop what was written so far: Nova is rewording it (as questions with buttons). */
  clear?: boolean;
  error?: string;
};

export interface NovaUsage {
  month: string;
  jobs: {
    job: string;
    name: string;
    about: string;
    model: string;
    calls: number;
    /** Calls a model couldn't take, passed to the next. */
    failed: number;
    tokens: number;
    seconds: number | null;
    models: { model: string; calls: number; failed: number }[];
  }[];
}

const OVERVIEW = ["orion", "nova"] as const;
const CHATS = ["orion", "nova", "chats"] as const;
const useSignedIn = () => useAuthStore((state) => Boolean(state.accessToken));

export function useNova() {
  const enabled = useSignedIn();
  return useQuery({ queryKey: OVERVIEW, queryFn: () => crmApi<NovaOverview>("/api/v1/nova"), enabled });
}

/** False once the server says Nova isn't set up (no AI key), so Nova buttons can
 *  hide; true when it is; null while that isn't known yet. */
export function useNovaReady(): boolean | null {
  const { data, isError } = useNova();
  if (isError) return false;
  return data ? data.ready : null;
}

/** Admins and Owners; the server refuses others. */
export function useNovaUsage() {
  const enabled = useSignedIn();
  return useQuery({ queryKey: [...OVERVIEW, "usage"], queryFn: () => crmApi<NovaUsage>("/api/v1/nova/usage"), enabled });
}

export function useChats() {
  const enabled = useSignedIn();
  return useQuery({ queryKey: CHATS, queryFn: () => crmApi<ChatRow[]>("/api/v1/nova/chats"), enabled });
}

export const loadChat = (id: string) => crmApi<{ id: string; title: string; messages: NovaMessage[] }>(`/api/v1/nova/chats/${id}`);

export function useNovaMutations() {
  const client = useQueryClient();
  return {
    refresh: () => client.invalidateQueries({ queryKey: OVERVIEW }), // the conversation list is under it
    remove: useMutation({
      mutationFn: (id: string) => crmApi<void>(`/api/v1/nova/chats/${id}`, { method: "DELETE" }),
      onSuccess: () => client.invalidateQueries({ queryKey: CHATS }),
    }),
    createTask: useMutation({
      mutationFn: ({ assignee: _name, ...task }: TaskDraft) => crmApi("/api/v1/tasks", { method: "POST", body: task }),
      onSuccess: () => client.invalidateQueries({ queryKey: ["crm", "tasks"] }),
    }),
  };
}

/** Run step `index` of the plan in Nova's answer `message`. Steps run in order, once each. */
export const runStep = (message: string, index: number) =>
  crmApi<{ index: number; step: PlanStep; state: PlanState }>(`/api/v1/nova/messages/${message}/steps/${index}`, { method: "POST" });

export const cancelPlan = (message: string) => crmApi<Plan>(`/api/v1/nova/messages/${message}/cancel`, { method: "POST" });

/** Where the browser keeps which conversation this person had open (per person: shared/lib/session-scope). */
export const OPEN_CHAT = "nova:open-chat";

export const ask = (body: { text: string; chat_id?: string; page?: string }, onEvent: (event: NovaEvent) => void, signal: AbortSignal) => stream<NovaEvent>("/api/v1/nova/ask", body, onEvent, signal);

/** Send, and hear the answer piece by piece. Rejects only if it never started. */
export async function stream<E extends { done?: boolean; error?: string }>(path: string, body: object, onEvent: (event: E) => void, signal: AbortSignal, again = true): Promise<void> {
  const token = useAuthStore.getState().accessToken;
  let response: Response;
  try {
    response = await fetch(`${CRM_API_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      cache: "no-store",
      signal,
    });
  } catch (error) {
    if (signal.aborted) return;
    throw new ApiError(0, friendlyApiMessage(0, null), error);
  }
  if (response.status === 401 && again && (await refreshSession())) return stream(path, body, onEvent, signal, false);
  if (!response.ok || !response.body) {
    if (response.status === 401) useAuthStore.getState().signOut();
    const payload: unknown = await response.json().catch(() => null);
    throw new ApiError(response.status, friendlyApiMessage(response.status, payload), payload);
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let held = "";
  let ended = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      held += value;
      const parts = held.split("\n\n");
      held = parts.pop() ?? "";
      for (const part of parts) {
        if (!part.startsWith("data: ")) continue;
        const event = JSON.parse(part.slice(6)) as E;
        ended ||= Boolean(event.done || event.error);
        onEvent(event);
      }
    }
  } catch {
    /* the connection dropped: said below */
  }
  if (!ended && !signal.aborted) onEvent({ error: "The connection was lost before Nova finished. Please ask again." } as E);
}
