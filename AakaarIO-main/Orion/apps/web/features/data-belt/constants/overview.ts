import {
  Activity,
  Boxes,
  Braces,
  Brain,
  Cloud,
  Database,
  FileStack,
  Gauge,
  GitBranch,
  Globe,
  HardDrive,
  Layers,
  Plug,
  Radio,
  Server,
  ShieldCheck,
  Sparkles,
  Warehouse,
  Workflow,
  type LucideIcon,
} from "lucide-react";

/**
 * Sample telemetry for the Data Belt overview.
 *
 * These are illustrative figures for a workspace that has not been connected to
 * a real platform yet — there is no metrics backend behind them. They live in
 * one module so that when a backend does arrive, every number on the page has a
 * single place to be replaced rather than being scattered through JSX.
 */

export type Trend = "up" | "down";

export interface OverviewMetric {
  id: string;
  label: string;
  value: string;
  delta: string;
  trend: Trend;
  /** Small print under the value. */
  detail: string;
  icon: LucideIcon;
  /** Hue for the icon chip, so cards stay distinguishable. */
  tone: string;
  /** Section this card drills into. */
  slug: string;
}

/** Quick jumps into the belt, mirroring the sidebar group. */
export interface SectionShortcut {
  slug: string;
  label: string;
  caption: string;
  icon: LucideIcon;
  tone: string;
}

export const sectionShortcuts: SectionShortcut[] = [
  { slug: "pipelines", label: "Pipelines", caption: "Build & manage", icon: GitBranch, tone: "#2ee6c5" },
  { slug: "ingestion", label: "Ingestion", caption: "Batch, Streaming, CDC", icon: Radio, tone: "#38bdf8" },
  { slug: "transformations", label: "Transformations", caption: "SQL, Python, Spark", icon: Workflow, tone: "#a78bfa" },
  { slug: "dbt", label: "dbt", caption: "Models, Tests, Docs", icon: Braces, tone: "#fb7185" },
  { slug: "data-quality", label: "Data Quality", caption: "Tests & Monitoring", icon: ShieldCheck, tone: "#22c55e" },
  { slug: "schema-registry", label: "Schema Registry", caption: "Schema evolution", icon: Layers, tone: "#60a5fa" },
  { slug: "lakehouse", label: "Lakehouse", caption: "Open data architecture", icon: Boxes, tone: "#34d399" },
  { slug: "warehouse", label: "Warehouse", caption: "SQL Analytics", icon: Warehouse, tone: "#f59e0b" },
  { slug: "storage-optimize", label: "Storage & Optimize", caption: "Compress, Partition", icon: HardDrive, tone: "#c084fc" },
  { slug: "semantic-layer", label: "Semantic Layer", caption: "Business Metrics", icon: Gauge, tone: "#22d3ee" },
  { slug: "apis-integrations", label: "APIs & Integrations", caption: "Expose your data", icon: Plug, tone: "#818cf8" },
];

/**
 * The end-to-end flow diagram.
 *
 * Laid out on a fixed grid (see FlowDiagram) so the curved connectors can be
 * drawn from the same coordinates as the cards — measuring the DOM to place
 * them would reflow on every resize and drift out of alignment.
 */
export interface FlowNode {
  label: string;
  caption?: string;
  icon: LucideIcon;
  tone: string;
}

export interface FlowStage {
  key: string;
  /** Column heading, aligned across every stage. */
  title: string;
  nodes: FlowNode[];
  /** Section this stage links through to. */
  slug?: string;
}

