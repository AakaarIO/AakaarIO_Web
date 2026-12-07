"use client";

import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { dataBeltApi } from "@/shared/lib/api-client";
import { useAuthStore } from "@/store/auth-store";
import {
  createPipeline,
  fetchDataSources,
  fetchPipeline,
  fetchPipelines,
  fetchRun,
  fetchRuns,
  triggerPipeline,
  updatePipeline,
} from "./api";
import {
  categoryDefaultLabel,
  iconForNodeType,
  type CanvasNode,
  type NodeCategory,
  type NodeState,
  type PipelineRunRow,
} from "./constants/pipeline";
import type { Point } from "./layout";
import type { BeltOverview, DagEdge, DagNodeSpec, NodeType, PipelineDetail, Run, RunNodeOutput } from "./types";

/* ── query keys ──────────────────────────────────────────────────────── */

export const beltKeys = {
  sources: ["data-belt", "sources"] as const,
  pipelines: ["data-belt", "pipelines"] as const,
  pipeline: (id: string) => ["data-belt", "pipelines", id] as const,
  runs: ["data-belt", "runs"] as const,
  run: (id: string) => ["data-belt", "runs", id] as const,
  logs: (runId: string | null) => ["data-belt", "logs", runId] as const,
  warehouse: (sql: string) => ["data-belt", "warehouse", sql] as const,
};

/** Refetch cadence while a run is still moving. */
const LIVE_POLL_MS = 2000;

/* ── session ─────────────────────────────────────────────────────────── */

/** Whether the backend can be called: persisted auth has loaded and holds a token. */
export function useBackendSession() {
  const hydrated = useAuthStore((state) => state.hydrated);
  const signedIn = useAuthStore((state) => Boolean(state.accessToken));
  return { hydrated, signedIn, ready: hydrated && signedIn };
}

/* ── queries ─────────────────────────────────────────────────────────── */

export function useDataSources() {
  const { ready } = useBackendSession();
  return useQuery({ queryKey: beltKeys.sources, queryFn: fetchDataSources, enabled: ready });
}

export function usePipelines() {
  const { ready } = useBackendSession();
  return useQuery({ queryKey: beltKeys.pipelines, queryFn: fetchPipelines, enabled: ready });
}

export function usePipeline(id: string | null) {
  const { ready } = useBackendSession();
  return useQuery({
    queryKey: beltKeys.pipeline(id ?? "none"),
    queryFn: () => fetchPipeline(id as string),
    enabled: ready && id !== null,
  });
}

/**
 * Every run in the workspace, polled while any of them is unfinished.
 *
 * The API has no per-target filter, so callers narrow by `target_id`
 * themselves — one polling query rather than one per pipeline.
 */
export function useRuns() {
  const { ready } = useBackendSession();
  return useQuery({
    queryKey: beltKeys.runs,
    queryFn: () => fetchRuns(100),
    enabled: ready,
    refetchInterval: (query) => {
      const items = query.state.data?.items ?? [];
      return items.some((run) => run.state === "QUEUED" || run.state === "RUNNING")
        ? LIVE_POLL_MS
        : false;
    },
  });
}

export function usePipelineRuns(pipelineId: string | null) {
  const runs = useRuns();
  const items = useMemo(
    () =>
      (runs.data?.items ?? []).filter(
        (run) => run.target_type === "pipeline" && run.target_id === pipelineId,
      ),
    [runs.data, pipelineId],
  );
  return { ...runs, items };
}

export interface LogEntry {
  id: string;
  level: string;
  message: string;
  source: string | null;
  run_id: string | null;
  created_at: string;
}

export function useRunLogs(runId: string | null) {
  const { ready } = useBackendSession();
  return useQuery({
    // This endpoint returns a bare array, unlike the paginated list routes.
    queryKey: beltKeys.logs(runId),
    queryFn: () =>
      dataBeltApi<LogEntry[]>(`/api/v1/logs?limit=200${runId ? `&run_id=${runId}` : ""}`),
    enabled: ready,
  });
}

