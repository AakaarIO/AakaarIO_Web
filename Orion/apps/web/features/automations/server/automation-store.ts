import { defaultAutomationSettings } from "../constants";
import type { Automation, AutomationDatabase, AutomationRun } from "../types";
import { StoreAuthError, StoreConflictError, StoreInvalidError, StorePlanError, crmApiUrl, storeContext } from "./store-context";

// Version each document was read at, for optimistic concurrency on write.
const versions = new WeakMap<AutomationDatabase, number>();
// The audit log is bounded so a busy workspace's document stays small.
const MAX_AUDIT = 1000;

async function storeRequest(method: "GET" | "PUT", body?: unknown) {
  const { headers } = storeContext();
  const response = await fetch(`${crmApiUrl()}/api/v1/automation-store`, {
    method,
    headers: { Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  if (response.status === 401 || response.status === 403) throw new StoreAuthError(response.status);
  if (response.status === 409) throw new StoreConflictError();
  if (response.status === 402 || response.status === 422) {
    const problem = (await response.json().catch(() => ({}))) as { detail?: string };
    if (response.status === 422) throw new StoreInvalidError(typeof problem.detail === "string" ? problem.detail : "This automation can't be activated yet");
    throw new StorePlanError(problem.detail ?? "Your ORION plan does not include this");
  }
  if (!response.ok) throw new Error(`automation store returned ${response.status}`);
  return (await response.json()) as { document: Partial<AutomationDatabase>; version: number };
}

type Stats = Record<string, { total: number; failed: number; success: number; last: string; tasks: number }>;

async function readDatabase(): Promise<AutomationDatabase> {
  const [{ document, version }, stats] = await Promise.all([
    storeRequest("GET"),
    fetch(`${crmApiUrl()}/api/v1/automations/stats`, { headers: storeContext().headers, cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<Stats>) : {}))
      .catch(() => ({}) as Stats),
  ]);
  // How often it ran is counted from the runs themselves, never kept here.
  const automations = (document?.automations ?? []).map((item) => {
    const ran = (stats as Stats)[item.id];
    const ended = ran ? ran.success + ran.failed : 0;
    return {
      ...item,
      totalRuns: ran?.total ?? 0,
      failedRuns: ran?.failed ?? 0,
      successRate: ended ? Math.round((ran!.success / ended) * 100) : 0,
      tasksAutomated: ran?.tasks ?? 0,
      lastRun: ran?.last ?? null,
    };
  });
  const database: AutomationDatabase = { automations, runs: [], audit: document?.audit ?? [] };
  versions.set(database, version);
  return database;
}

async function persist(database: AutomationDatabase) {
  database.audit = database.audit.slice(0, MAX_AUDIT);
  const saved = await storeRequest("PUT", { document: database, version: versions.get(database) ?? 0 });
  versions.set(database, saved.version);
}

function audit(
  database: AutomationDatabase,
  automationId: string,
  action: string,
  user = storeContext().actor,
) {
  database.audit.unshift({
    id: crypto.randomUUID(),
    automationId,
    user,
    action,
    timestamp: new Date().toISOString(),
  });
}

export async function listAutomations() {
  // The store is already this workspace's document (scoped by the CRM API).
  const database = await readDatabase();
  return database.automations;
}

export async function getAutomation(id: string) {
  const database = await readDatabase();
  return database.automations.find((item) => item.id === id) ?? null;
}

export async function createAutomation(input: Partial<Automation>) {
  const database = await readDatabase();
  const timestamp = new Date().toISOString();
  const automation: Automation = {
    id: crypto.randomUUID(),
    workspaceId: "workspace",
    name: input.name?.trim() || "Untitled Automation",
    description: input.description ?? "New workflow ready to configure.",
    status: "Draft",
    trigger: input.trigger ?? "Not configured",
    nodes: input.nodes ?? [],
    edges: input.edges ?? [],
    settings: { ...defaultAutomationSettings, ...input.settings },
    createdBy: storeContext().actor,
    createdAt: timestamp,
    updatedAt: timestamp,
    version: 1,
    lastRun: null,
    successRate: 0,
    totalRuns: 0,
    failedRuns: 0,
    tasksAutomated: 0,
    hoursSaved: 0,
    category: input.category ?? "Custom",
    schedule: input.schedule,
    integration: input.integration,
    versions: [],
  };
  database.automations.unshift(automation);
  audit(database, automation.id, "Automation created");
  await persist(database);
  return automation;
}

export async function updateAutomation(
  id: string,
  patch: Partial<Automation>,
  action = "Automation edited",
) {
  const database = await readDatabase();
  const index = database.automations.findIndex((item) => item.id === id);
  if (index < 0) return null;
  const current = database.automations[index];
  const contentChanged =
    patch.nodes !== undefined ||
    patch.edges !== undefined ||
    patch.name !== undefined ||
    patch.description !== undefined ||
    patch.settings !== undefined;
  const version = contentChanged ? current.version + 1 : current.version;
  const versions = contentChanged
    ? [
        {
          id: crypto.randomUUID(),
          version: current.version,
          createdAt: current.updatedAt,
          createdBy: current.createdBy,
          note: "Saved workflow snapshot",
          snapshot: {
            name: current.name,
            description: current.description,
            nodes: current.nodes,
            edges: current.edges,
            settings: current.settings,
          },
        },
        ...current.versions,
      ].slice(0, 25)
    : current.versions;
  const next: Automation = {
    ...current,
    ...patch,
    settings: {
      ...defaultAutomationSettings,
      ...current.settings,
      ...patch.settings,
    },
    id,
    workspaceId: current.workspaceId,
    updatedAt: new Date().toISOString(),
    version,
    versions,
    activatedAt: patch.status === "Active" && current.status !== "Active" ? new Date().toISOString() : current.activatedAt,
  };
  next.trigger =
    next.nodes.find((node) => node.category === "trigger")?.title ??
    next.trigger;
  next.schedule =
    next.nodes.find((node) => node.type === "Scheduled Trigger")?.config
      .schedule ?? next.schedule;
  next.integration =
    next.nodes.find((node) => node.config.integration)?.config.integration ??
    next.integration;
  database.automations[index] = next;
  audit(database, id, action);
  await persist(database);
  return next;
}

export async function deleteAutomation(id: string) {
  const database = await readDatabase();
  const item = database.automations.find((automation) => automation.id === id);
  if (!item) return false;
  database.automations = database.automations.filter(
    (automation) => automation.id !== id,
  );
  audit(database, id, "Automation deleted");
  await persist(database);
  return true;
}

export async function duplicateAutomation(id: string) {
  const source = await getAutomation(id);
  if (!source) return null;
  return createAutomation({
    ...source,
    name: `${source.name} Copy`,
    status: "Draft",
    lastRun: null,
    totalRuns: 0,
    failedRuns: 0,
    successRate: 0,
    versions: [],
  });
}

/** Run it now, for an MCP client. The CRM API's engine does the work. */
export async function runForMcp(id: string, data: Record<string, string>) {
  const response = await fetch(`${crmApiUrl()}/api/v1/automations/${encodeURIComponent(id)}/run`, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json", ...storeContext().headers },
    body: JSON.stringify({ data }),
    cache: "no-store",
  });
  if (!response.ok) return null;
  return (await response.json()) as AutomationRun;
}

export async function restoreVersion(id: string, versionId: string) {
  const automation = await getAutomation(id);
  const version = automation?.versions.find((item) => item.id === versionId);
  if (!automation || !version) return null;
  return updateAutomation(
    id,
    { ...version.snapshot, status: "Draft" },
    `Workflow restored from version ${version.version}`,
  );
}
