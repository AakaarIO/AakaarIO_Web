"use client";

/**
 * The CRM screens' data layer: the real CRM API (apps/crm_api) instead of the
 * Phase-1 mock constants. One adapter maps API records onto the shapes the
 * existing screens already render, so the UI keeps its behaviour while every
 * read and write is authenticated, tenant-scoped and persisted.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { crmApi, type Page } from "@/shared/lib/api-client";
import { nowIso, optimisticList, tempId } from "@/shared/lib/optimistic";
import { useAuthStore } from "@/store/auth-store";

// ── API shapes ───────────────────────────────────────────────────────────────
export type ApiLeadStatus = "NEW" | "CONTACTED" | "QUALIFIED" | "DISQUALIFIED" | "CONVERTED";

export interface ApiLead {
  id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  company_name: string | null;
  source: string | null;
  status: ApiLeadStatus;
  score: number;
  owner_id: string | null;
  converted_contact_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApiContact {
  id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  title: string | null;
  company_id: string | null;
  status: "customer" | "prospect" | "partner";
  owner: string | null;
  owner_id: string | null;
  tags: string[];
  created_at: string;
}

export interface ApiStage {
  id: string;
  name: string;
  order: number;
  is_won: boolean;
  is_lost: boolean;
}

export interface ApiDeal {
  id: string;
  name: string;
  amount: string;
  stage_id: string;
  contact_id: string | null;
  company_id: string | null;
  owner_id: string | null;
  expected_close_date: string | null;
  description: string | null;
  status: "OPEN" | "WON" | "LOST";
  realized_revenue: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ApiTask {
  id: string;
  title: string;
  description: string | null;
  due_date: string | null;
  /** The first due date it was given; timing is judged by this one. */
  original_due_date: string | null;
  status: "OPEN" | "COMPLETED";
  stage: "todo" | "in_progress" | "review" | "done";
  /** P0 urgent, P1 high, P2 medium, P3 low. */
  priority: "urgent" | "high" | "medium" | "low";
  kind: "task" | "bug";
  size: "S" | "M" | "L";
  completed_at: string | null;
  submitted_at: string | null;
  sent_back: number;
  assigned_to: string | null;
  assignee_name: string | null;
  created_by: string | null;
  session_id: string | null;
  /** The team the work is for; only its members can be given it. */
  team_id: string | null;
  team_name: string | null;
  lead_id: string | null;
  deal_id: string | null;
  created_at: string;
  timeliness: "early" | "on_time" | "late" | null;
  github: {
    repo: string;
    number: number | null;
    url: string | null;
    state: "open" | "closed" | null;
    /** Whether GitHub has been told the latest. */
    status: "pending" | "synced" | "failed";
    board: "none" | "wanted" | "added" | "refused";
    error: string | null;
  } | null;
  /** Commits and pull requests that name this task. */
  github_activity?: { kind: "commit" | "pull"; repo: string; ref: string; title: string; url: string; state: string | null; at: string | null }[];
  /** What the signed-in person may do with it. */
  can_edit: boolean;
  can_move: boolean;
  can_approve: boolean;
}

// ── status mapping (UI <-> API) ──────────────────────────────────────────────
export type UiLeadStatus = "new" | "contacted" | "qualified" | "converted" | "lost";

const TO_UI: Record<ApiLeadStatus, UiLeadStatus> = {
  NEW: "new",
  CONTACTED: "contacted",
  QUALIFIED: "qualified",
  CONVERTED: "converted",
  DISQUALIFIED: "lost",
};
const TO_API: Record<UiLeadStatus, ApiLeadStatus> = {
  new: "NEW",
  contacted: "CONTACTED",
  qualified: "QUALIFIED",
  converted: "CONVERTED",
  lost: "DISQUALIFIED",
};
export const leadStatusToUi = (s: ApiLeadStatus) => TO_UI[s] ?? "new";
export const leadStatusToApi = (s: UiLeadStatus) => TO_API[s] ?? "NEW";

