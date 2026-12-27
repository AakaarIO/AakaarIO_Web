import type { AutomationEdge, AutomationNode, AutomationNodeConfig } from "./types";

/**
 * What the engine can do (apps/crm_api/services/automation_steps.py), for drawing
 * the library and hints. The server decides; this only keeps the screen honest.
 */
export const library = {
  "Starts when": ["Lead Created", "Lead Updated", "Lead Status Changed", "Deal Created", "Deal Stage Changed", "Deal Won", "Deal Lost", "Contact Created", "Contact Updated", "Task Created", "Task Completed", "Pull Request Opened", "Pull Request Merged", "GitHub Issue Opened", "Commits Pushed", "Email Received", "Scheduled Trigger", "MCP Server Trigger"],
  Decide: ["Condition", "Filter", "Wait / Delay", "Wait for Approval", "Stop Workflow"],
  Do: ["Ask Your Data", "Post to Dashboard", "Create Task", "Create GitHub Issue", "Assign Lead", "Update Lead", "Change Deal Stage", "Create Calendar Event", "Send Email", "Mark Email", "Draft Email Reply", "Send Slack Notification", "AI / Nova Action", "HTTP Request"],
} as const;

export const stepHint: Record<string, string> = {
  "Scheduled Trigger": "Hourly, daily, weekly or monthly",
  "MCP Server Trigger": "Started by an AI tool outside ORION",
  Condition: "Split into Yes and No",
  Filter: "Continue only if it’s true",
  "Wait / Delay": "Minutes, hours or days",
  "Wait for Approval": "Goes on only when a person says yes",
  "Stop Workflow": "End here",
  "Send Slack Notification": "Post to a channel",
  "AI / Nova Action": "Nova writes text for later steps",
  "Ask Your Data": "Nova answers from your company’s data",
  "Post to Dashboard": "Show the result on the dashboard",
  "HTTP Request": "Send to another system",
  "Pull Request Opened": "Someone opens a pull request on GitHub",
  "Pull Request Merged": "A pull request is merged on GitHub",
  "GitHub Issue Opened": "Someone opens an issue on GitHub",
  "Commits Pushed": "New commits reach a branch on GitHub",
  "Create GitHub Issue": "Open an issue, kept in step with a task",
  "Email Received": "A new email arrives in the company inbox",
  "Mark Email": "Set it aside as spam or dummy, or keep it",
  "Draft Email Reply": "A reply that waits for someone to send it",
};
/** Steps that change records or reach outside ORION (automation_steps.CHANGES). Someone
 *  given only their own automations needs "Use steps that change things" for these. */
export const CHANGE_STEPS = ["Create Task", "Assign Lead", "Update Lead", "Change Deal Stage", "Create Calendar Event", "Send Email", "Send Slack Notification", "HTTP Request", "Create GitHub Issue", "Mark Email"];
/** Steps that only work on an email, so only after "Email Received". */
export const EMAIL_STEPS = ["Mark Email", "Draft Email Reply"];
/** Triggers that come from GitHub: they need it connected, with repositories chosen. */
export const GITHUB_TRIGGERS = ["Pull Request Opened", "Pull Request Merged", "GitHub Issue Opened", "Commits Pushed"];

export const categoryOf = (type: string): AutomationNode["category"] =>
  (library["Starts when"] as readonly string[]).includes(type) ? "trigger" : (library.Decide as readonly string[]).includes(type) ? "logic" : "action";
export const isSupported = (type: string) => Object.values(library).some((items) => (items as readonly string[]).includes(type));

