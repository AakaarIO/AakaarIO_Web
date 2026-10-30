import type {
  Automation,
  AutomationNode,
  AutomationNodeConfig,
  AutomationSettings,
} from "./types";

export const defaultAutomationSettings: AutomationSettings = {
  retryPolicy: "5-minutes",
  maxRetries: 3,
  notifyOnFailure: true,
  notifyOnPause: true,
  executionPolicy: "finish-running",
  timeoutMs: 30000,
  concurrencyLimit: 5,
  failureThreshold: 3,
  auditRetentionDays: 90,
  notifyOnSuccess: false,
  notifyOnRecovery: true,
  manualApproval: false,
};

export const nodeCatalog = {
  Triggers: [
    "Lead Created",
    "Lead Updated",
    "Lead Status Changed",
    "Deal Created",
    "Deal Stage Changed",
    "Deal Won",
    "Deal Lost",
    "Contact Created",
    "Contact Updated",
    "Task Created",
    "Task Completed",
    "Task Overdue",
    "Call Completed",
    "Meeting Completed",
    "Email Opened",
    "Form Submitted",
    "Scheduled Trigger",
    "Webhook Received",
    "MCP Server Trigger",
  ],
  Logic: [
    "Condition",
    "Branch",
    "Switch",
    "Filter",
    "Wait / Delay",
    "Loop",
    "Stop Workflow",
  ],
  "MCP Connectors": [
    "Gmail MCP",
    "Google Drive MCP",
    "Slack MCP",
    "Notion MCP",
    "GitHub MCP",
    "HubSpot MCP",
  ],
  Actions: [
    "Send Email",
    "Send WhatsApp",
    "Create Task",
    "Update Lead",
    "Update Contact",
    "Update Deal",
    "Assign Lead",
    "Assign Deal",
    "Add Tag",
    "Remove Tag",
    "Change Deal Stage",
    "Create Deal",
    "Create Calendar Event",
    "Send Notification",
    "Send Slack Notification",
    "Webhook",
    "HTTP Request",
    "Generate Document",
    "AI / Nova Action",
    "MCP Client",
  ],
} as const;

const mcpConnectorPresets: Record<string, AutomationNodeConfig> = {
  "Gmail MCP": {
    integration: "Gmail",
    description:
      "Search messages, prepare drafts, and organize CRM email workflows",
    mcpCredentialEnv: "GMAIL_MCP_TOKEN",
    mcpTransport: "streamable-http",
    mcpInput: "{}",
    mcpTimeoutMs: 30000,
  },
  "Google Drive MCP": {
    integration: "Google Drive",
    description: "Find CRM files and work with shared sales documents",
    mcpCredentialEnv: "GOOGLE_DRIVE_MCP_TOKEN",
    mcpTransport: "streamable-http",
    mcpInput: "{}",
    mcpTimeoutMs: 30000,
  },
  "Slack MCP": {
    integration: "Slack",
    description: "Search conversations and coordinate CRM notifications",
    mcpCredentialEnv: "SLACK_MCP_TOKEN",
    mcpTransport: "streamable-http",
    mcpInput: "{}",
    mcpTimeoutMs: 30000,
  },
  "Notion MCP": {
    integration: "Notion",
    description: "Query workspace knowledge and update structured CRM pages",
    mcpCredentialEnv: "NOTION_MCP_TOKEN",
    mcpTransport: "streamable-http",
    mcpInput: "{}",
    mcpTimeoutMs: 30000,
  },
  "GitHub MCP": {
    integration: "GitHub",
    description:
      "Connect customer requests with repositories, issues, and releases",
    mcpCredentialEnv: "GITHUB_MCP_TOKEN",
    mcpTransport: "streamable-http",
    mcpInput: "{}",
    mcpTimeoutMs: 30000,
  },
  "HubSpot MCP": {
    integration: "HubSpot",
    description:
      "Synchronize CRM records through a connected HubSpot MCP server",
    mcpCredentialEnv: "HUBSPOT_MCP_TOKEN",
    mcpTransport: "streamable-http",
    mcpInput: "{}",
    mcpTimeoutMs: 30000,
  },
};

export function nodePresetFor(title: string) {
  const preset = mcpConnectorPresets[title];
  return preset
    ? { type: "MCP Client", config: { ...preset } }
    : { type: title, config: { description: "" } };
}

export function categoryForNode(title: string): AutomationNode["category"] {
  if ((nodeCatalog.Triggers as readonly string[]).includes(title))
    return "trigger";
  if ((nodeCatalog.Logic as readonly string[]).includes(title)) return "logic";
  return "action";
}