export function fullName(first: string, last: string) {
  return [first, last].filter((part) => part && part !== "-").join(" ") || "Unnamed";
}

/** "Ada Lovelace" -> first/last as the API stores them (last name is required). */
export function splitName(name: string) {
  const parts = name.trim().split(/\s+/);
  return { first_name: parts[0] || "Unnamed", last_name: parts.slice(1).join(" ") || "-" };
}

// ── fetchers ─────────────────────────────────────────────────────────────────
const PAGE = 200;

/** Every page of a paginated list (the API caps a page at 200). */
async function listAll<T>(path: string, cap = 2000): Promise<T[]> {
  const items: T[] = [];
  for (let offset = 0; offset < cap; offset += PAGE) {
    const sep = path.includes("?") ? "&" : "?";
    const page = await crmApi<Page<T>>(`${path}${sep}limit=${PAGE}&offset=${offset}`);
    items.push(...page.items);
    if (items.length >= page.total || page.items.length < PAGE) break;
  }
  return items;
}

const keys = {
  leads: ["crm", "leads"] as const,
  contacts: ["crm", "contacts"] as const,
  deals: ["crm", "deals"] as const,
  stages: ["crm", "stages"] as const,
  tasks: ["crm", "tasks"] as const,
};

function useSignedIn() {
  return useAuthStore((state) => Boolean(state.accessToken));
}

export function useLeads() {
  const enabled = useSignedIn();
  return useQuery({ queryKey: keys.leads, queryFn: () => listAll<ApiLead>("/api/v1/leads"), enabled });
}

export function useContacts() {
  const enabled = useSignedIn();
  return useQuery({ queryKey: keys.contacts, queryFn: () => listAll<ApiContact>("/api/v1/contacts"), enabled });
}

export function useDeals() {
  const enabled = useSignedIn();
  return useQuery({ queryKey: keys.deals, queryFn: () => listAll<ApiDeal>("/api/v1/deals"), enabled });
}

export function useStages() {
  const enabled = useSignedIn();
  return useQuery({
    queryKey: keys.stages,
    queryFn: async () => (await listAll<ApiStage>("/api/v1/pipeline-stages")).toSorted((a, b) => a.order - b.order),
    enabled,
  });
}

export function useTasks() {
  const enabled = useSignedIn();
  return useQuery({ queryKey: keys.tasks, queryFn: () => listAll<ApiTask>("/api/v1/tasks"),
    enabled,
    // A new issue number arrives a moment after the task is saved.
    refetchInterval: (query) => (query.state.data?.some((t) => t.github?.status === "pending" && !t.github.error) ? 3_000 : false),
  });
}

// ── mutations ────────────────────────────────────────────────────────────────
// Every write updates the cached list at once and rolls back if the save fails.
const byId = <T extends { id: string }>(list: T[], id: string, patch: Partial<T>) =>
  list.map((row) => (row.id === id ? { ...row, ...patch } : row));
const without = <T extends { id: string }>(list: T[], id: string) => list.filter((row) => row.id !== id);

export interface LeadConversion {
  lead: ApiLead;
  contact_id: string;
  company_id: string | null;
  deal_id: string | null;
  already_converted: boolean;
  reused_contact: boolean;
  reused_company: boolean;
}

