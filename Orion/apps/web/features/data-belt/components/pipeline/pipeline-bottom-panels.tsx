"use client";

import { useMemo } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  Table2,
  Webhook,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/shared/lib/utils";
import {
  formatDuration,
  formatRows,
  metricsFromRuns,
  useRunLogs,
  useWarehousePreview,
} from "../../hooks";
import type { PipelineRunStatus } from "../../constants/pipeline";
import type { Run } from "../../types";
import { friendlyError } from "@/shared/lib/friendly-error";

/**
 * The panels under the canvas. Every one of them reads from the Data Belt
 * API — run rows, worker log lines, the warehouse table the pipeline loads —
 * or is computed from those. Where the backend has nothing to say yet, the
 * panel says so rather than showing an invented number.
 */

function Empty({
  icon: Icon,
  title,
  body,
}: {
  icon: typeof Table2;
  title: string;
  body: string;
}) {
  return (
    <div className="grid min-h-[140px] place-items-center p-4 text-center">
      <div className="flex max-w-sm flex-col items-center gap-2">
        <Icon className="h-5 w-5 text-muted-foreground" />
        <p className="text-sm font-medium text-foreground">{title}</p>
        <p className="text-xs leading-relaxed text-muted-foreground">{body}</p>
      </div>
    </div>
  );
}

function Loading({ label }: { label: string }) {
  return (
    <div className="flex min-h-[140px] items-center justify-center gap-2 p-4 text-xs text-muted-foreground">
      <Loader2 className="h-3.5 w-3.5 animate-spin" />
      {label}
    </div>
  );
}

/* ─────────────────────────────── run history ──────────────────────────── */

const runStatusMeta: Record<
  PipelineRunStatus,
  { label: string; className: string; icon: typeof CheckCircle2 }
> = {
  success: { label: "Success", className: "bg-success/12 text-success", icon: CheckCircle2 },
  running: { label: "Running", className: "bg-info/12 text-info", icon: Loader2 },
  failed: { label: "Failed", className: "bg-destructive/12 text-destructive", icon: XCircle },
};

function stateToStatus(state: Run["state"]): PipelineRunStatus {
  if (state === "SUCCESS") return "success";
  if (state === "FAILED") return "failed";
  return "running";
}

