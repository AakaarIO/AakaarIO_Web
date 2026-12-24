import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { useCan } from "@/features/access/api";
import type { ApiTask } from "@/features/crm/api";
import { crmApi } from "@/shared/lib/api-client";
import { withBase } from "@/shared/lib/base-path";
import { useAuthStore } from "@/store/auth-store";

/** GitHub (CRM API: /api/v1/github). */

export interface Repository {
  id: number;
  name: string;
  private: boolean;
}

export interface GithubSettings {
  configured: boolean;
  connected: boolean;
  install_url?: string;
  account?: string;
  account_type?: string;
  repositories?: Repository[];
  /** Open for reporting; the first is suggested. */
  chosen?: { id: number; board: number | null; board_title: string | null }[];
  /** Repositories Nova may read. */
  readable?: number[];
  boards?: { number: number; title: string }[];
  boards_error?: string | null;
}

export interface Target extends Repository {
  board: string | null;
}

export interface Choice {
  account: string;
  repositories: number;
  choice: string;
}

const SETTINGS = ["orion", "github"] as const;
const TARGETS = ["orion", "github-targets"] as const;

export const useGithub = (enabled = true) => useQuery({ queryKey: SETTINGS, queryFn: () => crmApi<GithubSettings>("/api/v1/github"), enabled });

/** Where this person can report to. Empty when GitHub isn't connected. */
export function useTargets() {
  // Only people who may report issues get the list (the server refuses the rest).
  const signedIn = useAuthStore((state) => Boolean(state.accessToken));
  const can = useCan();
  const enabled = signedIn && can("github:report");
  return useQuery({ queryKey: TARGETS, queryFn: () => crmApi<Target[]>("/api/v1/github/targets"), enabled, staleTime: 60_000 });
}

const callbackUri = () => `${window.location.origin}${withBase("/connectors/github")}`;

export async function startConnecting() {
  const { url } = await crmApi<{ url: string }>(`/api/v1/github/authorize?redirect_uri=${encodeURIComponent(callbackUri())}`);
  window.location.assign(url);
}

export const finishConnecting = (code: string, state: string) =>
  crmApi<{ connected: boolean; choices: Choice[] }>("/api/v1/github/callback", { method: "POST", body: { code, state, redirect_uri: callbackUri() } });

export function useGithubMutations() {
  const client = useQueryClient();
  const onSuccess = () => Promise.all([SETTINGS, TARGETS].map((queryKey) => client.invalidateQueries({ queryKey })));
  const tasks = () => Promise.all([["crm", "tasks"], ["crm", "task-events"]].map((queryKey) => client.invalidateQueries({ queryKey })));
  return {
    refreshSettings: onSuccess,
    pick: useMutation({ mutationFn: (choice: string) => crmApi<GithubSettings>("/api/v1/github/connect", { method: "POST", body: { choice } }), onSuccess }),
    choose: useMutation({
      mutationFn: (body: { repositories: { id: number; board: number | null }[]; readable: number[] }) => crmApi<GithubSettings>("/api/v1/github/repositories", { method: "PUT", body }),
      onSuccess: () => Promise.all([onSuccess(), client.invalidateQueries({ queryKey: ["orion", "nova"] })]),
    }),
    disconnect: useMutation({ mutationFn: () => crmApi<void>("/api/v1/github", { method: "DELETE" }), onSuccess }),
    send: useMutation({ mutationFn: ({ task, repo_id }: { task: string; repo_id: number }) => crmApi<ApiTask>(`/api/v1/github/tasks/${task}`, { method: "POST", body: { repo_id } }), onSuccess: tasks }),
    refresh: useMutation({ mutationFn: (task: string) => crmApi<ApiTask>(`/api/v1/github/tasks/${task}/refresh`, { method: "POST" }), onSuccess: tasks }),
  };
}

// ── what happens in the chosen repositories ────────────────────────────────

export interface TrackedRepo {
  id: number;
  name: string;
  private: boolean;
  commits: number;
  branches: number;
  open_pulls: number;
  open_issues: number;
  /** Issues can be reported into it (an Admin ticked "Report bugs"). */
  can_report: boolean;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  per_page: number;
}

export interface Commit {
  sha: string;
  title: string;
  message: string;
  author_login: string | null;
  author_name: string | null;
  committed_at: string | null;
  url: string;
  branch: string | null;
  task_id: string | null;
}

export interface Branch {
  name: string;
  head_sha: string | null;
  protected: boolean;
  pushed_at: string | null;
  deleted: boolean;
  task_id: string | null;
}

export interface Pull {
  number: number;
  title: string;
  state: "open" | "closed" | "merged";
  draft: boolean;
  author: string | null;
  head: string | null;
  base: string | null;
  url: string;
  opened_at: string | null;
  updated_at: string;
  merged_at: string | null;
  closed_at: string | null;
  task_id: string | null;
}

export interface RepoIssue {
  number: number;
  title: string;
  state: "open" | "closed";
  author: string | null;
  assignees: string[];
  labels: string[];
  url: string;
  opened_at: string | null;
  updated_at: string;
  closed_at: string | null;
  task_id: string | null;
}

/** One line of a repository's lasting log: what GitHub sent, or an issue ORION opened. */
export interface RepoEvent {
  id: string;
  kind: "push" | "pull_request" | "issues" | "create" | "delete" | "orion";
  action: string;
  actor: string | null;
  title: string;
  number: number | null;
  ref: string | null;
  url: string;
  at: string;
}

export type RepoTab = "activity" | "commits" | "branches" | "pulls" | "issues";

export function useTrackedRepos() {
  const enabled = useAuthStore((state) => Boolean(state.accessToken));
  return useQuery({ queryKey: ["orion", "github-repos"], queryFn: () => crmApi<TrackedRepo[]>("/api/v1/github/repos"), enabled, staleTime: 30_000 });
}

export function useRepoItems<T>(repo: number | null, tab: RepoTab, params: Record<string, string | number | undefined>) {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => [k, String(v)])).toString();
  return useQuery({
    queryKey: ["orion", "github-items", repo, tab, query],
    queryFn: () => crmApi<Paged<T>>(`/api/v1/github/repos/${repo}/${tab}${query ? `?${query}` : ""}`),
    enabled: repo !== null,
    placeholderData: (previous) => previous,
  });
}
