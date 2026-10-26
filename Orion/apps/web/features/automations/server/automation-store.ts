import { createSeedAutomation, defaultAutomationSettings } from "../constants";
import type {
  Automation,
  AutomationDatabase,
  AutomationEdge,
  AutomationNode,
  AutomationRun,
  AutomationRunStatus,
  ValidationIssue,
} from "../types";
import { callMcpTool } from "./mcp-client";
import { StoreAuthError, StoreConflictError, StorePlanError, crmApiUrl, storeContext } from "./store-context";

// Version each document was read at, for optimistic concurrency on write.
const versions = new WeakMap<AutomationDatabase, number>();
// Databases read from a workspace whose plan does not include running workflows.
const cannotRun = new WeakSet<AutomationDatabase>();
// Runs and the audit log are bounded so a busy workspace's document stays small.
const MAX_RUNS = 500;
const MAX_AUDIT = 1000;
const DEMO_SEED = process.env.ORION_AUTOMATION_DEMO_SEED === "true";

const seedDefinitions: Array<
  Pick<
    Automation,
    | "id"
    | "name"
    | "description"
    | "status"
    | "trigger"
    | "successRate"
    | "totalRuns"
    | "failedRuns"
    | "tasksAutomated"
    | "hoursSaved"
    | "category"
    | "createdBy"
  > &
    Pick<Automation, "schedule" | "integration">