export const flowStages: FlowStage[] = [
  {
    key: "ingest",
    title: "INGEST",
    slug: "data-sources",
    nodes: [
      { label: "Databases", icon: Database, tone: "#38bdf8" },
      { label: "APIs", icon: Plug, tone: "#2ee6c5" },
      { label: "Streaming", icon: Radio, tone: "#a78bfa" },
      { label: "Files", icon: FileStack, tone: "#60a5fa" },
      { label: "CDC", icon: Activity, tone: "#34d399" },
    ],
  },
  {
    key: "process",
    title: "PROCESS",
    slug: "ingestion",
    nodes: [
      {
        label: "Ingestion",
        caption: "Batch/Stream/CDC",
        icon: Radio,
        tone: "#2ee6c5",
      },
    ],
  },
  {
    key: "transform",
    title: "TRANSFORM",
    slug: "transformations",
    nodes: [
      {
        label: "Transform",
        caption: "SQL/Python/dbt",
        icon: Workflow,
        tone: "#a78bfa",
      },
    ],
  },
  {
    key: "store",
    title: "STORE",
    slug: "warehouse",
    nodes: [
      {
        label: "Warehouse",
        caption: "Analytics DB",
        icon: Warehouse,
        tone: "#38bdf8",
      },
      {
        label: "Lakehouse",
        caption: "Open Storage",
        icon: Boxes,
        tone: "#34d399",
      },
    ],
  },
  {
    key: "serve",
    title: "SERVE",
    slug: "semantic-layer",
    nodes: [
      {
        label: "Semantic Layer",
        caption: "Metrics & Models",
        icon: Gauge,
        tone: "#a78bfa",
      },
    ],
  },
  {
    key: "consume",
    title: "CONSUME",
    slug: "apis-integrations",
    nodes: [
      { label: "Analytics", caption: "Dashboards", icon: Gauge, tone: "#2ee6c5" },
      { label: "AI / Nova", caption: "Ask your data", icon: Brain, tone: "#38bdf8" },
      { label: "APIs", caption: "REST & GraphQL", icon: Globe, tone: "#a78bfa" },
      { label: "Applications", caption: "CRM & Products", icon: Cloud, tone: "#f59e0b" },
    ],
  },
];

export type ServiceHealth = "healthy" | "degraded" | "down";

export interface PlatformService {
  name: string;
  status: ServiceHealth;
  icon: LucideIcon;
  slug: string;
  /** Chip colour, matching the service's icon elsewhere in the belt. */
  tone: string;
}

export const platformServices: PlatformService[] = [
  { name: "Ingestion Services", status: "healthy", icon: Radio, slug: "ingestion", tone: "#38bdf8" },
  { name: "Transformation Engine", status: "healthy", icon: Workflow, slug: "transformations", tone: "#818cf8" },
  { name: "dbt Runner", status: "healthy", icon: Braces, slug: "dbt", tone: "#fb7185" },
  { name: "Data Quality", status: "healthy", icon: ShieldCheck, slug: "data-quality", tone: "#2ee6c5" },
  { name: "Warehouse", status: "healthy", icon: Warehouse, slug: "warehouse", tone: "#38bdf8" },
  { name: "Lakehouse", status: "healthy", icon: Boxes, slug: "lakehouse", tone: "#34d399" },
  { name: "API Services", status: "healthy", icon: Server, slug: "apis-integrations", tone: "#a78bfa" },
];

/** Stacked daily volume, in GB, oldest first. */
export interface VolumeBar {
  day: string;
  warehouse: number;
  lakehouse: number;
  raw: number;
  other: number;
}

/**
 * A hundred and eighty days of synthetic volume, generated once from a fixed
 * seed. Twice the longest selectable range (a quarter), so that range still has
 * a preceding window to compute its period-over-period delta against — with
 * only 90 days, "Last quarter" compared against nothing and reported +0.0%.
 *
 * Fixed, not random: the same values must come out on the server and in the
 * browser or React reports a hydration mismatch. The anchor date is pinned for
 * the same reason — `new Date()` would differ between the two renders.
 */
const VOLUME_ANCHOR = Date.UTC(2026, 8, 1);

function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

export const volumeHistory: VolumeBar[] = (() => {
  const random = seeded(20260901);
  const days: VolumeBar[] = [];
  for (let back = 179; back >= 0; back -= 1) {
    const date = new Date(VOLUME_ANCHOR);
    date.setUTCDate(date.getUTCDate() - back);
    const weekday = date.getUTCDay();
    // A gentle climb, a real weekend dip, and a little day-to-day noise.
    const trend = 1 + (179 - back) / 520;
    const weekend = weekday === 0 || weekday === 6 ? 0.62 : 1;
    const base = 300 * trend * weekend * (0.88 + random() * 0.24);
    days.push({
      day: date.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        timeZone: "UTC",
      }),
      warehouse: Math.round(base),
      lakehouse: Math.round(base * 0.72),
      raw: Math.round(base * 0.55),
      other: Math.round(base * 0.23),
    });
  }
  return days;
})();

