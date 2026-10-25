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
  status: "OPEN" | "COMPLETED";
  completed_at: string | null;
  lead_id: string | null;
  deal_id: string | null;
  created_at: string;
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
  return useQuery({ queryKey: keys.tasks, queryFn: () => listAll<ApiTask>("/api/v1/tasks"), enabled });
}

// ── mutations ────────────────────────────────────────────────────────────────
function useInvalidate(...targets: (keyof typeof keys)[]) {
  const client = useQueryClient();
  return () => Promise.all(targets.map((t) => client.invalidateQueries({ queryKey: keys[t] })));
}

export function useLeadMutations() {
  const invalidate = useInvalidate("leads", "contacts");
  const create = useMutation({
    mutationFn: (body: Partial<ApiLead>) => crmApi<ApiLead>("/api/v1/leads", { method: "POST", body }),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: Partial<ApiLead> & { id: string }) =>
      crmApi<ApiLead>(`/api/v1/leads/${id}`, { method: "PATCH", body }),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => crmApi<void>(`/api/v1/leads/${id}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });
  return { create, update, remove };
}

export function useDealMutations() {
  const invalidate = useInvalidate("deals");
  const create = useMutation({
    mutationFn: (body: { name: string; amount: number; stage_id: string }) =>
      crmApi<ApiDeal>("/api/v1/deals", { method: "POST", body }),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; name?: string; amount?: number }) =>
      crmApi<ApiDeal>(`/api/v1/deals/${id}`, { method: "PATCH", body }),
    onSuccess: invalidate,
  });
  const transition = useMutation({
    mutationFn: ({ id, stage_id, lost_reason }: { id: string; stage_id: string; lost_reason?: string }) =>
      crmApi<ApiDeal>(`/api/v1/deals/${id}/transition`, { method: "POST", body: { stage_id, lost_reason } }),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => crmApi<void>(`/api/v1/deals/${id}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });
  return { create, update, transition, remove };
}

export function useTaskMutations() {
  const invalidate = useInvalidate("tasks");
  const create = useMutation({
    mutationFn: (body: { title: string; description?: string; due_date?: string | null }) =>
      crmApi<ApiTask>("/api/v1/tasks", { method: "POST", body }),
    onSuccess: invalidate,
  });
  const complete = useMutation({
    mutationFn: (id: string) => crmApi<ApiTask>(`/api/v1/tasks/${id}/complete`, { method: "POST" }),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => crmApi<void>(`/api/v1/tasks/${id}`, { method: "DELETE" }),
    onSuccess: invalidate,
  });
  return { create, complete, remove };
}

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