> = [
  {
    id: "welcome-new-lead",
    name: "Welcome New Lead",
    description: "Send a welcome email and notify the lead owner.",
    status: "Active",
    trigger: "Lead Created",
    successRate: 98.7,
    totalRuns: 714,
    failedRuns: 9,
    tasksAutomated: 0,
    hoursSaved: 52,
    category: "Lead Management",
    createdBy: "Sarah Johnson",
    integration: "Gmail",
  },
  {
    id: "follow-up-call",
    name: "Follow-up After Call",
    description: "Create a follow-up task after every completed call.",
    status: "Active",
    trigger: "Call Completed",
    successRate: 97.4,
    totalRuns: 426,
    failedRuns: 11,
    tasksAutomated: 426,
    hoursSaved: 44,
    category: "Task Management",
    createdBy: "Michael Brown",
  },
  {
    id: "deal-stage-alert",
    name: "Deal Stage Notification",
    description: "Notify stakeholders when a deal changes stage.",
    status: "Paused",
    trigger: "Deal Stage Changed",
    successRate: 94.1,
    totalRuns: 293,
    failedRuns: 17,
    tasksAutomated: 0,
    hoursSaved: 31,
    category: "Deal Management",
    createdBy: "David Wilson",
    integration: "Slack",
  },
  {
    id: "inactive-lead",
    name: "Inactive Lead Reminder",
    description: "Re-engage leads with no activity for seven days.",
    status: "Active",
    trigger: "Scheduled Trigger",
    successRate: 92.3,
    totalRuns: 188,
    failedRuns: 14,
    tasksAutomated: 188,
    hoursSaved: 27,
    category: "Lead Management",
    createdBy: "Sarah Johnson",
    schedule: "Every day at 6:00 PM",
    integration: "Gmail",
  },
  {
    id: "proposal-follow-up",
    name: "Proposal Follow-up",
    description: "Send a structured follow-up after a proposal is shared.",
    status: "Draft",
    trigger: "Deal Updated",
    successRate: 0,
    totalRuns: 0,
    failedRuns: 0,
    tasksAutomated: 0,
    hoursSaved: 0,
    category: "Communication",
    createdBy: "Michael Brown",
    integration: "Gmail",
  },
  {
    id: "monthly-report",
    name: "Monthly Sales Report",
    description: "Prepare and email the monthly sales summary.",
    status: "Active",
    trigger: "Scheduled Trigger",
    successRate: 100,
    totalRuns: 12,
    failedRuns: 0,
    tasksAutomated: 0,
    hoursSaved: 18,
    category: "Reports",
    createdBy: "Emily Davis",
    schedule: "First day monthly at 9:00 AM",
    integration: "Gmail",
  },
  {
    id: "webhook-sync",
    name: "Partner Webhook Sync",
    description: "Synchronize qualified leads with a partner endpoint.",
    status: "Error",
    trigger: "Lead Status Changed",
    successRate: 81.5,
    totalRuns: 54,
    failedRuns: 10,
    tasksAutomated: 0,
    hoursSaved: 8,
    category: "Data Management",
    createdBy: "Alex Morgan",
    integration: "Partner Webhook",
  },
  {
    id: "meeting-summary",
    name: "Post-Meeting Follow-up",
    description: "Send the meeting summary and create agreed next steps.",
    status: "Active",
    trigger: "Meeting Completed",
    successRate: 99.1,
    totalRuns: 367,
    failedRuns: 3,
    tasksAutomated: 492,
    hoursSaved: 63,
    category: "Communication",
    createdBy: "Emily Davis",
  },
  {
    id: "customer-onboarding",
    name: "Customer Onboarding Sequence",
    description:
      "Coordinate kickoff, welcome email, and onboarding tasks after a win.",
    status: "Active",
    trigger: "Deal Won",
    successRate: 97.8,
    totalRuns: 184,
    failedRuns: 4,
    tasksAutomated: 736,
    hoursSaved: 91,
    category: "Customer Success",
    createdBy: "Sarah Johnson",
  },
  {
    id: "renewal-reminder",
    name: "Renewal Reminder",
    description: "Notify account owners 90, 60, and 30 days before renewal.",
    status: "Active",
    trigger: "Scheduled Trigger",
    successRate: 98.6,
    totalRuns: 241,
    failedRuns: 3,
    tasksAutomated: 241,
    hoursSaved: 39,
    category: "Customer Success",
    createdBy: "Michael Brown",
    schedule: "Every Monday at 8:30 AM",
    integration: "Gmail",
  },
  {
    id: "territory-routing",
    name: "Lead Territory Routing",
    description:
      "Assign inbound leads by country, segment, and account ownership.",
    status: "Paused",
    trigger: "Lead Created",
    successRate: 96.2,
    totalRuns: 892,
    failedRuns: 34,
    tasksAutomated: 0,
    hoursSaved: 114,
    category: "Lead Management",
    createdBy: "David Wilson",
  },
  {
    id: "sla-escalation",
    name: "Enterprise SLA Escalation",
    description:
      "Escalate unanswered enterprise leads after the response SLA expires.",
    status: "Error",
    trigger: "Scheduled Trigger",
    successRate: 88.6,
    totalRuns: 79,
    failedRuns: 9,
    tasksAutomated: 70,
    hoursSaved: 14,
    category: "Task Management",
    createdBy: "Sarah Johnson",
    schedule: "Every 4 hours",
    integration: "Slack",
  },
  {
    id: "enrichment-sync",
    name: "Lead Enrichment Sync",
    description:
      "Enrich new business leads through the connected data provider.",
    status: "Error",
    trigger: "Lead Created",
    successRate: 76.9,
    totalRuns: 143,
    failedRuns: 33,
    tasksAutomated: 0,
    hoursSaved: 22,
    category: "Data Management",
    createdBy: "Alex Morgan",
  },
  {
    id: "duplicate-detection",
    name: "Duplicate Contact Detection",
    description: "Flag matching email, phone, and company records for review.",
    status: "Error",
    trigger: "Contact Created",
    successRate: 83.3,
    totalRuns: 66,
    failedRuns: 11,
    tasksAutomated: 55,
    hoursSaved: 17,
    category: "Data Management",
    createdBy: "Emily Davis",
  },
  {
    id: "gmail-follow-up",
    name: "Gmail Proposal Follow-up",
    description:
      "Send personalized proposal follow-ups through the connected Gmail account.",
    status: "Error",
    trigger: "Deal Stage Changed",
    successRate: 86.4,
    totalRuns: 118,
    failedRuns: 16,
    tasksAutomated: 0,
    hoursSaved: 21,
    category: "Communication",
    createdBy: "Michael Brown",
    integration: "Gmail",
  },
  {
    id: "slack-revenue-alert",
    name: "Slack Revenue Alert",
    description:
      "Post high-value deal updates to the revenue operations channel.",
    status: "Error",
    trigger: "Deal Won",
    successRate: 89.7,
    totalRuns: 97,
    failedRuns: 10,
    tasksAutomated: 0,
    hoursSaved: 15,
    category: "Communication",
    createdBy: "David Wilson",
    integration: "Slack",
  },
  {
    id: "whatsapp-consent",
    name: "WhatsApp Lead Response",
    description: "Send approved WhatsApp follow-ups to opted-in inbound leads.",
    status: "Error",
    trigger: "Form Submitted",
    successRate: 84.2,
    totalRuns: 152,
    failedRuns: 24,
    tasksAutomated: 0,
    hoursSaved: 28,
    category: "Communication",
    createdBy: "Sarah Johnson",
    integration: "WhatsApp",
  },
  {
    id: "contract-expiry",
    name: "Contract Expiry Alert",
    description:
      "Create renewal tasks and notify owners before a contract expires.",
    status: "Active",
    trigger: "Scheduled Trigger",
    successRate: 99.4,
    totalRuns: 162,
    failedRuns: 1,
    tasksAutomated: 324,
    hoursSaved: 46,
    category: "Deal Management",
    createdBy: "Michael Brown",
    schedule: "Every day at 8:00 AM",
    integration: "Gmail",
  },
  {
    id: "lost-deal-nurture",
    name: "Lost Deal Nurture",
    description:
      "Re-engage qualified lost opportunities after a configurable cooling period.",
    status: "Draft",
    trigger: "Deal Lost",
    successRate: 0,
    totalRuns: 0,
    failedRuns: 0,
    tasksAutomated: 0,
    hoursSaved: 0,
    category: "Deal Management",
    createdBy: "David Wilson",
  },
];