const FIELDS: Record<string, string[]> = {
  lead: ["Lead Name", "Lead Email", "Lead Score", "Lead Source", "Lead Status", "Lead Company", "Lead First Name", "Lead Phone"],
  deal: ["Deal Name", "Deal Amount", "Deal Stage", "Deal Company", "Deal Status", "Deal Contact", "Deal Email"],
  contact: ["Contact Name", "Contact Email", "Contact Company", "Contact Title", "Contact Phone"],
  task: ["Task Title", "Task Priority", "Task Stage", "Task Kind", "Task Due"],
  pull: ["Pull Number", "Pull Title", "Pull Author", "Pull Branch", "Pull Base", "Pull State", "Pull Url", "Github Repo", "Task Title"],
  issue: ["Issue Number", "Issue Title", "Issue Author", "Issue Labels", "Issue State", "Issue Url", "Github Repo"],
  commit: ["Commit Title", "Commit Message", "Commit Author", "Commit Branch", "Commit Sha", "Commit Url", "Github Repo", "Task Title"],
  email: ["Email From", "Email Name", "Email Domain", "Email Subject", "Email Body", "Email Tag", "Email Words"],
};
const GITHUB_RECORD: Record<string, string> = { "Pull Request Opened": "pull", "Pull Request Merged": "pull", "GitHub Issue Opened": "issue", "Commits Pushed": "commit", "Email Received": "email" };
/** The kind of record a trigger is about; "" for schedules and MCP. */
export const recordOf = (trigger: string) => GITHUB_RECORD[trigger] ?? ["lead", "deal", "contact", "task"].find((k) => trigger.toLowerCase().startsWith(k)) ?? "";
export const conditionFields = (trigger: string) => FIELDS[recordOf(trigger)] ?? [];

const NEEDS: Record<string, (keyof AutomationNodeConfig)[]> = {
  "Scheduled Trigger": ["schedule"], "MCP Server Trigger": ["mcpTool"], "Wait / Delay": ["delayValue", "delayUnit"],
  "Create Task": ["taskTitle"], "Assign Lead": ["assignee"], "Update Lead": ["status"], "Change Deal Stage": ["stage"],
  "Create Calendar Event": ["subject"], "Send Email": ["to", "subject", "message"], "Send Slack Notification": ["url", "message"],
  "AI / Nova Action": ["message"], "HTTP Request": ["url"],
  "Ask Your Data": ["question"], "Post to Dashboard": ["cardTitle", "message"], "Create GitHub Issue": ["issueTitle"],
  "Mark Email": ["tag"],
};
export function isReady(type: string, config: AutomationNodeConfig) {
  if (type === "Condition" || type === "Filter") return Boolean(config.conditions?.length && config.conditions.every((c) => c.field.trim()));
  return (NEEDS[type] ?? []).every((key) => String(config[key] ?? "").trim() !== "");
}

export function starting(type: string): AutomationNodeConfig {
  if (type === "Create Task") return { priority: "Medium", dueInDays: 1 };
  if (type === "HTTP Request") return { method: "POST" };
  if (type === "Create GitHub Issue") return { issueType: "Task", priority: "Medium" };
  if (type === "Wait / Delay") return { delayValue: 1, delayUnit: "days" };
  if (type === "Wait for Approval") return { approvalHours: 72 };
  if (type === "Send Email") return { to: "{{lead.email}}" };
  if (type === "Create Calendar Event") return { dueInDays: 1, hour: 10 };
  if (type === "Mark Email") return { tag: "spam" };
  if (type === "Post to Dashboard") return { cardTitle: "Report for {{today}}", message: "{{data.answer}}", audience: "Owners and Admins" };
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
    case "Wait for Approval": return `${c.assignee || "An Admin or Owner"} decides`;
    case "Wait / Delay": return c.delayValue ? `${c.delayValue} ${c.delayUnit}` : "Choose how long";
    case "Create Task": return c.taskTitle || "Add a title";
    case "Create GitHub Issue": return c.issueTitle ? `${c.issueTitle}${c.repo ? ` · ${c.repo}` : ""}` : "Add a title";
    case "Assign Lead": return c.assignee ? `To ${c.assignee}` : "Choose a person";
    case "Update Lead": return c.status ? `Status: ${c.status.charAt(0)}${c.status.slice(1).toLowerCase()}` : "Choose a status";
    case "Change Deal Stage": return c.stage ? `To ${c.stage}` : "Choose a stage";
    case "Create Calendar Event": case "Send Email": return c.subject || "Add a subject";
    case "Send Slack Notification": return !c.url ? "Add the channel’s address" : c.message || "Add a message";
    case "AI / Nova Action": return c.message || "Say what to write";
    case "Ask Your Data": return c.question || "Ask a question";
    case "Post to Dashboard": return c.cardTitle ? `${c.cardTitle} · ${c.audience ?? "Owners and Admins"}` : "Add a title";
    case "HTTP Request": return c.url || "Add an address";
    case "Mark Email": return c.tag ? `As ${c.tag === "inbox" ? "a real email" : c.tag}` : "Choose what to mark it as";
    case "Draft Email Reply": return c.message ? "Your text, sent after a person approves" : "Nova writes it; a person approves";
    default: return isSupported(node.type) ? (stepHint[node.type] ?? "Starts by itself") : "Not available yet";
  }
}

