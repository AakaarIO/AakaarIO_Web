"use client";

import { SkeletonCard } from "@/shared/components/ui/skeleton";
import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Loader2,
  LogIn,
  RefreshCw,
  XCircle,
} from "lucide-react";

import { cn } from "@/shared/lib/utils";
import { dataBeltHref } from "../../constants/sections";
import {
  formatDateTime,
  formatDuration,
  formatRows,
  runDurationMs,
  useBackendSession,
  usePipelines,
  useRunLogs,
  useRuns,
} from "../../hooks";
import type { Run, RunState } from "../../types";
import { BeltHeader, Centered } from "../shell";
import { MonitoringOverview, type OverviewTab } from "./monitoring-overview";
import { friendlyError } from "@/shared/lib/friendly-error";

/**
 * Every run in the workspace, whatever produced it — a pipeline, an
 * ingestion, a CDC poll. This is the Data Belt's operational view: what ran,
 * how long it took, what it moved, and the log lines the worker wrote while
 * doing it.
 *
 * Runs are polled while any of them is unfinished (see `useRuns`), so a run
 * triggered elsewhere appears here without a refresh.
 */

const STATES: (RunState | "ALL")[] = ["ALL", "RUNNING", "QUEUED", "SUCCESS", "FAILED", "RETRYING"];

const stateMeta: Record<RunState, { className: string; icon: typeof CheckCircle2 }> = {
  SUCCESS: { className: "bg-success/12 text-success", icon: CheckCircle2 },
  FAILED: { className: "bg-destructive/12 text-destructive", icon: XCircle },
  RUNNING: { className: "bg-info/12 text-info", icon: Loader2 },
  QUEUED: { className: "bg-muted-foreground/12 text-muted-foreground", icon: Clock },
  RETRYING: { className: "bg-warning/12 text-warning", icon: RefreshCw },
};