export interface WarehouseRows {
  columns: string[];
  rows: unknown[][];
  row_count: number;
}

/** Preview a pipeline's output table, if it loads one. */
export function useWarehousePreview(sql: string | null) {
  const { ready } = useBackendSession();
  return useQuery({
    queryKey: beltKeys.warehouse(sql ?? "none"),
    queryFn: () =>
      dataBeltApi<WarehouseRows>("/api/v1/warehouse/query", {
        method: "POST",
        body: { sql },
      }),
    enabled: ready && sql !== null,
    retry: false,
  });
}

/** Counts for the overview strip, derived from the list endpoints. */
export function useBeltOverview(): { data: BeltOverview | undefined; isPending: boolean; error: Error | null } {
  const sources = useDataSources();
  const pipelines = usePipelines();
  const runs = useRuns();

  // The window is measured from when the run list was fetched, not from
  // `Date.now()`: reading the clock during render makes the result change on
  // every re-render for no reason (and React's purity rule rejects it).
  const fetchedAt = runs.dataUpdatedAt;

  const data = useMemo<BeltOverview | undefined>(() => {
    if (!sources.data || !pipelines.data || !runs.data) return undefined;
    const dayAgo = fetchedAt - 24 * 60 * 60 * 1000;
    const recent = runs.data.items.filter((run) => new Date(run.created_at).getTime() >= dayAgo);
    return {
      sources: sources.data.total,
      sourcesHealthy: sources.data.items.filter((s) => s.last_test_ok === true).length,
      pipelines: pipelines.data.total,
      pipelinesActive: pipelines.data.items.filter((p) => p.is_active).length,
      runsTotal: runs.data.total,
      runsLast24h: recent.length,
      failedLast24h: recent.filter((run) => run.state === "FAILED").length,
    };
  }, [sources.data, pipelines.data, runs.data, fetchedAt]);

  return {
    data,
    isPending: sources.isPending || pipelines.isPending || runs.isPending,
    error: (sources.error ?? pipelines.error ?? runs.error) as Error | null,
  };
}

/* ── mutations ───────────────────────────────────────────────────────── */

export function useSavePipeline(pipelineId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { nodes: DagNodeSpec[]; edges: DagEdge[] }) =>
      updatePipeline(pipelineId, input),
    onSuccess: (detail) => {
      client.setQueryData(beltKeys.pipeline(pipelineId), detail);
      void client.invalidateQueries({ queryKey: beltKeys.pipelines });
    },
  });
}

export function useUpdatePipelineMeta(pipelineId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { name?: string; description?: string | null; is_active?: boolean }) =>
      updatePipeline(pipelineId, input),
    onSuccess: (detail) => {
      client.setQueryData(beltKeys.pipeline(pipelineId), detail);
      void client.invalidateQueries({ queryKey: beltKeys.pipelines });
    },
  });
}

/**
 * Trigger, then wait for the worker.
 *
 * The API returns 202 with a QUEUED Run — the work happens in a Celery
 * worker — so this polls the Run until it settles instead of pretending the
 * response means "done".
 */
export function useRunPipeline(pipelineId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<Run> => {
      const queued = await triggerPipeline(pipelineId);
      const deadline = Date.now() + 5 * 60 * 1000;
      let run = queued;
      while (run.state === "QUEUED" || run.state === "RUNNING" || run.state === "RETRYING") {
        if (Date.now() > deadline) {
          throw new Error(
            `Run ${run.id.slice(0, 8)} is still ${run.state} after 5 minutes — is a worker running?`,
          );
        }
        await new Promise((resolve) => setTimeout(resolve, LIVE_POLL_MS));
        run = await fetchRun(run.id);
      }
      return run;
    },
    onSettled: () => {
      void client.invalidateQueries({ queryKey: beltKeys.runs });
    },
  });
}