export function useLeadMutations() {
  const client = useQueryClient();
  const create = useMutation({
    mutationFn: ({ allowDuplicate, ...body }: Partial<ApiLead> & { allowDuplicate?: boolean }) =>
      crmApi<ApiLead>(`/api/v1/leads${allowDuplicate ? "?allow_duplicate=true" : ""}`, { method: "POST", body }),
    ...optimisticList<ApiLead, Partial<ApiLead> & { allowDuplicate?: boolean }>(client, keys.leads, (list, { allowDuplicate: _skip, ...body }) => [
      {
        id: tempId(), first_name: "", last_name: "", email: null, phone: null, company_name: null, source: null,
        status: "NEW", score: 0, owner_id: null, converted_contact_id: null, created_at: nowIso(), updated_at: nowIso(),
        ...body,
      } as ApiLead,
      ...list,
    ], "Couldn't create the lead", [keys.contacts]),
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: Partial<ApiLead> & { id: string }) =>
      crmApi<ApiLead>(`/api/v1/leads/${id}`, { method: "PATCH", body }),
    ...optimisticList<ApiLead, Partial<ApiLead> & { id: string }>(
      client, keys.leads, (list, { id, ...patch }) => byId(list, id, patch), "Couldn't save the lead", [keys.contacts],
    ),
  });
  const remove = useMutation({
    mutationFn: (id: string) => crmApi<void>(`/api/v1/leads/${id}`, { method: "DELETE" }),
    ...optimisticList<ApiLead, string>(client, keys.leads, without, "Couldn't delete the lead", [keys.contacts]),
  });
  /** Lead to contact (and company), plus a deal when `deal` is given. */
  const convert = useMutation({
    mutationFn: ({ id, deal }: { id: string; deal?: { name: string; amount: number; expected_close_date?: string | null } }) =>
      crmApi<LeadConversion>(`/api/v1/leads/${id}/convert`, { method: "POST", body: deal ? { deal } : {} }),
    onSettled: () =>
      Promise.all([keys.leads, keys.contacts, keys.deals, ["crm", "companies"]].map((key) => client.invalidateQueries({ queryKey: key }))),
  });
  return { create, update, remove, convert };
}

/** Fields a deal form sends. Leaving one out keeps it; null clears it. */
export interface DealFields {
  name?: string;
  amount?: number;
  company_id?: string | null;
  contact_id?: string | null;
  owner_id?: string | null;
  expected_close_date?: string | null;
  description?: string | null;
}

export function useDealMutations() {
  const client = useQueryClient();
  const local = (body: DealFields): Partial<ApiDeal> => {
    const { amount, ...rest } = body;
    return { ...(rest as Partial<ApiDeal>), ...(amount !== undefined && { amount: String(amount) }) };
  };
  const create = useMutation({
    mutationFn: (body: DealFields & { name: string; amount: number; stage_id: string }) =>
      crmApi<ApiDeal>("/api/v1/deals", { method: "POST", body }),
    ...optimisticList<ApiDeal, DealFields & { name: string; amount: number; stage_id: string }>(client, keys.deals, (list, body) => [
      {
        id: tempId(), contact_id: null, company_id: null, owner_id: null, expected_close_date: null, description: null,
        status: "OPEN", realized_revenue: null, closed_at: null, created_at: nowIso(), updated_at: nowIso(),
        ...local(body), name: body.name, amount: String(body.amount), stage_id: body.stage_id,
      },
      ...list,
    ], "Couldn't create the deal"),
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: DealFields & { id: string }) =>
      crmApi<ApiDeal>(`/api/v1/deals/${id}`, { method: "PATCH", body }),
    ...optimisticList<ApiDeal, DealFields & { id: string }>(
      client, keys.deals, (list, { id, ...body }) => byId(list, id, local(body)), "Couldn't save the deal",
    ),
  });
  const transition = useMutation({
    mutationFn: ({ id, stage_id, lost_reason }: { id: string; stage_id: string; lost_reason?: string }) =>
      crmApi<ApiDeal>(`/api/v1/deals/${id}/transition`, { method: "POST", body: { stage_id, lost_reason } }),
    ...optimisticList<ApiDeal, { id: string; stage_id: string; lost_reason?: string }>(
      client, keys.deals, (list, { id, stage_id }) => byId(list, id, { stage_id }), "Couldn't move the deal",
    ),
  });
  const remove = useMutation({
    mutationFn: (id: string) => crmApi<void>(`/api/v1/deals/${id}`, { method: "DELETE" }),
    ...optimisticList<ApiDeal, string>(client, keys.deals, without, "Couldn't delete the deal"),
  });
  return { create, update, transition, remove };
}

