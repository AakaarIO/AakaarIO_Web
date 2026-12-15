import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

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
  const enabled = useAuthStore((state) => Boolean(state.accessToken));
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