/** The starter pipeline offered when a workspace has none. */
export function useCreateStarterPipeline() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (input: { name: string; sourceId: string | null }) =>
      createPipeline({
        name: input.name,
        description: "Created from the Data Belt canvas.",
        nodes: [
          {
            key: "source",
            node_type: "SOURCE",
            config: input.sourceId ? { source_id: input.sourceId } : {},
          },
          { key: "quality", node_type: "QUALITY_CHECK", config: {} },
        ],
        edges: [{ from_key: "source", to_key: "quality" }],
      }),
    onSuccess: () => void client.invalidateQueries({ queryKey: beltKeys.pipelines }),
  });
}

/* ── API <-> canvas mapping ──────────────────────────────────────────── */

const CATEGORY_BY_NODE_TYPE: Record<NodeType, NodeCategory> = {
  SOURCE: "source",
  TRANSFORM: "transform",
  QUALITY_CHECK: "quality",
  WAREHOUSE_LOAD: "storage",
  CUSTOM: "utility",
};

const NODE_TYPE_BY_CATEGORY: Record<NodeCategory, NodeType> = {
  source: "SOURCE",
  transform: "TRANSFORM",
  quality: "QUALITY_CHECK",
  storage: "WAREHOUSE_LOAD",
  // The executor has no node type for these, so they run as CUSTOM (a
  // no-op) until the backend grows one.
  ingestion: "CUSTOM",
  consumption: "CUSTOM",
  utility: "CUSTOM",
};

export const nodeTypeForCategory = (category: NodeCategory): NodeType =>
  NODE_TYPE_BY_CATEGORY[category];

/** Node layout is UI state the API has no column for, so it rides in `config.ui`. */
interface UiConfig {
  x?: number;
  y?: number;
  label?: string;
  paletteItem?: string;
}

function uiOf(config: Record<string, unknown>): UiConfig {
  const ui = config.ui;
  return ui && typeof ui === "object" ? (ui as UiConfig) : {};
}

/** What a step still needs before it can run, in plain words (BUG-007) —
 *  the worker's own required settings, checked before Test Run. */
export function missingSettings(category: NodeCategory, config: Record<string, unknown>): string | null {
  const has = (key: string) => typeof config[key] === "string" && (config[key] as string).trim() !== "";
  switch (nodeTypeForCategory(category)) {
    case "SOURCE":
      return has("source_id") ? null : "choose a data source";
    case "TRANSFORM": {
      const need = [!has("engine") && "an engine", !has("dataset_key") && "a dataset key"].filter(Boolean);
      return need.length ? `choose ${need.join(" and ")}` : null;
    }
    case "WAREHOUSE_LOAD":
      return has("dataset_key") ? null : "choose the dataset to load";
    default:
      return null;
  }
}

/** A one-line summary of what a node is configured to do. */
function describeNode(nodeType: NodeType, config: Record<string, unknown>): string {
  const dataset = typeof config.dataset_key === "string" ? config.dataset_key : null;
  switch (nodeType) {
    case "SOURCE":
      return config.source_id ? (dataset ?? "Connected source") : "No source selected";
    case "TRANSFORM":
      return [config.engine, config.target_layer].filter(Boolean).join(" → ") || "Not configured";
    case "QUALITY_CHECK":
      return config.source_id ? "Rules on this source" : "No rules yet";
    case "WAREHOUSE_LOAD":
      return dataset ? `→ ${config.schema ?? "gold"}.${dataset}` : "No dataset selected";
    default:
      return "Custom step";
  }
}

/** The same one-line summary, for a node identified by canvas category. */
export function describeConfig(
  category: NodeCategory,
  config: Record<string, unknown>,
): string {
  return describeNode(nodeTypeForCategory(category), config);
}