export const automationTemplates = [
  "Welcome New Lead",
  "Lead Follow-up",
  "Deal Won Notification",
  "Deal Stage Alert",
  "Inactive Lead Reminder",
  "Meeting Follow-up",
  "Task Escalation",
  "Customer Onboarding",
  "Monthly Sales Report",
  "Renewal Reminder",
] as const;

const now = "2026-08-25T10:42:00.000Z";

function highValueNodes(): AutomationNode[] {
  return [
    {
      id: "n-trigger",
      type: "Lead Created",
      category: "trigger",
      title: "Lead Created",
      x: 80,
      y: 210,
      configured: true,
      config: { object: "Lead", description: "When a new lead is added" },
    },
    {
      id: "n-score",
      type: "Condition",
      category: "logic",
      title: "Lead Score > 70",
      x: 360,
      y: 210,
      configured: true,
      config: {
        description: "Qualify high-value leads",
        conditions: [
          {
            id: "rule-score",
            field: "Lead Score",
            operator: "greater_than",
            value: "70",
            join: "AND",
          },
        ],
      },
    },
    {
      id: "n-assign",
      type: "Assign Lead",
      category: "action",
      title: "Assign to Sarah",
      x: 640,
      y: 100,
      configured: true,
      config: {
        assignee: "Sarah Johnson",
        description: "Route to senior sales owner",
      },
    },
    {
      id: "n-email",
      type: "Send Email",
      category: "action",
      title: "Send Welcome Email",
      x: 920,
      y: 100,
      configured: true,
      config: {
        from: "Alex Morgan",
        to: "{{lead.email}}",
        subject: "Welcome {{lead.first_name}}",
        message: "Hi {{lead.first_name}},\nThanks for connecting with Orion.",
      },
    },
    {
      id: "n-wait",
      type: "Wait / Delay",
      category: "logic",
      title: "Wait 2 Days",
      x: 1200,
      y: 100,
      configured: true,
      config: {
        delayValue: 2,
        delayUnit: "days",
        description: "Allow time for a reply",
      },
    },
    {
      id: "n-reply",
      type: "Condition",
      category: "logic",
      title: "Email Reply = No",
      x: 1480,
      y: 100,
      configured: true,
      config: {
        conditions: [
          {
            id: "rule-reply",
            field: "Email Reply",
            operator: "equals",
            value: "No",
            join: "AND",
          },
        ],
      },
    },
    {
      id: "n-task",
      type: "Create Task",
      category: "action",
      title: "Create Follow-up Task",
      x: 1760,
      y: 40,
      configured: true,
      config: {
        taskTitle: "Follow up with {{lead.first_name}}",
        assignee: "Lead Owner",
        priority: "High",
        delayValue: 0,
        delayUnit: "days",
      },
    },
    {
      id: "n-end",
      type: "Stop Workflow",
      category: "logic",
      title: "End Workflow",
      x: 1760,
      y: 220,
      configured: true,
      config: { description: "Lead already replied" },
    },
    {
      id: "n-unqualified-end",
      type: "Stop Workflow",
      category: "logic",
      title: "End — Not Qualified",
      x: 640,
      y: 300,
      configured: true,
      config: {
        description: "Lead score is below the qualification threshold",
      },
    },
  ];
}

export function createSeedAutomation(id = "high-value-lead"): Automation {
  const nodes = highValueNodes();
  return {
    id,
    workspaceId: "orion-solutions",
    name: "High Value Lead Follow-up",
    description:
      "Qualify, welcome, and follow up with high-value website leads.",
    status: "Active",
    trigger: "Lead Created",
    nodes,
    edges: [
      { id: "e1", source: "n-trigger", target: "n-score" },
      { id: "e2", source: "n-score", target: "n-assign", label: "TRUE" },
      {
        id: "e-score-false",
        source: "n-score",
        target: "n-unqualified-end",
        label: "FALSE",
      },
      { id: "e3", source: "n-assign", target: "n-email" },
      { id: "e4", source: "n-email", target: "n-wait" },
      { id: "e5", source: "n-wait", target: "n-reply" },
      { id: "e6", source: "n-reply", target: "n-task", label: "TRUE" },
      { id: "e7", source: "n-reply", target: "n-end", label: "FALSE" },
    ],
    settings: defaultAutomationSettings,
    createdBy: "Alex Morgan",
    createdAt: now,
    updatedAt: now,
    version: 4,
    lastRun: now,
    successRate: 99.2,
    totalRuns: 482,
    failedRuns: 4,
    tasksAutomated: 338,
    hoursSaved: 76,
    category: "Lead Management",
    versions: [],
  };
}
