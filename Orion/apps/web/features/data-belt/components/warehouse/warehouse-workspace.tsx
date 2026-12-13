"use client";

import { SkeletonCard } from "@/shared/components/ui/skeleton";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ChevronRight,
  Database,
  Loader2,
  LogIn,
  Play,
  Table2,
  Boxes,
  CheckCircle2,
  Clock,
  XCircle,
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { cn } from "@/shared/lib/utils";
import { dataBeltApi } from "@/shared/lib/api-client";
import { dataBeltHref } from "../../constants/sections";
import { useBackendSession, usePipelines, warehouseTargetFor, type WarehouseRows } from "../../hooks";
import { fetchPipeline, fetchWarehouseCatalog, fetchWarehouseHistory, type WarehouseRelation } from "../../api";
import { BeltHeader, Centered } from "../shell";

/**
 * A SQL console over the workspace's warehouse.
 *
 * The warehouse is where a pipeline's Gold layer lands, so this is the
 * surface that answers "did the data actually arrive, and is it right?".
 * Queries run through `/api/v1/warehouse/query`, which is scoped to this
 * workspace's own warehouse — a query cannot reach another tenant's tables.
 */

const STARTER_SQL = "SELECT * FROM lakehouse.<namespace>.<table> LIMIT 50";
const whKeys = { catalog: ["data-belt", "warehouse", "catalog"] as const, history: ["data-belt", "warehouse", "history"] as const };