export const draws = (edges: AutomationEdge[], from: string) => edges.filter((e) => e.source === from).length;

// ── schedules ───────────────────────────────────────────────────────────────
/** A schedule as the picker edits it. The engine reads the text (scheduleText). */
export type ScheduleParts = {
  every: "15 minutes" | "30 minutes" | "hours" | "day" | "weekday" | "days" | "month";
  /** For "hours": how many. */
  hours: number;
  /** "HH:MM", 24-hour. */
  time: string;
  /** For "days": 0 Monday … 6 Sunday. */
  days: number[];
  /** For "month": 1 to 28. */
  date: number;
};
export const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
const DEFAULT_SCHEDULE: ScheduleParts = { every: "day", hours: 2, time: "09:00", days: [0], date: 1 };

/** "09:00" → "9:00 AM": how the ready-made schedules write it. */
function clock(time: string) {
  const [h, m] = time.split(":").map(Number);
  return `${(h % 12) || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}
function unclock(text: string) {
  const m = /^(\d{1,2}):(\d{2})\s*([ap])?\.?m?\.?$/i.exec(text.trim());
  if (!m) return null;
  let h = Number(m[1]);
  if (m[3]) h = (h % 12) + (m[3].toLowerCase() === "p" ? 12 : 0);
  return h < 24 && Number(m[2]) < 60 ? `${String(h).padStart(2, "0")}:${m[2]}` : null;
}

export function scheduleText(p: ScheduleParts): string {
  const at = clock(p.time || "09:00");
  switch (p.every) {
    case "15 minutes": case "30 minutes": return `Every ${p.every}`;
    case "hours": return p.hours === 1 ? "Every hour" : `Every ${p.hours} hours`;
    case "weekday": return `Every weekday at ${at}`;
    case "days": {
      const days = [...new Set(p.days)].sort((a, b) => a - b);
      const names = days.length === 1 ? [DAY_NAMES[days[0]]] : days.map((d) => DAY_NAMES[d].slice(0, 3));
      return `Every ${names.join(", ") || "Monday"} at ${at}`;
    }
    case "month": return p.date === 1 ? `First day of every month at ${at}` : `Every month on day ${p.date} at ${at}`;
    default: return `Every day at ${at}`;
  }
}

/** Reads a schedule back into the picker. Anything it doesn't know starts as every day at 9. */
export function scheduleParts(text?: string): ScheduleParts {
  const s = (text ?? "").replace(/\s+/g, " ").trim();
  const minutes = /^Every (15|30) minutes$/i.exec(s);
  if (minutes) return { ...DEFAULT_SCHEDULE, every: `${minutes[1]} minutes` as ScheduleParts["every"] };
  if (/^Every hour$/i.test(s)) return { ...DEFAULT_SCHEDULE, every: "hours", hours: 1 };
  const hours = /^Every (\d{1,2}) hours$/i.exec(s);
  if (hours) return { ...DEFAULT_SCHEDULE, every: "hours", hours: Number(hours[1]) };
  const split = s.lastIndexOf(" at ");
  const time = split > 0 ? unclock(s.slice(split + 4)) : null;
  if (!time) return DEFAULT_SCHEDULE;
  const head = s.slice(0, split).toLowerCase();
  if (head === "every day") return { ...DEFAULT_SCHEDULE, time };
  if (head === "every weekday") return { ...DEFAULT_SCHEDULE, every: "weekday", time };
  if (head === "first day of every month") return { ...DEFAULT_SCHEDULE, every: "month", date: 1, time };
  const date = /^every month on day (\d{1,2})$/.exec(head);
  if (date) return { ...DEFAULT_SCHEDULE, every: "month", date: Number(date[1]), time };
  if (head.startsWith("every ")) {
    const days = head.slice(6).split(/\s*(?:,|\band\b)\s*/).map((w) => DAY_NAMES.findIndex((d) => w.length >= 3 && d.toLowerCase().startsWith(w)));
    if (days.length && days.every((d) => d >= 0)) return { ...DEFAULT_SCHEDULE, every: "days", days, time };
  }
  return DEFAULT_SCHEDULE;
}