function simpleNodes(trigger: string, name: string): AutomationNode[] {
  return [
    {
      id: "trigger",
      type: trigger,
      category: "trigger",
      title: trigger,
      x: 120,
      y: 180,
      configured: true,
      config: {
        object: trigger.split(" ")[0],
        description: `Start when ${trigger.toLowerCase()}`,
      },
    },
    {
      id: "action",
      type:
        name.includes("Task") || name.includes("Follow-up")
          ? "Create Task"
          : "Send Notification",
      category: "action",
      title:
        name.includes("Task") || name.includes("Follow-up")
          ? "Create Follow-up Task"
          : "Notify Team",
      x: 450,
      y: 180,
      configured: true,
      config:
        name.includes("Task") || name.includes("Follow-up")
          ? { taskTitle: name, assignee: "Record Owner", priority: "Medium" }
          : { description: "Notify the responsible CRM team" },
    },
  ];
}

function automationFromDefinition(
  definition: (typeof seedDefinitions)[number],
  index: number,
): Automation {
  const nodes = simpleNodes(definition.trigger, definition.name);
  const updatedAt = new Date(
    Date.parse("2026-08-25T09:40:00.000Z") - index * 1_800_000,
  ).toISOString();
  return {
    ...definition,
    workspaceId: "workspace",
    nodes,
    edges: [{ id: "edge", source: "trigger", target: "action" }],
    settings: defaultAutomationSettings,
    createdAt: "2026-05-19T09:00:00.000Z",
    updatedAt,
    version: 1,
    lastRun: definition.totalRuns ? updatedAt : null,
    versions: [],
  };
}

