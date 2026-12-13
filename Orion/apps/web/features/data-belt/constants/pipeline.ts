import {
  Activity,
  BarChart3,
  Bell,
  Boxes,
  Braces,
  Clock,
  Database,
  FileCode2,
  Files,
  Filter,
  GitBranch,
  GitMerge,
  Globe,
  Layers,
  MousePointerClick,
  Plug,
  Radio,
  ShieldCheck,
  Sparkles,
  Split,
  StickyNote,
  Table2,
  Warehouse,
  Webhook,
  Workflow,
  Zap,
  type LucideIcon,
} from "lucide-react";

/**
 * A single pipeline's authoring surface.
 *
 * What lives here is the *catalog* — the node types you can add, the colours
 * and marks each category uses, and the geometry the canvas lays out with.
 * None of it is data: pipelines, their graphs and their runs all come from
 * the Data Belt API (see `features/data-belt/api.ts`), and every edit is
 * persisted through it.
 */

/* ── categories ──────────────────────────────────────────────────────────── */

/**
 * The six stages of the belt, plus a catch-all for schedule/trigger/note
 * nodes that do not belong to a data stage. Every node's colour, its column on
 * the canvas, and its group in the list view all derive from this one field —
 * one source of truth instead of three coordinated ones.
 */
export type NodeCategory =
  | "source"
  | "ingestion"
  | "transform"
  | "quality"
  | "storage"
  | "consumption"
  | "utility";

export const categoryOrder: NodeCategory[] = [
  "source",
  "ingestion",
  "transform",
  "quality",
  "storage",
  "consumption",
  "utility",
];

export const categoryMeta: Record<NodeCategory, { label: string; tone: string }> = {
  source: { label: "Source", tone: "#3b82f6" },
  ingestion: { label: "Ingestion", tone: "#22d3ee" },
  transform: { label: "Transform", tone: "#a78bfa" },
  quality: { label: "Data Quality", tone: "#22c55e" },
  storage: { label: "Storage", tone: "#f59e0b" },
  consumption: { label: "Consumption", tone: "#60a5fa" },
  utility: { label: "Utility", tone: "#94a3b8" },
};

/* ── palette ─────────────────────────────────────────────────────────────── */

export interface PaletteItem {
  id: string;
  label: string;
  icon: LucideIcon;
  category: NodeCategory;
  /** Per-item icon-chip accent — varies within a category so the palette reads as a colourful catalog rather than one flat block per group. */
  tone: string;
}

export interface PaletteGroup {
  id: string;
  label: string;
  items: PaletteItem[];
}

export const paletteGroups: PaletteGroup[] = [
  {
    id: "sources",
    label: "Sources",
    items: [
      { id: "database", label: "Database", icon: Database, category: "source", tone: "#3b82f6" },
      { id: "api", label: "API", icon: Globe, category: "source", tone: "#22c55e" },
      { id: "streaming", label: "Streaming", icon: Radio, category: "source", tone: "#06b6d4" },
      { id: "file", label: "File / S3", icon: Files, category: "source", tone: "#ec4899" },
      { id: "cdc", label: "CDC", icon: Activity, category: "source", tone: "#f97316" },
    ],
  },
  {
    id: "transform",
    label: "Transformations",
    items: [
      { id: "sql", label: "SQL", icon: Table2, category: "transform", tone: "#ec4899" },
      { id: "python", label: "Python", icon: FileCode2, category: "transform", tone: "#3b82f6" },
      { id: "dbt", label: "dbt", icon: Braces, category: "transform", tone: "#ef4444" },
      { id: "spark", label: "Spark", icon: Workflow, category: "transform", tone: "#f97316" },
      { id: "join", label: "Join", icon: GitMerge, category: "transform", tone: "#a78bfa" },
      { id: "union", label: "Union", icon: Split, category: "transform", tone: "#14b8a6" },
    ],
  },
  {
    id: "quality",
    label: "Data Quality",
    items: [
      { id: "schema-check", label: "Schema Check", icon: Layers, category: "quality", tone: "#22c55e" },
      { id: "data-quality", label: "Data Quality", icon: ShieldCheck, category: "quality", tone: "#14b8a6" },
      { id: "expectations", label: "Great Expectations", icon: Boxes, category: "quality", tone: "#f97316" },
    ],
  },
  {
    id: "destinations",
    label: "Destinations",
    items: [
      { id: "warehouse", label: "Warehouse", icon: Warehouse, category: "storage", tone: "#3b82f6" },
      { id: "lakehouse", label: "Lakehouse", icon: Boxes, category: "storage", tone: "#f97316" },
      { id: "dest-api", label: "API", icon: Plug, category: "consumption", tone: "#ec4899" },
      { id: "notification", label: "Notification", icon: Bell, category: "consumption", tone: "#eab308" },
    ],
  },
  {
    id: "logic",
    label: "Logic",
    items: [
      { id: "condition", label: "Condition", icon: Filter, category: "utility", tone: "#22c55e" },
      { id: "wait", label: "Wait / Delay", icon: Clock, category: "utility", tone: "#3b82f6" },
      { id: "branch", label: "Branch", icon: GitBranch, category: "utility", tone: "#a78bfa" },
      { id: "merge", label: "Merge", icon: GitMerge, category: "utility", tone: "#ec4899" },
      { id: "webhook", label: "Webhook", icon: Webhook, category: "utility", tone: "#14b8a6" },
    ],
  },
  {
    id: "utilities",
    label: "Utilities",
    items: [
      { id: "schedule", label: "Schedule", icon: Clock, category: "utility", tone: "#3b82f6" },
      { id: "trigger", label: "Trigger", icon: Zap, category: "utility", tone: "#eab308" },
      { id: "note", label: "Note", icon: StickyNote, category: "utility", tone: "#94a3b8" },
    ],
  },
];