/** Relations in this workspace's warehouse; gold-published ones link back to their lakehouse table. */
function CatalogPanel({ onPick }: { onPick: (r: WarehouseRelation) => void }) {
  const catalog = useQuery({ queryKey: whKeys.catalog, queryFn: fetchWarehouseCatalog });
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="orion-panel flex flex-col gap-1.5 p-2.5">
      <span className="text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground">Catalog</span>
      {catalog.isPending ? (
        <p className="text-xs text-muted-foreground">Reading the catalog…</p>
      ) : catalog.isError ? (
        <p className="text-xs text-destructive">{catalog.error.message}</p>
      ) : catalog.data.relations.length === 0 ? (
        <p className="text-xs leading-relaxed text-muted-foreground">
          Nothing published yet. Promote a lakehouse table to gold and publish it — it appears here as{" "}
          <span className="font-mono">lakehouse.namespace.table</span>.
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {catalog.data.relations.map((r) => (
            <li key={r.fqn} className="rounded-md border border-border">
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => setOpen(open === r.fqn ? null : r.fqn)} className="min-w-0 flex-1 px-2 py-1.5 text-left" title={r.fqn}>
                  <span className="block truncate font-mono text-xs text-foreground">{r.fqn}</span>
                  <span className="block text-xs text-muted-foreground">
                    {r.kind} · {r.columns.length} columns{r.source_table ? ` · from ${r.source_table.fqn} v${r.source_table.table_version ?? "—"}` : ""}
                  </span>
                </button>
                <button type="button" onClick={() => onPick(r)} aria-label={`Query ${r.fqn}`} className="mr-1 rounded p-1 text-primary hover:bg-primary/10">
                  <Play className="h-3.5 w-3.5" />
                </button>
              </div>
              {open === r.fqn ? (
                <div className="border-t border-border px-2 py-1.5">
                  <ul className="flex flex-col gap-0.5 font-mono text-xs">
                    {r.columns.map((c) => (
                      <li key={c.name} className="flex justify-between gap-2"><span className="text-foreground">{c.name}</span><span className="text-muted-foreground">{c.type}</span></li>
                    ))}
                  </ul>
                  {r.source_table ? (
                    <Link href={`${dataBeltHref("lakehouse")}?table=${r.source_table.id}`} className="mt-1.5 flex items-center gap-1 text-xs text-primary hover:underline">
                      <Boxes className="h-3 w-3" /> Source: {r.source_table.fqn} · {r.source_table.layer}
                      {r.source_table.published_at ? ` · published ${new Date(r.source_table.published_at).toLocaleString()}` : ""}
                    </Link>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Every query run here, kept server-side — failures included. */
function HistoryPanel({ onPick }: { onPick: (sql: string) => void }) {
  const history = useQuery({ queryKey: whKeys.history, queryFn: () => fetchWarehouseHistory(25) });
  return (
    <section className="orion-panel flex flex-col gap-1.5 p-2.5">
      <span className="text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground">Query history</span>
      {history.isPending ? (
        <p className="text-xs text-muted-foreground">Loading…</p>
      ) : history.isError ? (
        <p className="text-xs text-destructive">{history.error.message}</p>
      ) : history.data.length === 0 ? (
        <p className="text-xs text-muted-foreground">No queries yet.</p>
      ) : (
        <ul className="flex max-h-72 flex-col gap-1 overflow-y-auto">
          {history.data.map((h) => (
            <li key={h.id}>
              <button type="button" onClick={() => onPick(h.sql)} title={h.error ?? h.sql}
                className="w-full rounded-md px-2 py-1 text-left transition hover:bg-foreground/[0.04]">
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  {h.status === "succeeded" ? <CheckCircle2 className="h-3 w-3 text-emerald-400" /> : <XCircle className="h-3 w-3 text-red-400" />}
                  {h.status === "succeeded" ? `${h.row_count}${h.truncated ? "+" : ""} rows` : "failed"} · {h.duration_ms} ms
                  <Clock className="ml-auto h-3 w-3" /> {h.created_at ? new Date(h.created_at).toLocaleTimeString() : ""}
                </span>
                <span className="block truncate font-mono text-xs text-foreground">{h.sql}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function WarehouseWorkspace() {
  const { hydrated, signedIn } = useBackendSession();
  const pipelines = usePipelines();
  const qc = useQueryClient();
  const params = useSearchParams();
  // ?relation=lakehouse.ns.table (from the Lakehouse page or lineage) opens with that table queried
  const relation = params.get("relation");
  const linkedSql = relation && /^[A-Za-z0-9_.]+$/.test(relation) ? `SELECT * FROM ${relation} LIMIT 50` : null;
  const [sql, setSql] = useState(linkedSql ?? STARTER_SQL);

  const runSql = async (statement: string) => {
    try {
      return await dataBeltApi<WarehouseRows & { truncated?: boolean }>("/api/v1/warehouse/query", {
        method: "POST",
        body: { sql: statement },
      });
    } finally {
      qc.invalidateQueries({ queryKey: whKeys.history });
    }
  };
  const query = useMutation({ mutationFn: runSql });
  // A query (not a mutation fired from an effect) runs the deep link once on load.
  const linked = useQuery({
    queryKey: ["data-belt", "warehouse", "linked", linkedSql],
    queryFn: () => runSql(linkedSql!),
    enabled: Boolean(linkedSql) && signedIn,
    staleTime: Infinity,
    retry: false,
  });
  // What the results area shows: the last manual run, else the deep-linked one.
  const result = query.isIdle && linkedSql ? linked : query;
  const pickRelation = (r: { fqn: string }) => {
    const statement = `SELECT * FROM ${r.fqn} LIMIT 50`;
    setSql(statement);
    query.mutate(statement);
  };

  /** Tables this workspace's pipelines load, offered as one-click queries —
   *  only once they really exist in the warehouse (BUG-011), under the
   *  warehouse's own name for them. */
  const tables = useMutation({
    mutationFn: async () => {
      const [details, catalog] = await Promise.all([
        Promise.all((pipelines.data?.items ?? []).map((pipeline) => fetchPipeline(pipeline.id))),
        fetchWarehouseCatalog(),
      ]);
      const found: { pipeline: string; table: string; loaded: boolean }[] = [];
      for (const detail of details) {
        const target = warehouseTargetFor(detail);
        if (!target) continue;
        const relation = catalog.relations.find(
          (r) => r.database === target.database && r.schema === target.schema && r.name === target.table,
        );
        found.push({
          pipeline: detail.name,
          table: relation?.fqn ?? `${target.database}.${target.schema}.${target.table}`,
          loaded: Boolean(relation),
        });
      }
      return found;
    },
  });

  const knownTables = useMemo(() => tables.data ?? [], [tables.data]);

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
          title="Sign in to query the warehouse"
          body="The warehouse belongs to your workspace on the Data Belt API."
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

  return (
    <Shell>
      <div className="grid min-h-0 gap-3 xl:grid-cols-[1fr_300px]">
      <div className="flex min-w-0 flex-col gap-3">
      <section className="orion-panel flex flex-col gap-2 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground">
            Tables loaded by your pipelines
          </span>
          <button
            type="button"
            onClick={() => tables.mutate()}
            disabled={tables.isPending || pipelines.isPending}
            className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs text-primary transition hover:text-primary/80 disabled:opacity-60"
          >
            {tables.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Table2 className="h-3 w-3" />}
            {knownTables.length > 0 ? "Refresh" : "Find them"}
          </button>
        </div>

        {knownTables.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {knownTables.map((entry) => (
              <button
                key={`${entry.pipeline}:${entry.table}`}
                type="button"
                disabled={!entry.loaded}
                onClick={() => {
                  const statement = `SELECT * FROM ${entry.table} LIMIT 50`;
                  setSql(statement);
                  query.mutate(statement);
                }}
                className="rounded-md border border-border px-2 py-1 text-left text-xs text-muted-foreground transition enabled:hover:border-primary enabled:hover:text-primary disabled:cursor-not-allowed disabled:opacity-60"
                title={entry.loaded ? entry.table : "Not loaded yet — run the pipeline after its data reaches Gold"}
              >
                <span className="block font-mono">{entry.table}</span>
                <span className="block text-xs">{entry.loaded ? entry.pipeline : `${entry.pipeline} · not loaded yet`}</span>
              </button>
            ))}
          </div>
        ) : tables.isSuccess ? (
          <p className="text-xs text-muted-foreground">
            None of your pipelines has a Warehouse Load node with a dataset key yet.
          </p>
        ) : null}

        <textarea
          value={sql}
          onChange={(event) => setSql(event.target.value)}
          onKeyDown={(event) => {
            // Ctrl/Cmd+Enter runs, as in every other SQL console.
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
              event.preventDefault();
              query.mutate(sql);
            }
          }}
          rows={5}
          spellCheck={false}
          aria-label="SQL query"
          className="orion-glass-control rounded-lg px-2.5 py-2 font-mono text-xs leading-relaxed text-foreground outline-none"
        />

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => query.mutate(sql)}
            disabled={query.isPending || !sql.trim()}
            className="orion-add-widget flex h-8 items-center gap-2 rounded-lg px-3 text-sm font-semibold disabled:opacity-60"
          >
            {query.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            Run query
          </button>
          <span className="text-xs text-muted-foreground">Ctrl/Cmd + Enter</span>
          {result.isSuccess ? (
            <span className="ml-auto text-xs text-muted-foreground">
              {result.data.row_count} row{result.data.row_count === 1 ? "" : "s"}
              {result.data.truncated ? " · capped at 1,000 — add a LIMIT or a filter" : ""}
            </span>
          ) : null}
        </div>
      </section>

      {result.isError ? (
        <section className="orion-panel border-destructive/40 p-3">
          <p className="flex items-start gap-2 text-xs text-destructive">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="font-mono leading-relaxed">{result.error.message}</span>
          </p>
        </section>
      ) : null}

      {result.isSuccess ? (
        result.data.row_count === 0 ? (
          <Centered
            icon={Database}
            title="No rows"
            body="The query ran but returned nothing. If the table should exist, check that a run has loaded it."
          />
        ) : (
          <div className="orion-panel overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="text-xs uppercase tracking-wider text-muted-foreground">
                  {result.data.columns.map((column) => (
                    <th key={column} className="whitespace-nowrap px-3 py-2 font-medium">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.data.rows.map((row, index) => (
                  <tr
                    key={index}
                    className={cn(
                      "border-t border-border text-xs transition hover:bg-foreground/[0.04]",
                    )}
                  >
                    {row.map((cell, cellIndex) => (
                      <td key={cellIndex} className="whitespace-nowrap px-3 py-1.5 text-foreground">
                        {cell === null ? (
                          <span className="text-muted-foreground">null</span>
                        ) : (
                          String(cell)
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : null}
      </div>
      <aside className="flex flex-col gap-3">
        <CatalogPanel onPick={pickRelation} />
        <HistoryPanel onPick={(statement) => setSql(statement)} />
      </aside>
      </div>
    </Shell>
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
            <span className="text-foreground">Warehouse</span>
          </>
        }
        title="Warehouse"
        subtitle="Query gold tables published from the lakehouse and tables your pipelines load. Read-only, sandboxed, and scoped to this workspace."
      />
      {children}
    </div>
  );
}
