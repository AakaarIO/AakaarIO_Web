"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiError, CRM_API_URL, crmApi } from "@/shared/lib/api-client";
import { friendlyApiMessage } from "@/shared/lib/friendly-error";
import { useTicket } from "@/features/vault/api";
import { useAuthStore } from "@/store/auth-store";

/**
 * The Company page reads live data: every section refreshes on its own every
 * 20 seconds, when you come back to the tab, and right after you change something.
 */
const LIVE = { refetchInterval: 20_000, refetchOnWindowFocus: true, staleTime: 10_000 } as const;
const base = ["orion", "company"] as const;

function useSignedIn() {
  return useAuthStore((s) => Boolean(s.accessToken));
}

function useSection<T>(name: string, path = name) {
  const enabled = useSignedIn();
  return useQuery({
    queryKey: [...base, name],
    queryFn: () => crmApi<T>(`/api/v1/company/${path}`),
    enabled,
    ...LIVE,
  });
}

export interface Limit {
  used: number;
  limit?: number | null;
}

export interface Overview {
  workspace: {
    id: string;
    name: string;
    plan: string | null;
    plan_label: string;
    expires_at: string | null;
    days_left: number | null;
    plan_monthly_inr: number;
    /** Data URL saved on the server, shared by everyone; null when none. */
    logo: string | null;
  };
  seats: Limit;
  usage: { nova_questions: Limit; automation_runs: Limit };
  kpis: {
    spend_month_inr: number;
    ai_cost_month_inr: number;
    open_tasks: number;
    overdue_tasks: number;
    done_this_month: number;
    active_sessions: number;
    people_total: number;
    people_active_today: number;
    connectors_total: number;
    connectors_ok: number;
    documents: number;
    teams: number;
  };
  recent: { at: string; who: string; what: string }[];
  updated_at: string;
}

export interface PeopleData {
  by_level: { level: number; name: string; count: number }[];
  departments: { id: string; name: string; teams: number }[];
  teams: { id: string; name: string; description: string | null; members: { name: string; role: string }[] }[];
  invites_pending: number;
  people: {
    id: string;
    name: string;
    email: string;
    level_name: string;
    active: boolean;
    last_seen: string | null;
    active_today: boolean;
    open_tasks: number;
    overdue_tasks: number;
    done_this_month: number;
  }[];
}

export interface WorkData {
  by_team: { team: string; open: number; overdue: number }[];
  overdue: { id: string; title: string; due: string; days_late: number; who: string }[];
  sessions: {
    id: string;
    name: string;
    team: string;
    starts_on: string;
    ends_on: string;
    state: "active" | "upcoming" | "overdue" | "closed";
    tasks: number;
    done: number;
  }[];
  reports: { session: string; kind: string; week: number; as_of: string }[];
}

export interface ConnectorsData {
  integrations: {
    provider: string;
    status: string;
    account: string | null;
    connected_at: string | null;
    last_check_at: string | null;
    healthy: boolean;
    error: string | null;
  }[];
  github: { account: string; status: string; repos: string[] }[];
  api_keys: { name: string; prefix: string; scope: string; active: boolean; last_used_at: string | null }[];
  webhooks: { host: string; events: string[]; active: boolean }[];
  aakaario_events: { last_30_days: number; failed: number; last_at: string | null };
}

export interface DocumentsData {
  folders: { id: string; name: string; private: boolean; files: number; size: number }[];
  total_files: number;
  total_size: number;
  recent: { name: string; size: number; folder: string; by: string; at: string }[];
}

export interface AiData {
  rate_usd_inr: number;
  estimate: boolean;
  months: { month: string; calls: number; tokens: number; cost_usd: number; cost_inr: number }[];
  by_model: { model: string; calls: number; failed: number; tokens: number; cost_inr: number; price_per_million_usd: [number, number] }[];
  by_job: { job: string; calls: number; cost_inr: number; avg_ms: number }[];
  questions_this_month: number;
  cost_per_question_inr: number | null;
}