export function MonitoringWorkspace() {
  const { hydrated, signedIn } = useBackendSession();
  const runs = useRuns();
  const pipelines = usePipelines();
  const [filter, setFilter] = useState<RunState | "ALL">("ALL");
  const [openRunId, setOpenRunId] = useState<string | null>(null);
  const [view, setView] = useState<OverviewTab>("metrics");

  const pipelineNames = useMemo(
    () => new Map((pipelines.data?.items ?? []).map((p) => [p.id, p.name])),
    [pipelines.data],
  );

  const items = useMemo(() => {
    const all = runs.data?.items ?? [];
    return filter === "ALL" ? all : all.filter((run) => run.state === filter);
  }, [runs.data, filter]);

  const counts = useMemo(() => {
    const all = runs.data?.items ?? [];
    return {
      ALL: all.length,
      ...Object.fromEntries(
        (["RUNNING", "QUEUED", "SUCCESS", "FAILED", "RETRYING"] as RunState[]).map((state) => [
          state,
          all.filter((run) => run.state === state).length,
        ]),
      ),
    } as Record<string, number>;
  }, [runs.data]);

  if (!hydrated) {
    return (
      <Shell>
        <SkeletonCard className="min-h-[300px] flex-1" lines={6} />
      </Shell>
    );
  }

  if (!signedIn) {
    return (
      <Shell>
        <Centered
          icon={LogIn}
          title="Sign in to see run history"
          body="Runs belong to your workspace on the Data Belt API."
          action={
            <Link
              href="/login"
              className="orion-add-widget flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold"
            >
              Sign in
            </Link>
          }
        />
      </Shell>
    );
  }

  if (runs.isError) {
    return (
      <Shell>
        <Centered icon={AlertTriangle} title="Could not load runs" body={friendlyError(runs.error)} />
      </Shell>
    );
  }

  return (
    <Shell
      action={
        <button
          type="button"
          onClick={() => void runs.refetch()}
          className="orion-glass-control flex h-9 items-center gap-2 rounded-lg px-3 text-sm text-foreground"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", runs.isFetching && "animate-spin")} />
          Refresh
        </button>
      }
    >
      <MonitoringOverview tab={view} onTab={setView} />
      {view === "runs" ? (<>
      <nav className="orion-panel flex flex-wrap gap-1 p-1.5">
        {STATES.map((state) => (
          <button
            key={state}
            type="button"
            onClick={() => setFilter(state)}
            className={cn(
              "rounded-lg px-2.5 py-1.5 text-xs font-medium transition",
              state === filter
                ? "bg-primary/12 text-primary"
                : "text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground",
            )}
          >
            {state === "ALL" ? "All runs" : state}
            <span className="ml-1.5 text-xs text-muted-foreground">{counts[state] ?? 0}</span>
          </button>
        ))}
      </nav>

      {runs.isPending ? (
        <SkeletonCard className="min-h-[300px] flex-1" lines={6} />
      ) : items.length === 0 ? (
        <Centered
          icon={CheckCircle2}
          title={filter === "ALL" ? "No runs yet" : `No ${filter.toLowerCase()} runs`}
          body="Trigger a pipeline or an ingestion, and it will appear here as it happens."
          action={{ label: "Open pipelines", href: dataBeltHref("pipelines") }}
        />
      ) : (
        <div className="orion-panel overflow-x-auto">
          <table className="w-full min-w-[840px] text-left">
            <thead>
              <tr className="text-xs uppercase tracking-wider text-muted-foreground">
                <th className="px-3 py-2 font-medium">Run</th>
                <th className="px-3 py-2 font-medium">State</th>
                <th className="px-3 py-2 font-medium">Target</th>
                <th className="px-3 py-2 font-medium">Started</th>
                <th className="px-3 py-2 font-medium">Duration</th>
                <th className="px-3 py-2 font-medium">Records</th>
                <th className="px-3 py-2 font-medium">Progress / error</th>
              </tr>
            </thead>
            <tbody>
              {items.map((run) => (
                <RunRow
                  key={run.id}
                  run={run}
                  targetName={
                    run.target_id ? (pipelineNames.get(run.target_id) ?? null) : null
                  }
                  open={openRunId === run.id}
                  onToggle={() => setOpenRunId(openRunId === run.id ? null : run.id)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
      </>) : null}
    </Shell>
  );
}

function RunRow({
  run,
  targetName,
  open,
  onToggle,
}: {
  run: Run;
  targetName: string | null;
  open: boolean;
  onToggle: () => void;
}) {
  const meta = stateMeta[run.state];
  const StateIcon = meta.icon;
  const nodeErrors =
    run.output && typeof run.output.node_errors === "object" && run.output.node_errors
      ? (run.output.node_errors as Record<string, string>)
      : {};

  return (
    <>
      <tr
        className={cn(
          "cursor-pointer border-t border-border text-xs transition hover:bg-foreground/[0.04]",
          open && "bg-foreground/[0.04]",
        )}
        onClick={onToggle}
      >
        <td className="px-3 py-2 font-mono text-xs text-primary">
          #{run.id.slice(0, 8).toUpperCase()}
        </td>
        <td className="px-3 py-2">
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
              meta.className,
            )}
          >
            <StateIcon
              className={cn(
                "h-2.5 w-2.5",
                (run.state === "RUNNING" || run.state === "RETRYING") && "animate-spin",
              )}
            />
            {run.state}
          </span>
        </td>
        <td className="px-3 py-2">
          <span className="text-foreground">{run.run_type}</span>
          {targetName ? (
            <span className="block truncate text-xs text-muted-foreground">{targetName}</span>
          ) : null}
        </td>
        <td className="px-3 py-2 text-muted-foreground">
          {formatDateTime(run.started_at ?? run.created_at)}
        </td>
        <td className="px-3 py-2 text-muted-foreground">{formatDuration(runDurationMs(run))}</td>
        <td className="px-3 py-2 text-foreground">{formatRows(run.records_processed)}</td>
        <td className="max-w-[260px] truncate px-3 py-2 text-muted-foreground" title={run.error ?? run.progress}>
          {run.error ?? run.progress}
        </td>
      </tr>
      {open ? (
        <tr className="border-t border-border bg-foreground/[0.03]">
          <td colSpan={7} className="p-3">
            {Object.keys(nodeErrors).length > 0 ? (
              <div className="mb-3">
                <p className="mb-1 text-xs font-semibold uppercase tracking-[.12em] text-destructive">
                  Node failures
                </p>
                <ul className="flex flex-col gap-1">
                  {Object.entries(nodeErrors).map(([key, message]) => (
                    <li key={key} className="font-mono text-xs text-destructive">
                      {key}: {message}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
            <RunLogs runId={run.id} />
          </td>
        </tr>
      ) : null}
    </>
  );
}

function RunLogs({ runId }: { runId: string }) {
  const logs = useRunLogs(runId);

  if (logs.isPending) {
    return (
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin" />
        Loading logs…
      </p>
    );
  }
  if (logs.isError) {
    return <p className="text-xs text-destructive">{logs.error.message}</p>;
  }

  const items = logs.data ?? [];
  if (items.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        This run wrote no log lines. Workers log as they execute each node.
      </p>
    );
  }

  return (
    <>
      <p className="mb-1 text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground">
        {items.length} log line{items.length === 1 ? "" : "s"}
      </p>
      <div className="max-h-56 overflow-y-auto font-mono text-xs leading-relaxed">
        {items.map((entry) => (
          <p key={entry.id} className="flex gap-2">
            <span className="shrink-0 text-muted-foreground">
              {new Date(entry.created_at).toLocaleTimeString()}
            </span>
            <span
              className={cn(
                "w-14 shrink-0 uppercase",
                entry.level === "ERROR"
                  ? "text-destructive"
                  : entry.level === "WARNING"
                    ? "text-warning"
                    : "text-info",
              )}
            >
              {entry.level}
            </span>
            <span className="min-w-0 text-foreground">{entry.message}</span>
          </p>
        ))}
      </div>
    </>
  );
}

function Shell({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="flex min-h-full flex-col gap-3">
      <BeltHeader
        breadcrumb={
          <>
            <Link href={dataBeltHref("overview")} className="hover:text-foreground">
              Data Belt
            </Link>
            <ChevronRight className="h-3 w-3" />
            <span className="text-foreground">Monitoring</span>
          </>
        }
        title="Monitoring"
        subtitle="Measured health of every dependency, run and query metrics, logs, current issues — and every run with the log lines its workers wrote."
        action={action}
      />
      {children}
    </div>
  );
}