export function pipelineToCanvas(detail: PipelineDetail): {
  nodes: CanvasNode[];
  edges: [string, string][];
  positions: Record<string, Point>;
} {
  const positions: Record<string, Point> = {};
  const nodes = detail.nodes.map<CanvasNode>((node) => {
    const ui = uiOf(node.config);
    const category = CATEGORY_BY_NODE_TYPE[node.node_type] ?? "utility";
    if (typeof ui.x === "number" && typeof ui.y === "number") {
      positions[node.key] = { x: ui.x, y: ui.y };
    }
    const paletteItem = ui.paletteItem ?? node.node_type.toLowerCase();
    return {
      id: node.key,
      label: ui.label ?? node.key,
      // Always from the settings: a stored subtitle went stale ("Not configured" on a filled node).
      subtitle: describeNode(node.node_type, node.config),
      category,
      nodeType: paletteItem,
      state: "idle",
      icon: iconForNodeType(paletteItem, category),
    };
  });
  return {
    nodes,
    edges: detail.edges.map((edge) => [edge.from_key, edge.to_key]),
    positions,
  };
}

export function canvasToPipeline(
  nodes: CanvasNode[],
  edges: [string, string][],
  positions: Record<string, Point>,
  /** Each node's own configuration, including edits not yet saved. */
  configByKey: Record<string, Record<string, unknown>>,
): { nodes: DagNodeSpec[]; edges: DagEdge[] } {
  return {
    nodes: nodes.map((node) => {
      // Keep whatever the node was configured with; only the UI block and
      // the type are ours to rewrite.
      const previous = { ...(configByKey[node.id] ?? {}) };
      previous.ui = {
        ...uiOf(previous),
        x: positions[node.id]?.x,
        y: positions[node.id]?.y,
        label: node.label,
        paletteItem: node.nodeType,
      } satisfies UiConfig;
      return {
        key: node.id,
        node_type: nodeTypeForCategory(node.category),
        config: previous,
      };
    }),
    edges: edges.map(([from, to]) => ({ from_key: from, to_key: to })),
  };
}

/** The dataset a pipeline loads into the warehouse, if it loads one. */
/** Where a pipeline's Warehouse Load writes — the worker's own defaults:
 *  database "orion", schema "gold", table = the `table` setting, else the dataset key. */
export function warehouseTargetFor(
  detail: PipelineDetail | undefined,
): { database: string; schema: string; table: string } | null {
  const load = detail?.nodes.find((node) => node.node_type === "WAREHOUSE_LOAD");
  const config = load?.config ?? {};
  const text = (key: string) => (typeof config[key] === "string" && config[key] ? (config[key] as string) : null);
  const dataset = text("dataset_key");
  if (!dataset) return null;
  return { database: text("database") ?? "orion", schema: text("schema") ?? "gold", table: text("table") ?? dataset };
}

export function warehouseTableFor(detail: PipelineDetail | undefined): string | null {
  const target = warehouseTargetFor(detail);
  return target ? `"${target.database}".${target.schema}.${target.table}` : null;
}

/* ── runs -> UI ──────────────────────────────────────────────────────── */

/** One line saying what a run did, from its nodes' results (or its error). */
export function runDetail(run: Run): string {
  if (run.error) return run.error;
  const parts: string[] = [];
  for (const node of Object.values(run.output?.nodes ?? {})) {
    if (node.table) {
      const version = node.table_version != null ? ` (v${node.table_version})` : "";
      parts.push(`${formatRows(node.rows_read ?? 0)} rows → ${node.table}${version}`);
    }
    if (node.rules_evaluated != null) {
      parts.push(node.rules_evaluated === 0 ? "quality: no rules to check" : `quality: ${node.rules_evaluated} rules, ${node.quarantined ?? 0} rows held back`);
    }
    if (node.rows_loaded != null) parts.push(`${formatRows(node.rows_loaded)} loaded to warehouse`);
  }
  if (parts.length) return parts.join(" · ");
  return run.state === "SUCCESS" ? "Done" : run.state === "FAILED" ? "Failed" : "In progress";
}