export interface Expense {
  id: string;
  spent_on: string;
  category: string;
  vendor: string;
  amount: number;
  currency: "INR" | "USD";
  amount_inr: number;
  note: string | null;
  added_by: string;
}

export interface SpendData {
  categories: string[];
  rate_usd_inr: number;
  months: { month: string; expenses_inr: number; plan_inr: number; ai_inr: number; total_inr: number }[];
  by_category: { category: string; inr: number }[];
  expenses: Expense[];
}

export type ExpenseInput = Omit<Expense, "id" | "amount_inr" | "added_by">;

export const useOverview = () => useSection<Overview>("overview");
export const usePeople = () => useSection<PeopleData>("people");
export const useWork = () => useSection<WorkData>("work");
export const useConnectors = () => useSection<ConnectorsData>("connectors");
export const useDocuments = () => useSection<DocumentsData>("documents");
export const useAi = () => useSection<AiData>("ai");
export const useSpend = () => useSection<SpendData>("spend");

export function useExpenseMutations() {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: base });
  return {
    add: useMutation({
      mutationFn: (body: ExpenseInput) => crmApi<Expense>("/api/v1/company/expenses", { method: "POST", body }),
      onSuccess: refresh,
    }),
    change: useMutation({
      mutationFn: ({ id, ...body }: ExpenseInput & { id: string }) =>
        crmApi<Expense>(`/api/v1/company/expenses/${id}`, { method: "PATCH", body }),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (id: string) => crmApi<void>(`/api/v1/company/expenses/${id}`, { method: "DELETE" }),
      onSuccess: refresh,
    }),
  };
}

// ── company documents ────────────────────────────────────────────────────
export interface CompanyDoc {
  id: string;
  name: string;
  size: number;
  storage: "normal" | "vault";
  visibility: "admins" | "people";
  allowed: string[];
  allowed_names: string[];
  note: string | null;
  by: string;
  at: string;
  can_manage: boolean;
}

export interface CompanyDocs {
  documents: CompanyDoc[];
  admins: { id: string; name: string }[];
  is_owner: boolean;
  max_file: number;
  used: number;
  quota: number;
}

export const useCompanyDocs = () => useSection<CompanyDocs>("documents-files", "documents/files");

async function bytes(path: string, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`${CRM_API_URL}/api/v1/company${path}`, {
      ...init,
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${useAuthStore.getState().accessToken}`,
        "X-Vault-Ticket": useTicket.getState().ticket?.value ?? "",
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

export interface UploadOptions {
  storage: "normal" | "vault";
  visibility: "admins" | "people";
  allowed: string[];
  note?: string;
}

export async function uploadCompanyDoc(file: File, opts: UploadOptions): Promise<CompanyDoc> {
  const q = new URLSearchParams({
    name: file.name,
    storage: opts.storage,
    visibility: opts.visibility,
    allowed: opts.allowed.join(","),
  });
  if (opts.note) q.set("note", opts.note);
  const r = await bytes(`/documents/files?${q.toString()}`, { method: "POST", body: file });
  return (await r.json()) as CompanyDoc;
}

/** Saves the file; a Vault document without a fresh Vault unlock answers 423. */
export async function downloadCompanyDoc(doc: CompanyDoc): Promise<void> {
  const r = await bytes(`/documents/files/${doc.id}/content`, { method: "GET" });
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = doc.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function useDocMutations() {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: base });
  return {
    change: useMutation({
      mutationFn: ({ id, ...body }: { id: string; visibility: "admins" | "people"; allowed: string[]; storage?: "normal" | "vault" }) =>
        crmApi<CompanyDoc>(`/api/v1/company/documents/files/${id}`, { method: "PATCH", body }),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (id: string) => crmApi<void>(`/api/v1/company/documents/files/${id}`, { method: "DELETE" }),
      onSuccess: refresh,
    }),
    refresh,
  };
}