export function barTotal(bar: VolumeBar) {
  return bar.warehouse + bar.lakehouse + bar.raw + bar.other;
}

export type Granularity = "daily" | "weekly" | "monthly";

export interface TimeRange {
  id: string;
  label: string;
  days: number;
  /** Bucketing that keeps the bar count readable for this span. */
  granularity: Granularity;
}

export const timeRanges: TimeRange[] = [
  { id: "24h", label: "Last 24 hours", days: 1, granularity: "daily" },
  { id: "7d", label: "Last 7 days", days: 7, granularity: "daily" },
  { id: "30d", label: "Last 30 days", days: 30, granularity: "weekly" },
  { id: "90d", label: "Last quarter", days: 90, granularity: "monthly" },
];

export const granularityOptions: { id: Granularity; label: string }[] = [
  { id: "daily", label: "Daily" },
  { id: "weekly", label: "Weekly" },
  { id: "monthly", label: "Monthly" },
];

/** The most recent `days` of history. */
export function sliceVolume(days: number) {
  return volumeHistory.slice(-days);
}

/** The window immediately before it, for period-over-period deltas. */
export function previousVolume(days: number) {
  const end = volumeHistory.length - days;
  return volumeHistory.slice(Math.max(0, end - days), end);
}

/** Roll days up so a 90-day view is 3 bars rather than 90 slivers. */
export function bucketVolume(series: VolumeBar[], granularity: Granularity) {
  const size = granularity === "daily" ? 1 : granularity === "weekly" ? 7 : 30;
  if (size === 1) return series;
  const out: VolumeBar[] = [];
  for (let i = 0; i < series.length; i += size) {
    const chunk = series.slice(i, i + size);
    out.push({
      day: chunk[0].day,
      warehouse: chunk.reduce((t, b) => t + b.warehouse, 0),
      lakehouse: chunk.reduce((t, b) => t + b.lakehouse, 0),
      raw: chunk.reduce((t, b) => t + b.raw, 0),
      other: chunk.reduce((t, b) => t + b.other, 0),
    });
  }
  return out;
}

/** GB -> "820 GB" / "1.2 TB". */
export function formatVolume(gb: number) {
  return gb >= 1000
    ? `${Number((gb / 1000).toFixed(1))} TB`
    : `${Math.round(gb)} GB`;
}

/** An axis top that divides into four clean ticks at any magnitude. */
export function niceCeiling(peak: number) {
  if (peak <= 0) return 100;
  const rough = peak / 4;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rough)));
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rough) ??
    10 * magnitude;
  return step * 4;
}

function pctChange(current: number, previous: number) {
  if (previous <= 0) return 0;
  return ((current - previous) / previous) * 100;
}

/**
 * Metric cards for a range.
 *
 * Throughput-style figures are summed over the window and their deltas are a
 * real period-over-period comparison against the preceding window. Counts that
 * describe current state — how many pipelines exist, how many models are
 * registered — do not depend on a date range, so they stay put; changing them
 * with the picker would be a lie.
 */
