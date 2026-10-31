import {
  Activity,
  ArrowLeftRight,
  Boxes,
  Braces,
  Database,
  Download,
  GitBranch,
  Gauge,
  HardDrive,
  LayoutDashboard,
  Layers,
  Plug,
  Settings,
  ShieldCheck,
  Warehouse,
  type LucideIcon,
} from "lucide-react";

export interface DataBeltSection {
  slug: string;
  label: string;
  /** One line under the page title. */
  description: string;
  icon: LucideIcon;
  /** What this surface is intended to do once it is built. */
  capabilities: string[];
  /**
   * Which delivery phase this surface belongs to. `0` means it is live now.
   *
   * The phases are ordered by what the backend can already support, so each
   * one ships working software rather than a half-wired screen:
   *   1 — observe and query: every endpoint already exists
   *   2 — quality and schema: needs the rules/registry routers
   *   3 — lakehouse and serving: needs layer-stats and compaction routes
   *   4 — platform: keys, webhooks, dbt projects, workspace settings
   */
  phase: 0 | 1 | 2 | 3 | 4;
}

export const PHASE_LABELS: Record<1 | 2 | 3 | 4, string> = {
  1: "Phase 1 · Observe & query",
  2: "Phase 2 · Quality & schema",
  3: "Phase 3 · Lakehouse & serving",
  4: "Phase 4 · Platform & integrations",
};

/**
 * The Data Belt — Orion's data platform surface.
 *
 * These pages are scaffolding: the navigation, routing and page shell are real,
 * the contents are not implemented yet. Each one states its intent rather than
 * showing invented metrics, so nobody mistakes a placeholder for a working
 * pipeline view.
 */
export const dataBeltSections: DataBeltSection[] = [
  {
    slug: "overview",
    phase: 0,
    label: "Overview",
    description: "Health of every pipeline, source, and warehouse in one place.",
    icon: LayoutDashboard,
    capabilities: [
      "Freshness and volume across all registered datasets",
      "Failed runs and open data-quality incidents",
      "Cost and storage trend by domain",
    ],
  },
  {
    slug: "pipelines",
    phase: 0,
    label: "Pipelines",
    description: "Author, schedule, and observe end-to-end data pipelines.",
    icon: GitBranch,
    capabilities: [
      "DAG view with per-task status and retries",
      "Schedules, backfills, and manual reruns",
      "Lineage from source through to serving tables",
    ],
  },
  {
    slug: "data-sources",
    phase: 0,
    label: "Data Sources",
    description: "Registered systems Orion reads from and the credentials they use.",
    icon: Database,
    capabilities: [
      "Connection registry with owner and environment",
      "Credential rotation and connection health checks",
      "Per-source sync cadence and row counts",
    ],
  },
  {
    slug: "ingestion",
    phase: 1,
    label: "Ingestion",
    description: "Batch and streaming loads landing raw data in the lakehouse.",
    icon: Download,
    capabilities: [
      "Incremental and full-refresh load configuration",
      "Change data capture streams and replication lag",
      "Landing-zone file inspection and replay",
    ],
  },
  {
    slug: "transformations",
    phase: 0,
    label: "Transformations",
    description: "Modelling layer that turns raw tables into curated datasets.",
    icon: ArrowLeftRight,
    capabilities: [
      "Model dependency graph and materialisation strategy",
      "Incremental model state and rebuild triggers",
      "Column-level lineage between models",
    ],
  },
  {
    slug: "dbt",
    phase: 0,
    label: "dbt",
    description: "dbt project runs, tests, and documentation.",
    icon: Braces,
    capabilities: [
      "Run history with per-model timing and failures",
      "Test results surfaced next to the models they cover",
      "Generated docs and exposures",
    ],
  },
  {
    slug: "data-quality",
    phase: 0,
    label: "Data Quality",
    description: "Expectations, anomaly detection, and incident tracking.",
    icon: ShieldCheck,
    capabilities: [
      "Rule definitions for null, range, and uniqueness checks",
      "Anomaly detection on volume and distribution",
      "Incident timeline with ownership and resolution",
    ],
  },
  {
    slug: "schema-registry",
    phase: 0,
    label: "Schema Registry",
    description: "Contracts and versioned schemas for every produced dataset.",
    icon: Layers,
    capabilities: [
      "Versioned schemas under a compatibility policy (backward / forward / full)",
      "Breaking changes held for another member's approval",
      "Data contracts enforced row by row on ingestion",
    ],
  },
  {
    slug: "lakehouse",
    phase: 0,
    label: "Lakehouse",
    description: "Delta tables in bronze, silver and gold.",
    icon: Boxes,
    capabilities: [
      "Validated, idempotent batch ingestion",
      "Promotion with dedupe, filters and aggregates",
      "Time travel, commit history and compaction",
    ],
  },
  {
    slug: "warehouse",
    phase: 0,
    label: "Warehouse",
    description: "Sandboxed SQL over published gold tables.",
    icon: Warehouse,
    capabilities: [
      "Catalog linked to the lakehouse tables it came from",
      "Read-only, time- and row-bounded queries",
      "Durable query history, failures included",
    ],
  },
  {
    slug: "storage-optimize",
    phase: 3,
    label: "Storage & Optimize",
    description: "Storage footprint and the jobs that keep it efficient.",
    icon: HardDrive,
    capabilities: [
      "Measured footprint by table and layer, with growth",
      "Compaction, vacuum and row retention — dry run first",
      "Job history for every maintenance run",
    ],
  },
  {
    slug: "semantic-layer",
    phase: 3,
    label: "Semantic Layer",
    description: "Shared metric definitions consumed by every downstream tool.",
    icon: Gauge,
    capabilities: [
      "Metric definitions with owners, checked against the warehouse",
      "Immutable versions with restore",
      "One query surface for the API and CRM Analytics",
    ],
  },
  {
    slug: "apis-integrations",
    phase: 4,
    label: "APIs & Integrations",
    description: "What reads and writes the belt, and how.",
    icon: Plug,
    capabilities: [
      "Verified app connections (HubSpot) and connector status",
      "API keys and signed webhooks with test deliveries",
      "Live API reference from each service",
    ],
  },
  {
    slug: "monitoring",
    phase: 1,
    label: "Monitoring",
    description: "Health, metrics, logs and issues across the belt.",
    icon: Activity,
    capabilities: [
      "Measured health of every dependency",
      "Run, query and API metrics over time",
      "Logs, issues and run history",
    ],
  },
  {
    slug: "settings",
    phase: 4,
    label: "Settings",
    description: "Workspace, team and access, security, audit.",
    icon: Settings,
    capabilities: [
      "Workspace details and plan",
      "Members and roles, with last-admin protection",
      "Sign out everywhere and the audit trail",
    ],
  },
];

export const dataBeltBasePath = "/data-belt";

export function dataBeltHref(slug: string) {
  return `${dataBeltBasePath}/${slug}`;
}

export function findDataBeltSection(slug: string) {
  return dataBeltSections.find((section) => section.slug === slug);
}