export function formatRows(rows: number): string {
  if (rows >= 1_000_000) return `${(rows / 1_000_000).toFixed(1)}M`;
  if (rows >= 1_000) return `${(rows / 1_000).toFixed(1)}K`;
  return String(rows);
}

export function formatDuration(ms: number): string {
  if (ms <= 0) return "—";
  const total = Math.round(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return minutes > 0 ? `${minutes}m ${String(seconds).padStart(2, "0")}s` : `${seconds}s`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

/**
 * How long a run took. Zero while it is still going: an elapsed time read
 * from the wall clock would change on every render, and the UI shows the
 * live state ("RUNNING") rather than a number that never settles.
 */
export function runDurationMs(run: Run): number {
  if (!run.started_at || !run.finished_at) return 0;
  return new Date(run.finished_at).getTime() - new Date(run.started_at).getTime();
}

export function runToRow(run: Run): PipelineRunRow {
  const status: PipelineRunRow["status"] =
    run.state === "SUCCESS" ? "success" : run.state === "FAILED" ? "failed" : "running";
  return {
    id: `#${run.id.slice(0, 8).toUpperCase()}`,
    status,
    startedAt: formatDateTime(run.started_at ?? run.created_at),
    duration: formatDuration(runDurationMs(run)),
    records: formatRows(run.records_processed),
    triggeredBy: run.run_type === "pipeline" ? "Manual" : run.run_type,
  };
}

/** "what · detail" for a node's last result (the canvas splits on " · "). */
function nodeStatusLine(r: RunNodeOutput): string | undefined {
  if (r.rules_evaluated === 0) return "No rules · nothing checked";
  if (r.rules_evaluated != null) return `${r.rules_evaluated} rules · ${r.quarantined ?? 0} held back`;
  if (r.rows_loaded != null) return `${formatRows(r.rows_loaded)} rows · loaded`;
  if (r.rows_read != null && r.table) return `${formatRows(r.rows_read)} rows · ${r.table}`;
  return undefined;
}

/** Paint a run's per-node outcome onto the canvas. */
export function applyRunToNodes(nodes: CanvasNode[], run: Run | undefined): CanvasNode[] {
  if (!run) return nodes;
  const output = run.output ?? {};
  const executed = new Set(output.executed ?? []);
  const failed = new Set(output.failed ?? []);
  const skipped = new Set(output.skipped ?? []);

  return nodes.map((node) => {
    const result = output.nodes?.[node.id];
    let state: NodeState = node.state;
    if (failed.has(node.id)) state = "failed";
    else if (skipped.has(node.id)) state = "idle";
    else if (executed.has(node.id)) {
      // A quality step with no rules checked nothing — not a pass (BUG-013).
      if (node.category !== "quality") state = "completed";
      else state = result?.rules_evaluated === 0 ? "unchecked" : "passed";
    } else if (run.state === "RUNNING" || run.state === "QUEUED") state = "running";
    return { ...node, state, statusLine: result && !failed.has(node.id) ? nodeStatusLine(result) : undefined };
  });
}

/** Success rate, average duration and throughput — computed from real runs. */
export function metricsFromRuns(runs: Run[]) {
  const settled = runs.filter((run) => run.state === "SUCCESS" || run.state === "FAILED");
  const succeeded = settled.filter((run) => run.state === "SUCCESS");
  const durations = succeeded.map(runDurationMs).filter((ms) => ms > 0);
  const records = succeeded.map((run) => run.records_processed);
  return {
    total: settled.length,
    successRate: settled.length ? (succeeded.length / settled.length) * 100 : 0,
    avgDurationMs: durations.length
      ? durations.reduce((sum, ms) => sum + ms, 0) / durations.length
      : 0,
    avgRecords: records.length ? records.reduce((sum, n) => sum + n, 0) / records.length : 0,
    durationsMinutes: succeeded
      .slice(0, 12)
      .reverse()
      .map((run) => runDurationMs(run) / 60000),
  };
}

export const defaultLabelFor = (category: NodeCategory): string => categoryDefaultLabel[category];
