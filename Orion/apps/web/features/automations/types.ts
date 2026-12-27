export type AutomationStatus = "Active" | "Paused" | "Draft" | "Error";
export type AutomationNodeCategory = "trigger" | "logic" | "action";
export type AutomationNodeState =
  "idle" | "running" | "success" | "waiting" | "failed";

export type ConditionRule = {
  id: string;
  field: string;
  operator: "equals" | "not_equals" | "greater_than" | "less_than" | "contains";
  value: string;
  join: "AND" | "OR";
};

export type AutomationNodeConfig = {
  description?: string;
  object?: string;
  conditions?: ConditionRule[];
  from?: string;
  to?: string;
  subject?: string;
  message?: string;
  template?: string;
  assignee?: string;
  taskTitle?: string;
  priority?: string;
  dueInDays?: number;
  hour?: number;
  status?: string;
  stage?: string;
  delayValue?: number;
  delayUnit?: "minutes" | "hours" | "days";
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  url?: string;
  headers?: string;
  /** Wait for Approval: how long the run waits for an answer before it is cancelled. */
  approvalHours?: number;
  /** What the run does when this step fails for good: stop (the default), or carry on. */
  onFail?: "stop" | "continue";
  body?: string;
  schedule?: string;
  /** Create GitHub Issue: its title; its text is `message`. */
  issueTitle?: string;
  /** Create GitHub Issue: the repository ("owner/name"); empty when only one is open. */
  repo?: string;
  /** Create GitHub Issue: "Task" or "Bug". */
  issueType?: "Task" | "Bug";
  /** Ask Your Data: what to find out from the company's data. */
  question?: string;
  /** Post to Dashboard: the card's title; its text is `message`. */
  cardTitle?: string;
  /** Post to Dashboard: who sees it ("Owners and Admins", "Managers and above", …). */
  audience?: string;
  /** Send Email: "mailbox" sends from the company's connected address; otherwise ORION's own. */
  sendFrom?: string;
  /** Mark Email: inbox, spam or dummy. */
  tag?: string;
  /** Draft Email Reply: what Nova's reply should do. */
  guidance?: string;
  integration?: string;
  mcpEndpoint?: string;
  mcpTransport?: "streamable-http";
  mcpCredentialEnv?: string;
  mcpTool?: string;
  mcpInput?: string;
  mcpTimeoutMs?: number;
  mcpTools?: Array<{
    name: string;
    description?: string;
    inputSchema?: Record<string, unknown>;
  }>;
};

export type AutomationNode = {
  id: string;
  type: string;
  category: AutomationNodeCategory;
  title: string;
  x: number;
  y: number;
  configured: boolean;
  state?: AutomationNodeState;
  config: AutomationNodeConfig;
};

export type AutomationEdge = {
  id: string;
  source: string;
  target: string;
  label?: "TRUE" | "FALSE" | string;
};

export type AutomationVersion = {
  id: string;
  version: number;
  createdAt: string;
  createdBy: string;
  note: string;
  snapshot: Pick<
    Automation,
    "name" | "description" | "nodes" | "edges" | "settings"
  >;
};

export type AutomationRunStatus =
  "Success" | "Running" | "Waiting" | "Failed" | "Cancelled";

export type AutomationStepRun = {
  id: string;
  nodeId: string;
  nodeTitle: string;
  status: AutomationRunStatus;
  startedAt: string;
  durationMs: number;
  message: string;
  /** Where to see what it made. */
  href?: string;
  /** Text it wrote or sent. */
  output?: string;
  branch?: "TRUE" | "FALSE";
  /** A Wait for Approval step that is waiting for its yes or no. */
  approval?: boolean;
  error?: string;
};

export type AutomationRun = {
  id: string;
  automationId: string;
  mode: "test" | "live";
  status: AutomationRunStatus;
  startedAt: string;
  finishedAt: string | null;
  resumesAt?: string | null;
  durationMs: number;
  triggerRecord: string;
  steps: AutomationStepRun[];
  error?: string;
};

export type AutomationSettings = {
  retryPolicy: "immediate" | "1-minute" | "5-minutes" | "1-hour";
  maxRetries: number;
  notifyOnFailure: boolean;
  notifyOnPause: boolean;
  executionPolicy: "finish-running" | "cancel-running";
  timeoutMs: number;
  concurrencyLimit: number;
  failureThreshold: number;
  auditRetentionDays: number;
  notifyOnSuccess: boolean;
  notifyOnRecovery: boolean;
};

export type Automation = {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  status: AutomationStatus;
  trigger: string;
  nodes: AutomationNode[];
  edges: AutomationEdge[];
  settings: AutomationSettings;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  activatedAt?: string;
  version: number;
  lastRun: string | null;
  successRate: number;
  totalRuns: number;
  failedRuns: number;
  tasksAutomated: number;
  hoursSaved: number;
  category: string;
  schedule?: string;
  integration?: string;
  versions: AutomationVersion[];
};

export type AutomationDatabase = {
  automations: Automation[];
  runs: AutomationRun[];
  audit: Array<{
    id: string;
    automationId: string;
    user: string;
    action: string;
    timestamp: string;
  }>;
};

export type ValidationIssue = {
  id: string;
  level: "error" | "warning" | "success";
  message: string;
  nodeId?: string;
};
