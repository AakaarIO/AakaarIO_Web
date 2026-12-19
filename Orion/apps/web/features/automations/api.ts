import { withBase } from "@/shared/lib/base-path";
import { useAuthStore } from "@/store/auth-store";
import { crmApi } from "@/shared/lib/api-client";
import type { Automation, AutomationEdge, AutomationNode, AutomationRun } from "./types";

/** Same-origin call to the automation routes, with the session's token. */
export function automationFetch(path: string, init: RequestInit = {}) {
  const token = useAuthStore.getState().accessToken;
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  return fetch(withBase(path), { ...init, headers });
}

async function json<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? "Automation request failed");
  return body as T;
}
export async function fetchAutomations() {
  return json<{ automations: Automation[] }>(await automationFetch("/api/automations", { cache: "no-store" }));
}

export async function fetchAutomation(id: string) {
  return json<{ automation: Automation }>(await automationFetch(`/api/automations/${id}`, { cache: "no-store" }));
}

export async function createAutomation(input: Partial<Automation>) {
  return json<{ automation: Automation }>(await automationFetch("/api/automations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }));
}

export async function updateAutomation(id: string, input: Partial<Automation> & { operation?: string }) {
  return json<{ automation: Automation }>(await automationFetch(`/api/automations/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) }));
}

export async function removeAutomation(id: string) {
  const response = await automationFetch(`/api/automations/${id}`, { method: "DELETE" });
  if (!response.ok) throw new Error("Could not delete automation");
}

/** Dry run on the newest matching record: says what each step would do. */
export const testAutomation = (id: string) => crmApi<AutomationRun>(`/api/v1/automations/${id}/test`, { method: "POST", body: {} });
/** Scheduled automations only: the others run by themselves. */
export const runNow = (id: string) => crmApi<AutomationRun>(`/api/v1/automations/${id}/run`, { method: "POST", body: {} });
export const fetchRuns = (id: string) => crmApi<AutomationRun[]>(`/api/v1/automations/${id}/runs`);

export interface Catalog {
  schedules: string[];
  people: string[];
  stages: string[];
  email_ready: boolean;
  nova_ready: boolean;
  /** Why this company can't run automations, if it can't (plan, monthly limit). */
  refusal: string | null;
}
export const fetchCatalog = () => crmApi<Catalog>("/api/v1/automations/catalog");

export interface Recipe {
  id: string;
  name: string;
  description: string;
  nodes: AutomationNode[];
  edges: AutomationEdge[];
  /** What it needs here (email, Nova, a Slack webhook) and whether that is set up. */
  needs?: Array<{ what: string; ready: boolean; note: string | null }>;
  /** False when something it needs isn't set up on this server. */
  ready?: boolean;
}
export const fetchRecipes = () => crmApi<Recipe[]>("/api/v1/automations/recipes");
