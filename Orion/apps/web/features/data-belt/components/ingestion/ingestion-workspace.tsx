"use client";

import { SkeletonCard } from "@/shared/components/ui/skeleton";
import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Database,
  Download,
  Loader2,
  LogIn,
  Plug,
  XCircle,
} from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { cn } from "@/shared/lib/utils";
import { dataBeltApi } from "@/shared/lib/api-client";
import { dataBeltHref } from "../../constants/sections";
import {
  beltKeys,
  formatDateTime,
  formatDuration,
  formatRows,
  runDurationMs,
  useBackendSession,
  useDataSources,
  useRuns,
} from "../../hooks";
import type { DataSource, Run } from "../../types";
import { BeltHeader, Centered } from "../shell";
import { friendlyError } from "@/shared/lib/friendly-error";

/**
 * Batch ingestion: pull a registered source into the lakehouse's Bronze
 * layer, without building a pipeline around it first.
 *
 * This is the "does this source actually work end to end" surface — pick a
 * source, choose a chunk size, and watch the Run it produces. The runs table
 * below is filtered to ingestion runs only; pipeline runs live under
 * Monitoring.
 */

export function IngestionWorkspace() {
  const { hydrated, signedIn } = useBackendSession();
  const sources = useDataSources();
  const runs = useRuns();
  const client = useQueryClient();
  const [chunkSize, setChunkSize] = useState(1000);

  const trigger = useMutation({
    mutationFn: (input: { source_id: string; chunk_size: number }) =>
      dataBeltApi<{ run: Run }>("/api/v1/ingestion", { method: "POST", body: input }),
    onSuccess: (result) => {
      toast.success("Ingestion queued", {
        description: `Run #${result.run.id.slice(0, 8).toUpperCase()} — a worker picks it up next.`,
      });
      void client.invalidateQueries({ queryKey: beltKeys.runs });
    },
    onError: (error: Error) =>
      toast.error("Could not start ingestion", { description: error.message }),
  });

  const ingestionRuns = useMemo(
    () => (runs.data?.items ?? []).filter((run) => run.run_type === "ingestion"),
    [runs.data],
  );

  const sourceNames = useMemo(
    () => new Map((sources.data?.items ?? []).map((source) => [source.id, source.name])),
    [sources.data],
  );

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
          title="Sign in to run an ingestion"
          body="Sources and runs belong to your workspace on the Data Belt API."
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

  if (sources.isError) {
    return (
      <Shell>
        <Centered icon={AlertTriangle} title="Could not load sources" body={friendlyError(sources.error)} />
      </Shell>
    );
  }

  const items = sources.data?.items ?? [];

  return (
    <Shell>
      <section className="orion-panel flex flex-wrap items-end gap-3 p-3">
        <label className="flex min-w-[140px] flex-col gap-1">
          <span className="text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground">
            Chunk size
          </span>
          <input
            type="number"
            min={1}
            max={100000}
            value={chunkSize}
            onChange={(event) => setChunkSize(Math.max(1, Number(event.target.value) || 1))}
            className="orion-glass-control h-8 rounded-lg px-2.5 text-sm text-foreground outline-none"
          />
        </label>
        <p className="max-w-lg flex-1 text-xs leading-relaxed text-muted-foreground">
          Rows are read and written in batches of this size, and each batch is checkpointed — an
          interrupted ingestion resumes from the last one rather than starting over.
        </p>
      </section>

      {sources.isPending ? (
        <SkeletonCard className="min-h-[300px] flex-1" lines={6} />
      ) : items.length === 0 ? (
        <Centered
          icon={Database}
          title="No data sources yet"
          body="Register a source first — an HTTP CSV or a REST API needs nothing but a URL."
          action={
            <Link
              href={dataBeltHref("data-sources")}
              className="orion-add-widget flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold"
            >
              Go to Data Sources
            </Link>
          }
        />
      ) : (
        <section className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {items.map((source) => (
            <SourceCard
              key={source.id}
              source={source}
              busy={trigger.isPending && trigger.variables?.source_id === source.id}
              onRun={() => trigger.mutate({ source_id: source.id, chunk_size: chunkSize })}
            />
          ))}
        </section>
      )}

      <section className="orion-panel overflow-hidden">
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <p className="text-sm font-semibold text-foreground">Ingestion runs</p>
          <Link
            href={dataBeltHref("monitoring")}
            className="text-xs text-primary transition hover:text-primary/80"
          >
            All runs
          </Link>
        </div>

        {ingestionRuns.length === 0 ? (
          <p className="p-6 text-center text-xs text-muted-foreground">
            No ingestion has run yet. Pick a source above.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left">
              <thead>
                <tr className="text-xs uppercase tracking-wider text-muted-foreground">
                  <th className="px-3 py-2 font-medium">Run</th>
                  <th className="px-3 py-2 font-medium">Source</th>
                  <th className="px-3 py-2 font-medium">State</th>
                  <th className="px-3 py-2 font-medium">Started</th>
                  <th className="px-3 py-2 font-medium">Duration</th>
                  <th className="px-3 py-2 font-medium">Records</th>
                  <th className="px-3 py-2 font-medium">Detail</th>
                </tr>
              </thead>
              <tbody>
                {ingestionRuns.map((run) => (
                  <tr key={run.id} className="border-t border-border text-xs">
                    <td className="px-3 py-2 font-mono text-xs text-primary">
                      #{run.id.slice(0, 8).toUpperCase()}
                    </td>
                    <td className="px-3 py-2 text-foreground">
                      {run.target_id ? (sourceNames.get(run.target_id) ?? "—") : "—"}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium",
                          run.state === "SUCCESS"
                            ? "bg-success/12 text-success"
                            : run.state === "FAILED"
                              ? "bg-destructive/12 text-destructive"
                              : "bg-info/12 text-info",
                        )}
                      >
                        {run.state === "SUCCESS" ? (
                          <CheckCircle2 className="h-2.5 w-2.5" />
                        ) : run.state === "FAILED" ? (
                          <XCircle className="h-2.5 w-2.5" />
                        ) : (
                          <Loader2 className="h-2.5 w-2.5 animate-spin" />
                        )}
                        {run.state}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {formatDateTime(run.started_at ?? run.created_at)}
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {formatDuration(runDurationMs(run))}
                    </td>
                    <td className="px-3 py-2 text-foreground">
                      {formatRows(run.records_processed)}
                    </td>
                    <td
                      className="max-w-[240px] truncate px-3 py-2 text-muted-foreground"
                      title={run.error ?? run.progress}
                    >
                      {run.error ?? run.progress}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </Shell>
  );
}

function SourceCard({
  source,
  busy,
  onRun,
}: {
  source: DataSource;
  busy: boolean;
  onRun: () => void;
}) {
  const target =
    (source.config.url as string) ??
    (source.config.dataset as string) ??
    (source.config.file_path as string) ??
    (source.config.table as string) ??
    "";

  return (
    <article className="orion-panel flex flex-col gap-2 p-3">
      <div className="flex items-start gap-2">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-primary/12 text-primary">
          <Plug className="h-3.5 w-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{source.name}</p>
          <p className="truncate text-xs text-muted-foreground">{source.connector_type}</p>
        </div>
        {source.last_test_ok === true ? (
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" />
        ) : source.last_test_ok === false ? (
          <XCircle className="h-3.5 w-3.5 shrink-0 text-destructive" />
        ) : null}
      </div>

      {target ? (
        <p className="truncate font-mono text-xs text-muted-foreground" title={target}>
          {target}
        </p>
      ) : null}

      <button
        type="button"
        onClick={onRun}
        disabled={busy}
        className="orion-glass-control mt-auto flex h-8 items-center justify-center gap-2 rounded-lg text-xs text-foreground disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
        Ingest now
      </button>
    </article>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-full flex-col gap-3">
      <BeltHeader
        breadcrumb={
          <>
            <Link href={dataBeltHref("overview")} className="hover:text-foreground">
              Data Belt
            </Link>
            <ChevronRight className="h-3 w-3" />
            <span className="text-foreground">Ingestion</span>
          </>
        }
        title="Ingestion"
        subtitle="Pull a registered source into the Bronze layer on demand, and watch the run it produces."
      />
      {children}
    </div>
  );
}