function downloadCsv(runs: Run[], pipelineName: string) {
  const header = ["run_id", "state", "started_at", "finished_at", "records", "error"];
  const lines = runs.map((run) =>
    [
      run.id,
      run.state,
      run.started_at ?? "",
      run.finished_at ?? "",
      String(run.records_processed),
      (run.error ?? "").replace(/"/g, '""'),
    ]
      .map((cell) => `"${cell}"`)
      .join(","),
  );
  const blob = new Blob([[header.join(","), ...lines].join("\n")], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${pipelineName.toLowerCase().replace(/\s+/g, "_")}_runs.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
  toast.success(`Exported ${runs.length} run${runs.length === 1 ? "" : "s"}`);
}

export function RunHistoryPanel({
  runs,
  pipelineName,
  selectedRunId,
  onSelectRun,
}: {
  runs: Run[];
  pipelineName: string;
  selectedRunId: string | null;
  onSelectRun: (id: string) => void;
}) {
  if (runs.length === 0) {
    return (
      <Empty
        icon={CheckCircle2}
        title="No runs yet"
        body="Press Test Run to execute this pipeline. Each run is recorded here with its duration, row count and outcome."
      />
    );
  }

  return (
    <div className="overflow-x-auto p-2">
      <div className="flex items-center justify-end px-2 pb-1.5">
        <button
          type="button"
          onClick={() => downloadCsv(runs, pipelineName)}
          className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground"
        >
          <Download className="h-3 w-3" />
          Export CSV
        </button>
      </div>
      <table className="w-full min-w-[560px] text-left">
        <thead>
          <tr className="text-xs uppercase tracking-wider text-muted-foreground">
            <th className="px-2 pb-1.5 font-medium">Run ID</th>
            <th className="px-2 pb-1.5 font-medium">Status</th>
            <th className="px-2 pb-1.5 font-medium">Started At</th>
            <th className="px-2 pb-1.5 font-medium">Duration</th>
            <th className="px-2 pb-1.5 font-medium">Records</th>
            <th className="px-2 pb-1.5 font-medium">Type</th>
            <th className="px-2 pb-1.5 font-medium">Detail</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((run) => {
            const status = stateToStatus(run.state);
            const meta = runStatusMeta[status];
            const StatusIcon = meta.icon;
            const duration =
              run.started_at && run.finished_at
                ? formatDuration(
                    new Date(run.finished_at).getTime() - new Date(run.started_at).getTime(),
                  )
                : "—";
            return (
              <tr
                key={run.id}
                className={cn(
                  "text-xs transition hover:bg-foreground/[0.04]",
                  run.id === selectedRunId && "bg-primary/[0.06]",
                )}
              >
                <td className="px-2 py-1.5">
                  <button
                    type="button"
                    onClick={() => onSelectRun(run.id)}
                    className="font-mono text-xs text-primary transition hover:text-primary/80"
                  >
                    #{run.id.slice(0, 8).toUpperCase()}
                  </button>
                </td>
                <td className="px-2 py-1.5">
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
                      meta.className,
                    )}
                  >
                    <StatusIcon
                      className={cn("h-2.5 w-2.5", status === "running" && "animate-spin")}
                    />
                    {run.state}
                  </span>
                </td>
                <td className="px-2 py-1.5 text-muted-foreground">
                  {run.started_at ? new Date(run.started_at).toLocaleString() : "—"}
                </td>
                <td className="px-2 py-1.5 text-muted-foreground">{duration}</td>
                <td className="px-2 py-1.5 text-foreground">
                  {formatRows(run.records_processed)}
                </td>
                <td className="px-2 py-1.5 text-muted-foreground">{run.run_type}</td>
                <td
                  className="max-w-[220px] truncate px-2 py-1.5 text-muted-foreground"
                  title={run.error ?? run.progress}
                >
                  {run.error ?? run.progress}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ─────────────────────────────────── logs ─────────────────────────────── */

const levelClass: Record<string, string> = {
  ERROR: "text-destructive",
  WARNING: "text-warning",
  WARN: "text-warning",
  INFO: "text-info",
  DEBUG: "text-muted-foreground",
};

export function LogsPanel({ runId }: { runId: string | null }) {
  const logs = useRunLogs(runId);

  if (logs.isPending) return <Loading label="Loading logs…" />;
  if (logs.isError) {
    return <Empty icon={AlertTriangle} title="Could not load logs" body={friendlyError(logs.error)} />;
  }

  const items = logs.data ?? [];
  if (items.length === 0) {
    return (
      <Empty
        icon={Table2}
        title="No log lines"
        body={
          runId
            ? "This run produced no log entries. Workers write here as they execute each node."
            : "Select a run to see the lines its workers wrote."
        }
      />
    );
  }

  return (
    <div className="p-2.5">
      <div className="max-h-48 overflow-y-auto rounded-lg border border-border bg-[#080d18] p-2.5 font-mono text-xs leading-relaxed">
        {items.map((entry) => (
          <p key={entry.id} className="flex gap-2">
            <span className="shrink-0 text-muted-foreground">
              {new Date(entry.created_at).toLocaleTimeString()}
            </span>
            <span
              className={cn("w-14 shrink-0 uppercase", levelClass[entry.level] ?? "text-foreground")}
            >
              {entry.level}
            </span>
            {entry.source ? (
              <span className="shrink-0 text-primary">{entry.source}</span>
            ) : null}
            <span className="min-w-0 text-foreground">{entry.message}</span>
          </p>
        ))}
      </div>
    </div>
  );
}

/* ───────────────────────────── data preview ───────────────────────────── */

export function DataPreviewPanel({ table }: { table: string | null }) {
  const sql = table ? `SELECT * FROM ${table} LIMIT 25` : null;
  const preview = useWarehousePreview(sql);

  if (!table) {
    return (
      <Empty
        icon={Table2}
        title="No warehouse table yet"
        body="Add a Warehouse Load node with a dataset key, then run the pipeline — its output table is previewed here."
      />
    );
  }
  if (preview.isPending) return <Loading label={`Querying ${table}…`} />;
  if (preview.isError) {
    return (
      <Empty
        icon={AlertTriangle}
        title="Nothing to preview"
        body={`${preview.error.message} — the table appears once a run has loaded it.`}
      />
    );
  }

  const { columns, rows } = preview.data;
  return (
    <div className="overflow-x-auto p-2">
      <p className="px-2 pb-1.5 font-mono text-xs text-muted-foreground">{sql}</p>
      <table className="w-full min-w-[560px] text-left">
        <thead>
          <tr className="text-xs uppercase tracking-wider text-muted-foreground">
            {columns.map((column) => (
              <th key={column} className="px-2 pb-1.5 font-medium">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index} className="text-xs transition hover:bg-foreground/[0.04]">
              {row.map((cell, cellIndex) => (
                <td key={cellIndex} className="px-2 py-1.5 text-foreground">
                  {cell === null ? <span className="text-muted-foreground">null</span> : String(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ────────────────────────────────── metrics ───────────────────────────── */

export function MetricsPanel({ runs }: { runs: Run[] }) {
  const metrics = useMemo(() => metricsFromRuns(runs), [runs]);

  if (metrics.total === 0) {
    return (
      <Empty
        icon={CheckCircle2}
        title="No finished runs"
        body="Success rate, duration and throughput are computed from this pipeline's own run history."
      />
    );
  }

  const tiles = [
    { label: `Success rate (${metrics.total} runs)`, value: `${metrics.successRate.toFixed(1)}%` },
    { label: "Avg duration", value: formatDuration(metrics.avgDurationMs) },
    { label: "Avg records / run", value: formatRows(Math.round(metrics.avgRecords)) },
  ];
  const peak = Math.max(...metrics.durationsMinutes, 0.1);

  return (
    <div className="flex flex-col gap-3 p-3">
      <div className="grid grid-cols-3 gap-2">
        {tiles.map((tile) => (
          <div key={tile.label} className="rounded-lg border border-border px-2.5 py-2">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">{tile.label}</p>
            <p className="mt-0.5 text-[15px] font-semibold text-foreground">{tile.value}</p>
          </div>
        ))}
      </div>

      {metrics.durationsMinutes.length > 0 ? (
        <div>
          <p className="mb-1.5 text-xs uppercase tracking-wider text-muted-foreground">
            Run duration, last {metrics.durationsMinutes.length} successful runs
          </p>
          <div className="flex h-16 items-end gap-1">
            {metrics.durationsMinutes.map((minutes, index) => (
              <span
                key={index}
                title={`${minutes.toFixed(1)} min`}
                className="flex-1 rounded-sm bg-primary/60 transition hover:bg-primary"
                style={{ height: `${Math.max(6, (minutes / peak) * 100)}%` }}
              />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ─────────────────────────────────── alerts ───────────────────────────── */

export function AlertsPanel() {
  // Deliberately not a list of invented rules: the API has webhook
  // subscriptions but no alert-rule resource, so there is nothing real to
  // show here yet.
  return (
    <Empty
      icon={Webhook}
      title="Alerting is not built yet"
      body="The backend delivers webhooks (/api/v1/webhooks) but has no alert-rule resource, so there is nothing to list here. Rules will appear once that endpoint exists."
    />
  );
}