// Task changes live in features/tasks/api.ts.

// ── pipeline stages as the deal screens render them ─────────────────────────
const STAGE_PALETTE = [
  { color: "#6aa9ff", className: "border-info/25 bg-info/10 text-info" },
  { color: "#f5b84a", className: "border-warning/25 bg-warning/10 text-warning" },
  { color: "#9b6cff", className: "border-[#9b6cff]/25 bg-[#9b6cff]/10 text-[#bca4ff]" },
  { color: "#ff8f36", className: "border-[#ff8f36]/25 bg-[#ff8f36]/10 text-[#ffad5c]" },
  { color: "#22d3ee", className: "border-[#22d3ee]/25 bg-[#22d3ee]/10 text-[#67e8f9]" },
  { color: "#f472b6", className: "border-[#f472b6]/25 bg-[#f472b6]/10 text-[#f9a8d4]" },
];
const WON = { color: "#22c55e", className: "border-success/25 bg-success/10 text-success" };
const LOST = { color: "#ef4444", className: "border-destructive/25 bg-destructive/10 text-destructive" };

export interface StageMeta {
  label: string;
  probability: number;
  color: string;
  className: string;
  isWon: boolean;
  isLost: boolean;
}

/** The workspace's real stages, in order, with display metadata. */
export function useDealStages() {
  const data = useStages().data;
  return useMemo(() => buildStages(data ?? []), [data]);
}

function buildStages(stages: ApiStage[]) {
  const open = stages.filter((s) => !s.is_won && !s.is_lost);
  const dealStageOrder = stages.map((s) => s.id);
  const dealStageMeta: Record<string, StageMeta> = {};
  stages.forEach((s) => {
    const index = open.findIndex((o) => o.id === s.id);
    const look = s.is_won ? WON : s.is_lost ? LOST : STAGE_PALETTE[index % STAGE_PALETTE.length];
    dealStageMeta[s.id] = {
      label: s.name,
      probability: s.is_won ? 1 : s.is_lost ? 0 : Math.round(((index + 1) / (open.length + 1)) * 100) / 100,
      ...look,
      isWon: s.is_won,
      isLost: s.is_lost,
    };
  });
  return { dealStageOrder, dealStageMeta, stages };
}

export const UNKNOWN_STAGE: StageMeta = {
  label: "—", probability: 0, color: "#70707a", className: "border-border bg-foreground/[0.04] text-muted-foreground",
  isWon: false, isLost: false,
};

export interface ApiCompany {
  id: string;
  name: string;
  domain: string | null;
  industry: string | null;
  size: string | null;
  phone: string | null;
  headquarters: string | null;
  status: "customer" | "prospect" | "partner";
  owner: string | null;
  owner_id: string | null;
  tags: string[];
  created_at: string;
}

export function useCompanies() {
  const enabled = useSignedIn();
  return useQuery({ queryKey: ["crm", "companies"], queryFn: () => listAll<ApiCompany>("/api/v1/companies"), enabled });
}

// ── ORION plan of this workspace ─────────────────────────────────────────────
export interface WorkspacePlan {
  plan: string | null;
  plan_expires_at: string | null;
  entitlements: Record<string, unknown>;
}

const PLAN_NAMES: Record<string, string> = {
  orion_trial: "ORION trial",
  orion_basic: "ORION Basic",
  orion_pro: "ORION Pro",
  premium: "ORION Pro",
};

export function planName(plan: string | null | undefined) {
  return plan ? PLAN_NAMES[plan] ?? plan : null;
}

export function usePlan() {
  const enabled = useSignedIn();
  return useQuery({
    queryKey: ["crm", "plan"],
    queryFn: () => crmApi<WorkspacePlan>("/api/v1/auth/me"),
    enabled,
    staleTime: 5 * 60 * 1000,
  });
}
