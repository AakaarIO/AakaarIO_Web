"use client";

import { CheckCircle2, Clock, Loader2, Pencil, XCircle } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import { formatDateTime, formatDuration, formatRows, runDurationMs } from "../../hooks";
import type { Run } from "../../types";

/** Where the pipeline is in its current run, as far as this page knows. */
export type RunPhase = "idle" | "running" | "success" | "failed";

/**
 * Run history as a rail, the way Airflow and Dagster show it: one bar per
 * run, newest on the right, height proportional to how long it took and
 * colour to how it ended. A week of runs is then a shape you read at a
 * glance — a creeping rise in duration or a run of failures shows up
 * without opening a table.
 *
 * Selecting a bar loads that run onto the canvas, so the graph and the rail
 * are one control rather than two views of the same thing.
 */

const MIN_BAR = 0.16;

function statusOf(run: Run): "success" | "failed" | "running" {
  if (run.state === "SUCCESS") return "success";
  if (run.state === "FAILED") return "failed";
  return "running";
}

const statusMeta = {
  success: { bar: "bg-success/70", hover: "hover:bg-success", icon: CheckCircle2, text: "text-success" },
  failed: { bar: "bg-destructive/70", hover: "hover:bg-destructive", icon: XCircle, text: "text-destructive" },
  running: { bar: "bg-info/70", hover: "hover:bg-info", icon: Loader2, text: "text-info" },
} as const;

export function PipelineRunRail({
  runs,
  selectedRunId,
  onSelectRun,
  phase,
  run,
  onEdit,
}: {
  runs: Run[];
  selectedRunId: string | null;
  onSelectRun: (id: string) => void;
  phase: RunPhase;
  /** The run the canvas is currently showing. */
  run: Run | undefined;
  onEdit: () => void;
}) {
  // Oldest on the left so the rail reads as time moving forward.
  const ordered = [...runs].reverse();
  const peakMs = Math.max(...ordered.map(runDurationMs), 1);

  const summaryStatus =
    phase === "running" ? "running" : phase === "failed" ? "failed" : "success";
  const SummaryIcon = statusMeta[summaryStatus].icon;

  return (
    <section className="orion-panel flex shrink-0 flex-wrap items-stretch gap-x-4 gap-y-2 px-3 py-2">
      {/* ── the rail ──────────────────────────────────────────────────── */}
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[9px] font-semibold uppercase tracking-[.12em] text-muted-foreground">
            Recent runs
          </span>
          <span className="text-[9px] text-muted-foreground">
            {ordered.length} shown · longest {formatDuration(peakMs)}
          </span>
        </div>

        <div className="flex h-9 items-end gap-[3px]">
          {ordered.map((entry) => {
            const meta = statusMeta[statusOf(entry)];
            const height = Math.max(MIN_BAR, runDurationMs(entry) / peakMs);
            const active = entry.id === selectedRunId;
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => onSelectRun(entry.id)}
                aria-pressed={active}
                title={`#${entry.id.slice(0, 8).toUpperCase()} · ${formatDateTime(
                  entry.started_at ?? entry.created_at,
                )} · ${formatDuration(runDurationMs(entry))} · ${formatRows(
                  entry.records_processed,
                )} records`}
                className={cn(
                  "group relative flex h-full w-[10px] shrink-0 items-end rounded-sm transition",
                  active && "ring-1 ring-primary ring-offset-1 ring-offset-[#0b1220]",
                )}
              >
                <span
                  className={cn("w-full rounded-sm transition-colors", meta.bar, meta.hover)}
                  style={{ height: `${height * 100}%` }}
                />
              </button>
            );
          })}
          {ordered.length === 0 ? (
            <span className="self-center text-[10px] text-muted-foreground">
              No runs yet — press Test Run.
            </span>
          ) : null}
        </div>
      </div>

      {/* ── the run being shown ───────────────────────────────────────── */}
      <div className="flex min-w-0 shrink-0 flex-col justify-center gap-0.5 border-l border-border pl-4">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold">
          <SummaryIcon
            className={cn("h-3.5 w-3.5", statusMeta[summaryStatus].text, phase === "running" && "animate-spin")}
          />
          <span className={statusMeta[summaryStatus].text}>
            {run ? run.state : "No runs yet"}
          </span>
          <span className="text-muted-foreground">·</span>
          <span className="text-foreground">{run ? formatDuration(runDurationMs(run)) : "—"}</span>
          <span className="text-muted-foreground">·</span>
          <span className="text-foreground">
            {run ? formatRows(run.records_processed) : "0"} records
          </span>
        </span>
        <span className="flex flex-wrap items-center gap-x-2 text-[9px] text-muted-foreground">
          <span>{formatDateTime(run?.started_at ?? run?.created_at)}</span>
          <span className="flex items-center gap-1">
            <Clock className="h-2.5 w-2.5" />
            No scheduler yet
          </span>
          <button
            type="button"
            onClick={onEdit}
            className="flex items-center gap-1 text-primary transition hover:text-primary/80"
          >
            <Pencil className="h-2.5 w-2.5" />
            Edit
          </button>
        </span>
      </div>
    </section>
  );
}
