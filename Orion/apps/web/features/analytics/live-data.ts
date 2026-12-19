"use client";

import { useQuery } from "@tanstack/react-query";

import * as calendarApi from "@/features/calendar/api";
import type { CompanyRecord } from "@/features/contacts/types";
import {
  fullName,
  leadStatusToUi,
  useCompanies,
  useDeals,
  useLeads,
  useStages,
  useTasks,
  type ApiCompany,
  type ApiDeal,
  type ApiLead,
  type ApiStage,
} from "@/features/crm/api";
import type { Deal, DealStage } from "@/features/deals/types";
import type { Lead } from "@/features/leads/types";
import { usePeople } from "@/features/team/api";
import { useAuthStore } from "@/store/auth-store";

/**
 * The analytics page's data, read from this workspace's CRM — never from
 * sample lists or another person's browser storage. A new workspace sees
 * empty charts until it has data.
 */

export const LOST_STAGE = "closed-lost";
const UNASSIGNED = "Unassigned";

/** Each workspace names its own stages; the charts group them into five. */
function stageKey(stage: ApiStage | undefined, status: ApiDeal["status"]): DealStage {
  if (status === "WON" || stage?.is_won) return "closed-won";
  if (status === "LOST" || stage?.is_lost) return LOST_STAGE;
  const name = (stage?.name ?? "").toLowerCase();
  if (name.includes("negotiat")) return "negotiation";
  if (name.includes("proposal") || name.includes("quote")) return "proposal";
  if (name.includes("qualif")) return "qualification";
  return "lead";
}

export function toLead(l: ApiLead, owners: Map<string, string>): Lead {
  return {
    id: l.id,
    name: fullName(l.first_name, l.last_name),
    email: l.email ?? "",
    company: l.company_name ?? "",
    status: leadStatusToUi(l.status),
    score: l.score,
    source: l.source ?? "Other",
    owner: (l.owner_id && owners.get(l.owner_id)) || UNASSIGNED,
    ownerId: l.owner_id ?? null,
    createdAt: l.created_at,
  };
}

export function toDeal(d: ApiDeal, stages: Map<string, ApiStage>, companies: Map<string, string>): Deal {
  const value = Number(d.status === "WON" && d.realized_revenue ? d.realized_revenue : d.amount) || 0;
  return {
    id: d.id,
    name: d.name,
    description: d.description ?? "",
    companyId: d.company_id,
    company: (d.company_id && companies.get(d.company_id)) || "",
    contactId: d.contact_id,
    stage: stageKey(stages.get(d.stage_id), d.status),
    value,
    // Analytics dates won revenue by when it closed (or last moved, while open).
    closeDate: d.closed_at ?? d.updated_at,
    closedAt: d.closed_at,
    ownerId: d.owner_id,
    owner: UNASSIGNED,
    lastActivity: d.updated_at,
    createdAt: d.created_at,
  };
}

export function toCompany(c: ApiCompany, deals: Deal[]): CompanyRecord {
  const own = deals.filter((d) => d.company === c.name);
  return {
    id: c.id,
    name: c.name,
    industry: c.industry ?? "Other",
    size: "",
    revenue: "",
    website: c.domain ?? "",
    phone: "",
    headquarters: "",
    owner: UNASSIGNED,
    status: "prospect",
    tags: [],
    score: 0,
    deals: own.length,
    dealValue: own.reduce((sum, d) => sum + d.value, 0),
    createdAt: c.created_at,
    notes: [],
  };
}

const DAY = 24 * 60 * 60 * 1000;
const WINDOW_DAYS = 90; // the calendar API serves at most 100 days per request

/** Calls and meetings in the last year (the widest range the page offers),
 *  fetched in 90-day windows; a meeting spanning two windows is counted once. */
function useActivities() {
  const signedIn = useAuthStore((s) => Boolean(s.accessToken));
  return useQuery({
    queryKey: ["analytics", "activities"],
    queryFn: async () => {
      const end = Date.now();
      const windows: Array<[Date, Date]> = [];
      for (let to = end; to > end - 365 * DAY; to -= WINDOW_DAYS * DAY) {
        windows.push([new Date(Math.max(to - WINDOW_DAYS * DAY, end - 365 * DAY)), new Date(to)]);
      }
      const pages = await Promise.all(windows.map(([from, to]) => calendarApi.listEvents(from, to)));
      return [...new Map(pages.flat().map((e) => [e.id, e])).values()];
    },
    enabled: signedIn,
  });
}

export function useAnalyticsData() {
  const leads = useLeads();
  const deals = useDeals();
  const stages = useStages();
  const companies = useCompanies();
  const tasks = useTasks();
  const people = usePeople();
  const events = useActivities();

  const owners = new Map((people.data ?? []).map((p) => [p.id, p.name]));
  const stageById = new Map((stages.data ?? []).map((s) => [s.id, s]));
  const companyName = new Map((companies.data ?? []).map((c) => [c.id, c.name]));

  const dealList = (deals.data ?? []).map((d) => toDeal(d, stageById, companyName));
  const queries = [leads, deals, stages, companies, tasks, people, events];
  return {
    leads: (leads.data ?? []).map((l) => toLead(l, owners)),
    deals: dealList,
    companies: (companies.data ?? []).map((c) => toCompany(c, dealList)),
    calls: (events.data ?? []).filter((e) => e.kind === "call").length,
    meetings: (events.data ?? []).filter((e) => e.kind === "meeting").length,
    tasksCompleted: (tasks.data ?? []).filter((t) => t.status === "COMPLETED").length,
    tasksTotal: (tasks.data ?? []).length,
    activityTotal: (events.data ?? []).length,
    loading: queries.some((q) => q.isLoading),
    error: queries.find((q) => q.error)?.error ?? null,
    updatedAt: Math.max(0, ...queries.map((q) => q.dataUpdatedAt)),
    refetch: () => Promise.all(queries.map((q) => q.refetch())),
  };
}
