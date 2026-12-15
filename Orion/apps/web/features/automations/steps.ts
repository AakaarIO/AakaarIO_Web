import type { AutomationEdge, AutomationNode, AutomationNodeConfig } from "./types";

/**
 * What the engine can do (apps/crm_api/services/automation_steps.py), for drawing
 * the library and hints. The server decides; this only keeps the screen honest.
 */
export const library = {
  "Starts when": ["Lead Created", "Lead Updated", "Lead Status Changed", "Deal Created", "Deal Stage Changed", "Deal Won", "Deal Lost", "Contact Created", "Contact Updated", "Task Created", "Task Completed", "Scheduled Trigger", "MCP Server Trigger"],
  Decide: ["Condition", "Filter", "Wait / Delay", "Stop Workflow"],
  Do: ["Create Task", "Assign Lead", "Update Lead", "Change Deal Stage", "Create Calendar Event", "Send Email", "Send Slack Notification", "AI / Nova Action", "HTTP Request"],
} as const;

export const stepHint: Record<string, string> = {
  "Scheduled Trigger": "Hourly, daily, weekly or monthly",
  "MCP Server Trigger": "Started by an AI tool outside ORION",
  Condition: "Split into Yes and No",
  Filter: "Continue only if it’s true",
  "Wait / Delay": "Minutes, hours or days",
  "Stop Workflow": "End here",
  "Send Slack Notification": "Post to a channel",
  "AI / Nova Action": "Nova writes text for later steps",
  "HTTP Request": "Send to another system",
};

export const categoryOf = (type: string): AutomationNode["category"] =>
  (library["Starts when"] as readonly string[]).includes(type) ? "trigger" : (library.Decide as readonly string[]).includes(type) ? "logic" : "action";
export const isSupported = (type: string) => Object.values(library).some((items) => (items as readonly string[]).includes(type));

const FIELDS: Record<string, string[]> = {
  lead: ["Lead Name", "Lead Email", "Lead Score", "Lead Source", "Lead Status", "Lead Company", "Lead First Name", "Lead Phone"],
  deal: ["Deal Name", "Deal Amount", "Deal Stage", "Deal Company", "Deal Status", "Deal Contact", "Deal Email"],
  contact: ["Contact Name", "Contact Email", "Contact Company", "Contact Title", "Contact Phone"],
  task: ["Task Title", "Task Priority", "Task Stage", "Task Kind", "Task Due"],
};
/** The kind of record a trigger is about; "" for schedules and MCP. */
export const recordOf = (trigger: string) => ["lead", "deal", "contact", "task"].find((k) => trigger.toLowerCase().startsWith(k)) ?? "";
export const conditionFields = (trigger: string) => FIELDS[recordOf(trigger)] ?? [];

const NEEDS: Record<string, (keyof AutomationNodeConfig)[]> = {
  "Scheduled Trigger": ["schedule"], "MCP Server Trigger": ["mcpTool"], "Wait / Delay": ["delayValue", "delayUnit"],
  "Create Task": ["taskTitle"], "Assign Lead": ["assignee"], "Update Lead": ["status"], "Change Deal Stage": ["stage"],
  "Create Calendar Event": ["subject"], "Send Email": ["to", "subject", "message"], "Send Slack Notification": ["url", "message"],
  "AI / Nova Action": ["message"], "HTTP Request": ["url"],
};
export function isReady(type: string, config: AutomationNodeConfig) {
  if (type === "Condition" || type === "Filter") return Boolean(config.conditions?.length && config.conditions.every((c) => c.field.trim()));
  return (NEEDS[type] ?? []).every((key) => String(config[key] ?? "").trim() !== "");
}

export function starting(type: string): AutomationNodeConfig {
  if (type === "Create Task") return { priority: "Medium", dueInDays: 1 };
  if (type === "HTTP Request") return { method: "POST" };
  if (type === "Wait / Delay") return { delayValue: 1, delayUnit: "days" };
  if (type === "Send Email") return { to: "{{lead.email}}" };
  if (type === "Create Calendar Event") return { dueInDays: 1, hour: 10 };
  return {};
}

/** One line under a step's name: what it will do. */
export function summary(node: AutomationNode) {
  const c = node.config;
  const rule = c.conditions?.[0];
  const words = { equals: "is", not_equals: "is not", greater_than: "is more than", less_than: "is less than", contains: "contains" };
  switch (node.type) {
    case "Scheduled Trigger": return c.schedule ?? "Choose when it runs";
    case "Condition": case "Filter": return rule ? `${rule.field} ${words[rule.operator]} ${rule.value || "empty"}${c.conditions!.length > 1 ? ` +${c.conditions!.length - 1}` : ""}` : "Add a condition";
    case "Wait / Delay": return c.delayValue ? `${c.delayValue} ${c.delayUnit}` : "Choose how long";
    case "Create Task": return c.taskTitle || "Add a title";
    case "Assign Lead": return c.assignee ? `To ${c.assignee}` : "Choose a person";
    case "Update Lead": return c.status ? `Status: ${c.status.charAt(0)}${c.status.slice(1).toLowerCase()}` : "Choose a status";
    case "Change Deal Stage": return c.stage ? `To ${c.stage}` : "Choose a stage";
    case "Create Calendar Event": case "Send Email": return c.subject || "Add a subject";
    case "Send Slack Notification": return !c.url ? "Add the channel’s address" : c.message || "Add a message";
    case "AI / Nova Action": return c.message || "Say what to write";
    case "HTTP Request": return c.url || "Add an address";
    default: return isSupported(node.type) ? (stepHint[node.type] ?? "Starts by itself") : "Not available yet";
  }
}

export const draws = (edges: AutomationEdge[], from: string) => edges.filter((e) => e.source === from).length;