export function buildMetrics(range: TimeRange): OverviewMetric[] {
  const current = sliceVolume(range.days);
  const previous = previousVolume(range.days);
  const processed = current.reduce((t, b) => t + barTotal(b), 0);
  const processedBefore = previous.reduce((t, b) => t + barTotal(b), 0);
  // Optimisation and API traffic scale with what actually moved through.
  const saved = processed * 0.34;
  const savedBefore = processedBefore * 0.34;
  const apiCalls = processed * 42;
  const apiCallsBefore = processedBefore * 42;

  const delta = (a: number, b: number) => {
    const change = pctChange(a, b);
    return {
      delta: `${Math.abs(change).toFixed(1)}%`,
      trend: (change >= 0 ? "up" : "down") as Trend,
    };
  };

  return [
    {
      id: "pipelines",
      label: "Total Pipelines",
      value: "28",
      ...delta(28, 25),
      detail: "18 running · 10 scheduled",
      icon: GitBranch,
      tone: "#2ee6c5",
      slug: "pipelines",
    },
    {
      id: "processed",
      label: "Data Processed",
      value: formatVolume(processed),
      ...delta(processed, processedBefore),
      detail: `Across 12 sources · ${range.label.toLowerCase()}`,
      icon: Database,
      tone: "#38bdf8",
      slug: "ingestion",
    },
    {
      id: "quality",
      label: "Data Quality Score",
      value: "98.3%",
      ...delta(98.3, 96.2),
      detail: "12 checks failing",
      icon: ShieldCheck,
      tone: "#22c55e",
      slug: "data-quality",
    },
    {
      id: "storage",
      label: "Storage Optimized",
      value: formatVolume(saved),
      ...delta(saved, savedBefore),
      detail: "Saved by compaction",
      icon: HardDrive,
      tone: "#a78bfa",
      slug: "storage-optimize",
    },
    {
      id: "models",
      label: "Active Models",
      value: "64",
      ...delta(64, 56),
      detail: "dbt + semantic layer",
      icon: Boxes,
      tone: "#f59e0b",
      slug: "semantic-layer",
    },
    {
      id: "api",
      label: "API Requests",
      value:
        apiCalls >= 1000
          ? `${Number((apiCalls / 1000).toFixed(1))}K`
          : `${Math.round(apiCalls)}`,
      ...delta(apiCalls, apiCallsBefore),
      detail: "2.3s avg latency",
      icon: Plug,
      tone: "#38bdf8",
      slug: "apis-integrations",
    },
  ];
}

export const volumeLegend = [
  { key: "warehouse" as const, label: "Warehouse", color: "#3b82f6" },
  { key: "lakehouse" as const, label: "Lakehouse", color: "#8b5cf6" },
  { key: "raw" as const, label: "Raw / Bronze", color: "#22c55e" },
  { key: "other" as const, label: "Others", color: "#f59e0b" },
];

export const qualityBreakdown = {
  score: 98.3,
  passed: 254,
  failed: 12,
  warnings: 8,
  get total() {
    return this.passed + this.failed + this.warnings;
  },
  note: "12 checks failing. Mostly in customer_data and events.",
  delta: "2.1% from last week",
};

export type RunStatus = "success" | "running" | "failed";

export interface PipelineRun {
  id: string;
  pipeline: string;
  status: RunStatus;
  duration: string;
  /** Hours since the run started — the range filter needs a number, not prose. */
  ageHours: number;
}

export const pipelineRuns: PipelineRun[] = [
  { id: "r1", pipeline: "customer_sync", status: "success", duration: "3m 12s", ageHours: 0.03 },
  { id: "r2", pipeline: "events_stream", status: "running", duration: "48s", ageHours: 0.13 },
  { id: "r3", pipeline: "orders_pipeline", status: "success", duration: "12m 31s", ageHours: 1 },
  { id: "r4", pipeline: "leads_enrichment", status: "success", duration: "8m 12s", ageHours: 3 },
  { id: "r5", pipeline: "backfill_2024", status: "failed", duration: "48m 5s", ageHours: 6 },
  { id: "r6", pipeline: "warehouse_compact", status: "success", duration: "22m 4s", ageHours: 30 },
  { id: "r7", pipeline: "dbt_nightly", status: "success", duration: "14m 47s", ageHours: 54 },
  { id: "r8", pipeline: "schema_sync", status: "failed", duration: "2m 9s", ageHours: 200 },
  { id: "r9", pipeline: "quarterly_rollup", status: "success", duration: "1h 12m", ageHours: 900 },
];

/** "2 min ago" / "3 hours ago" / "8 days ago". */
export function formatAge(hours: number) {
  if (hours < 1) {
    const minutes = Math.max(1, Math.round(hours * 60));
    return `${minutes} min ago`;
  }
  if (hours < 48) {
    const rounded = Math.round(hours);
    return `${rounded} hour${rounded === 1 ? "" : "s"} ago`;
  }
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/** Runs that started inside the selected window. */
export function runsInRange(days: number) {
  return pipelineRuns.filter((run) => run.ageHours <= days * 24);
}

export const novaPrompts = [
  "Show me last month's sales by region",
  "Which pipelines failed this week?",
  "Explain the spike in storage on Sep 1",
];

export const novaIcon = Sparkles;