function seedDatabase(): AutomationDatabase {
  // A new workspace starts empty (templates live in the gallery). The demo
  // workflows with sample run statistics only appear when explicitly asked.
  if (!DEMO_SEED) return { automations: [], runs: [], audit: [] };
  const featured = createSeedAutomation();
  const automations = [
    featured,
    ...seedDefinitions.map(automationFromDefinition),
  ];
  return { automations, runs: [], audit: [] };
}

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
  if (response.status === 402) {
    const body = (await response.json().catch(() => ({}))) as { detail?: string };
    throw new StorePlanError(body.detail ?? "Your ORION plan does not include this");
  }
  if (!response.ok) throw new Error(`automation store returned ${response.status}`);
  return (await response.json()) as { document: Partial<AutomationDatabase>; version: number; can_run?: boolean | null };
}

async function readDatabase(): Promise<AutomationDatabase> {
  const { document, version, can_run } = await storeRequest("GET");
  const database: AutomationDatabase =
    document && Array.isArray(document.automations)
      ? { automations: document.automations, runs: document.runs ?? [], audit: document.audit ?? [] }
      : seedDatabase();
  versions.set(database, version);
  if (can_run === false) cannotRun.add(database);
  return database;
}

async function persist(database: AutomationDatabase) {
  database.runs = database.runs.slice(0, MAX_RUNS);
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

export function validateAutomation(
  automation: Pick<Automation, "nodes" | "edges">,
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const triggers = automation.nodes.filter(
    (node) => node.category === "trigger",
  );
  issues.push(
    triggers.length === 1
      ? { id: "trigger-ok", level: "success", message: "Trigger configured" }
      : {
          id: "trigger",
          level: "error",
          message: triggers.length
            ? "Only one trigger is allowed"
            : "Add a workflow trigger",
        },
  );

  const unconfigured = automation.nodes.filter((node) => !node.configured);
  if (unconfigured.length)
    issues.push({
      id: "configuration",
      level: "error",
      message: `${unconfigured.length} node${unconfigured.length === 1 ? " is" : "s are"} not configured`,
      nodeId: unconfigured[0].id,
    });
  else
    issues.push({
      id: "configuration-ok",
      level: "success",
      message: "All nodes configured",
    });

  const connected = new Set(
    automation.edges.flatMap((edge) => [edge.source, edge.target]),
  );
  const orphans = automation.nodes.filter(
    (node) => !connected.has(node.id) && automation.nodes.length > 1,
  );
  if (orphans.length)
    issues.push({
      id: "orphans",
      level: "error",
      message: `${orphans.length} orphan node${orphans.length === 1 ? "" : "s"}`,
      nodeId: orphans[0].id,
    });
  else
    issues.push({
      id: "connections-ok",
      level: "success",
      message: "Connections valid",
    });

  for (const node of automation.nodes) {
    if (node.type === "Send Email" && !node.config.to)
      issues.push({
        id: `email-${node.id}`,
        level: "error",
        message: "Email recipient is required",
        nodeId: node.id,
      });
    if (["HTTP Request", "Webhook"].includes(node.type)) {
      try {
        new URL(node.config.url ?? "");
      } catch {
        issues.push({
          id: `url-${node.id}`,
          level: "error",
          message: "Enter a valid HTTP URL",
          nodeId: node.id,
        });
      }
    }
    if (node.type === "MCP Client") {
      try {
        new URL(node.config.mcpEndpoint ?? "");
      } catch {
        issues.push({
          id: `mcp-url-${node.id}`,
          level: "error",
          message: "Enter a valid MCP endpoint",
          nodeId: node.id,
        });
      }
      if (!node.config.mcpTool)
        issues.push({
          id: `mcp-tool-${node.id}`,
          level: "error",
          message: "Choose an MCP tool",
          nodeId: node.id,
        });
      try {
        JSON.parse(node.config.mcpInput || "{}");
      } catch {
        issues.push({
          id: `mcp-input-${node.id}`,
          level: "error",
          message: "MCP tool input must be valid JSON",
          nodeId: node.id,
        });
      }
    }
    if (node.type === "MCP Server Trigger") {
      if (!node.config.mcpTool)
        issues.push({
          id: `mcp-trigger-name-${node.id}`,
          level: "error",
          message: "MCP tool name is required",
          nodeId: node.id,
        });
      try {
        JSON.parse(node.config.mcpInput || "{}");
      } catch {
        issues.push({
          id: `mcp-schema-${node.id}`,
          level: "error",
          message: "MCP input schema must be valid JSON",
          nodeId: node.id,
        });
      }
    }
    if (["Condition", "Branch", "Switch"].includes(node.type)) {
      const outgoing = automation.edges.filter(
        (edge) => edge.source === node.id,
      );
      if (node.type === "Condition" && outgoing.length < 2)
        issues.push({
          id: `branch-${node.id}`,
          level: "error",
          message: `${node.title} requires TRUE and FALSE branches`,
          nodeId: node.id,
        });
    }
  }

  const graph = new Map<string, string[]>();
  automation.edges.forEach((edge) =>
    graph.set(edge.source, [...(graph.get(edge.source) ?? []), edge.target]),
  );
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const hasCycle = (id: string): boolean => {
    if (visiting.has(id)) return true;
    if (visited.has(id)) return false;
    visiting.add(id);
    const cycle = (graph.get(id) ?? []).some(hasCycle);
    visiting.delete(id);
    visited.add(id);
    return cycle;
  };
  if (automation.nodes.some((node) => hasCycle(node.id)))
    issues.push({
      id: "cycle",
      level: "error",
      message: "Infinite workflow loop detected",
    });
  else
    issues.push({
      id: "cycle-ok",
      level: "success",
      message: "No infinite loops detected",
    });
  return issues;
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

function evaluateCondition(
  node: AutomationNode,
  record: Record<string, string | number | boolean>,
) {
  return (node.config.conditions ?? []).reduce((result, rule, index) => {
    const actual =
      record[rule.field] ??
      record[rule.field.toLowerCase().replaceAll(" ", "_")] ??
      "";
    const expected = rule.value;
    const matched =
      rule.operator === "equals"
        ? String(actual).toLowerCase() === expected.toLowerCase()
        : rule.operator === "not_equals"
          ? String(actual).toLowerCase() !== expected.toLowerCase()
          : rule.operator === "greater_than"
            ? Number(actual) > Number(expected)
            : rule.operator === "less_than"
              ? Number(actual) < Number(expected)
              : String(actual).toLowerCase().includes(expected.toLowerCase());
    return index === 0
      ? matched
      : rule.join === "AND"
        ? result && matched
        : result || matched;
  }, true);
}

export async function executeAutomation(
  id: string,
  mode: "test" | "live",
  record: Record<string, string | number | boolean>,
) {
  const database = await readDatabase();
  const automation = database.automations.find((item) => item.id === id);
  if (!automation) return null;
  const issues = validateAutomation(automation);
  if (issues.some((issue) => issue.level === "error"))
    return { validation: issues };
  // The plan is checked on every live run, not only when a workflow is
  // activated — a workspace that dropped to Basic must stop running them.
  if (mode === "live" && cannotRun.has(database))
    return {
      validation: [
        {
          id: "plan",
          level: "error",
          message: "Running workflows is part of ORION Pro (or the Automation add-on)",
        },
      ] satisfies ValidationIssue[],
    };
  if (mode === "live" && automation.status !== "Active")
    return {
      validation: [
        {
          id: "inactive",
          level: "error",
          message: "Activate the automation before a live run",
        },
      ] satisfies ValidationIssue[],
    };

  const started = Date.now();
  const steps: AutomationRun["steps"] = [];
  const trigger = automation.nodes.find((node) => node.category === "trigger")!;
  let current: AutomationNode | undefined = trigger;
  const visited = new Set<string>();
  let runStatus: AutomationRunStatus = "Success";
  while (current && steps.length < 100) {
    if (visited.has(current.id)) {
      runStatus = "Failed";
      break;
    }
    visited.add(current.id);
    const stepStart = new Date().toISOString();
    let message =
      current.category === "trigger"
        ? "Trigger detected"
        : `${current.title} completed`;
    let status: AutomationRunStatus = "Success";
    if (current.type === "Condition")
      message = evaluateCondition(current, record)
        ? "Condition passed"
        : "Condition did not pass";
    if (current.type === "MCP Client" && mode === "test") {
      // Like email / WhatsApp / Slack: a test run never reaches the outside world.
      message = `MCP tool ${current.config.mcpTool} prepared (not called in test mode)`;
    } else if (current.type === "MCP Client") {
      try {
        const rendered = (current.config.mcpInput || "{}").replace(
          /\{\{\s*([^}]+)\s*\}\}/g,
          (_, key: string) => String(record[key.trim()] ?? ""),
        );
        const result = await callMcpTool({
          endpoint: current.config.mcpEndpoint!,
          credentialEnv: current.config.mcpCredentialEnv,
          tool: current.config.mcpTool!,
          arguments: JSON.parse(rendered),
          timeoutMs: current.config.mcpTimeoutMs,
        });
        message = `MCP tool ${current.config.mcpTool} completed${result ? " with a response" : ""}`;
      } catch (error) {
        status = "Failed";
        runStatus = "Failed";
        message =
          error instanceof Error ? error.message : "MCP tool call failed";
      }
    }
    if (current.type === "Wait / Delay") {
      status = "Waiting";
      message = mode === "test" ? "Wait step simulated" : "Wait step scheduled";
    }
    if (
      ["Send Email", "Send WhatsApp", "Send Slack Notification"].includes(
        current.type,
      )
    )
      message =
        mode === "test"
          ? `${current.title} prepared (not sent in test mode)`
          : `${current.title} queued`;
    steps.push({
      id: crypto.randomUUID(),
      nodeId: current.id,
      nodeTitle: current.title,
      status,
      startedAt: stepStart,
      durationMs: 18 + steps.length * 7,
      message,
    });
    const outgoing = automation.edges.filter(
      (edge) => edge.source === current!.id,
    );
    if (status === "Failed") {
      current = undefined;
      continue;
    }
    if (current.type === "Condition") {
      const passed = evaluateCondition(current, record);
      current = automation.nodes.find(
        (node) =>
          node.id ===
          (
            outgoing.find(
              (edge) => edge.label === (passed ? "TRUE" : "FALSE"),
            ) ?? outgoing[0]
          )?.target,
      );
    } else
      current = automation.nodes.find(
        (node) => node.id === outgoing[0]?.target,
      );
  }
  const finished = Date.now();
  const run: AutomationRun = {
    id: `RUN-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
    automationId: id,
    mode,
    status: runStatus,
    startedAt: new Date(started).toISOString(),
    finishedAt: new Date(finished).toISOString(),
    durationMs: Math.max(
      finished - started,
      steps.reduce((sum, step) => sum + step.durationMs, 0),
    ),
    triggerRecord: String(record.name ?? "John Smith — Acme Corporation"),
    steps,
  };
  database.runs.unshift(run);
  automation.lastRun = run.finishedAt;
  automation.totalRuns += 1;
  if (run.status === "Failed") automation.failedRuns += 1;
  automation.successRate = Number(
    (
      ((automation.totalRuns - automation.failedRuns) / automation.totalRuns) *
      100
    ).toFixed(1),
  );
  automation.tasksAutomated += steps.filter(
    (step) =>
      automation.nodes.find((node) => node.id === step.nodeId)?.type ===
      "Create Task",
  ).length;
  automation.hoursSaved = Number(
    (automation.hoursSaved + steps.length * 0.03).toFixed(1),
  );
  audit(
    database,
    id,
    mode === "test" ? "Workflow tested" : "Workflow executed",
  );
  await persist(database);
  return { run, validation: issues };
}

export async function listRuns(id: string) {
  const database = await readDatabase();
  return database.runs.filter((run) => run.automationId === id);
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