/* ── canvas nodes ────────────────────────────────────────────────────────── */

export type NodeState =
  | "connected"
  | "streaming"
  | "completed"
  | "passed"
  | "unchecked"
  | "failed"
  | "active"
  | "running"
  | "idle";

export const nodeStateMeta: Record<
  NodeState,
  { label: string; dotClass: string; textClass: string }
> = {
  connected: { label: "Connected", dotClass: "bg-success", textClass: "text-success" },
  streaming: { label: "Streaming", dotClass: "bg-info", textClass: "text-info" },
  completed: { label: "Completed", dotClass: "bg-success", textClass: "text-success" },
  passed: { label: "Passed", dotClass: "bg-success", textClass: "text-success" },
  unchecked: { label: "Nothing checked", dotClass: "bg-warning", textClass: "text-warning" },
  failed: { label: "Failed", dotClass: "bg-destructive", textClass: "text-destructive" },
  active: { label: "Active", dotClass: "bg-success", textClass: "text-success" },
  running: { label: "Running", dotClass: "bg-info", textClass: "text-info" },
  idle: { label: "Idle", dotClass: "bg-muted-foreground", textClass: "text-muted-foreground" },
};

export interface CanvasNode {
  /** The pipeline-unique key the API stores this node under. */
  id: string;
  label: string;
  subtitle: string;
  category: NodeCategory;
  /** Which palette item (or built-in step) this is — what picks the icon
   * after a reload, since the API stores a name and not a component. */
  nodeType: string;
  state: NodeState;
  /** e.g. "12.4M rows · 2m 18s" — shown as a single status line under the subtitle. */
  statusLine?: string;
  icon: LucideIcon;
}

/** Fallback mark per category, for a node whose type is not a palette item. */
const categoryFallbackIcon: Record<NodeCategory, LucideIcon> = {
  source: Database,
  ingestion: Radio,
  transform: Workflow,
  quality: ShieldCheck,
  storage: Warehouse,
  consumption: Plug,
  utility: StickyNote,
};

/** Marks for the executor's own node types, which are not palette items. */
const builtInNodeIcons: Record<string, LucideIcon> = {
  source: Database,
  transform: Workflow,
  quality_check: ShieldCheck,
  warehouse_load: Warehouse,
  custom: StickyNote,
};

/**
 * The icon a node renders with.
 *
 * Resolved from a *name* rather than stored as a component, because the API
 * round-trips `config.ui.paletteItem` as a string — a React component cannot
 * survive JSON.
 */
export function iconForNodeType(nodeType: string, category: NodeCategory): LucideIcon {
  const builtIn = builtInNodeIcons[nodeType.toLowerCase()];
  if (builtIn) return builtIn;
  for (const group of paletteGroups) {
    const item = group.items.find((candidate) => candidate.id === nodeType);
    if (item) return item.icon;
  }
  return categoryFallbackIcon[category];
}

/**
 * Column geometry for the canvas. Cards vary in size by category (a source
 * card is shorter than a stage card with a status line), so each category
 * carries its own card size — columns are built from whichever categories
 * actually have a node in them, packed left to right, so an empty category
 * never leaves a gap.
 */
export const CANVAS_LAYOUT: Record<
  NodeCategory,
  { width: number; height: number; gap: number }
> = {
  source: { width: 150, height: 62, gap: 12 },
  ingestion: { width: 152, height: 78, gap: 16 },
  transform: { width: 152, height: 78, gap: 16 },
  quality: { width: 152, height: 78, gap: 16 },
  storage: { width: 152, height: 78, gap: 26 },
  consumption: { width: 144, height: 56, gap: 12 },
  utility: { width: 132, height: 46, gap: 10 },
};
export const CANVAS_COLUMN_PITCH = 196;
export const CANVAS_AXIS_Y = 172;
export const CANVAS_HEIGHT = 344;

/* ── node inspector ──────────────────────────────────────────────────────── */

export interface NodeConfig {
  nodeId: string;
  name: string;
  type: string;
  project: string;
  models: string[];
  runCommand: string;
  environment: string;
  description: string;
}

export const nodeConfigs: Record<string, NodeConfig> = {
  transform: {
    nodeId: "transform",
    name: "Transform",
    type: "dbt",
    project: "customer_360",
    models: ["stg_customers", "stg_orders", "fct_customer_360"],
    runCommand: "dbt run --models customer_360",
    environment: "Production",
    description: "Transform data using dbt models",
  },
  ingestion: {
    nodeId: "ingestion",
    name: "Ingestion",
    type: "Batch + CDC",
    project: "customer_360",
    models: ["crm_prod", "billing_events", "user_events", "raw_files", "orders_db"],
    runCommand: "orion ingest --pipeline customer_360",
    environment: "Production",
    description: "Load five registered sources into the landing zone",
  },
  quality: {
    nodeId: "quality",
    name: "Data Quality",
    type: "Great Expectations",
    project: "customer_360",
    models: ["not_null", "unique_key", "accepted_values"],
    runCommand: "orion test --suite customer_360",
    environment: "Production",
    description: "Run 13 expectations before anything is published",
  },
};

export const typeOptions = [
  "dbt",
  "SQL",
  "Python",
  "Batch + CDC",
  "Great Expectations",
];
export const environmentOptions = ["Production", "Staging", "Development"];
export const availableModels = [
  "stg_customers",
  "stg_orders",
  "stg_payments",
  "fct_customer_360",
  "dim_customer",
  "dim_product",
  "fct_orders",
  "mart_revenue",
];

/* ── run history ─────────────────────────────────────────────────────────── */

export type PipelineRunStatus = "success" | "failed" | "running";

export interface PipelineRunRow {
  id: string;
  status: PipelineRunStatus;
  startedAt: string;
  duration: string;
  records: string;
  triggeredBy: string;
}

/* ── logs ────────────────────────────────────────────────────────────────── */

export type LogLevel = "info" | "warn" | "error";

export interface LogEntry {
  id: string;
  time: string;
  level: LogLevel;
  node: string;
  message: string;
}

/* ── data preview ────────────────────────────────────────────────────────── */

/* ── metrics ─────────────────────────────────────────────────────────────── */

export interface MetricTile {
  label: string;
  value: string;
  trend: "up" | "down";
  delta: string;
}

/* ── alerts ──────────────────────────────────────────────────────────────── */

export type AlertSeverity = "critical" | "warning" | "info";

export interface AlertRule {
  id: string;
  name: string;
  condition: string;
  channel: string;
  severity: AlertSeverity;
  enabled: boolean;
}

/* ── pipeline meta ───────────────────────────────────────────────────────── */

/** Used by the list view's per-column "+ Add" button, where there is no
 * specific palette item to pick from — just "add another one of these". */
export const categoryDefaultLabel: Record<NodeCategory, string> = {
  source: "New Source",
  ingestion: "New Ingestion",
  transform: "New Transform",
  quality: "New Check",
  storage: "New Destination",
  consumption: "New Consumer",
  utility: "New Node",
};

export const canvasTabs = [
  "Overview",
  "Pipeline",
  "Runs",
  "Data Quality",
  "Schema",
  "Lineage",
  "Settings",
] as const;

export const bottomTabs = [
  "Run History",
  "Logs",
  "Data Preview",
  "Metrics",
  "Alerts",
  "Details",
] as const;

export const inspectorTabs = ["Configuration", "Details", "Monitoring"] as const;
