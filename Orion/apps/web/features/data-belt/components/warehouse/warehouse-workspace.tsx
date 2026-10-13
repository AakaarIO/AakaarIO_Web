"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ChevronRight,
  Database,
  Loader2,
  LogIn,
  Play,
  Table2,
} from "lucide-react";
import { useMutation } from "@tanstack/react-query";

import { cn } from "@/shared/lib/utils";
import { dataBeltApi } from "@/shared/lib/api-client";
import { dataBeltHref } from "../../constants/sections";
import { useBackendSession, usePipelines, warehouseTableFor, type WarehouseRows } from "../../hooks";
import { fetchPipeline } from "../../api";
import { BeltHeader, Centered } from "../shell";

/**
 * A SQL console over the workspace's warehouse.
 *
 * The warehouse is where a pipeline's Gold layer lands, so this is the
 * surface that answers "did the data actually arrive, and is it right?".
 * Queries run through `/api/v1/warehouse/query`, which is scoped to this
 * workspace's own warehouse — a query cannot reach another tenant's tables.
 */

const STARTER_SQL = "SELECT * FROM \"orion\".gold.<table> LIMIT 50";

export function WarehouseWorkspace() {
  const { hydrated, signedIn } = useBackendSession();
  const pipelines = usePipelines();
  const [sql, setSql] = useState(STARTER_SQL);

  const query = useMutation({
    mutationFn: (statement: string) =>
      dataBeltApi<WarehouseRows>("/api/v1/warehouse/query", {
        method: "POST",
        body: { sql: statement },
      }),
  });

  /** Tables this workspace's pipelines load, offered as one-click queries. */
  const tables = useMutation({
    mutationFn: async () => {
      const details = await Promise.all(
        (pipelines.data?.items ?? []).map((pipeline) => fetchPipeline(pipeline.id)),
      );
      const found: { pipeline: string; table: string }[] = [];
      for (const detail of details) {
        const table = warehouseTableFor(detail);
        if (table) found.push({ pipeline: detail.name, table });
      }
      return found;
    },
  });

  const knownTables = useMemo(() => tables.data ?? [], [tables.data]);

  if (!hydrated) {
    return (
      <Shell>
        <Centered icon={Loader2} title="Loading" body="Restoring your session." />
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
              className="orion-add-widget flex h-9 items-center gap-2 rounded-lg px-3.5 text-[12px] font-semibold"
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
      <section className="orion-panel flex flex-col gap-2 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[9px] font-semibold uppercase tracking-[.12em] text-muted-foreground">
            Tables loaded by your pipelines
          </span>
          <button
            type="button"
            onClick={() => tables.mutate()}
            disabled={tables.isPending || pipelines.isPending}
            className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] text-primary transition hover:text-primary/80 disabled:opacity-60"
          >
            {tables.isPending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Table2 className="h-3 w-3" />}
            {knownTables.length > 0 ? "Refresh" : "Find them"}
          </button>
        </div>

        {knownTables.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {knownTables.map((entry) => (
              <button
                key={entry.table}
                type="button"
                onClick={() => {
                  const statement = `SELECT * FROM ${entry.table} LIMIT 50`;
                  setSql(statement);
                  query.mutate(statement);
                }}
                className="rounded-md border border-border px-2 py-1 text-left text-[10px] text-muted-foreground transition hover:border-primary hover:text-primary"
                title={entry.table}
              >
                <span className="block font-mono">{entry.table}</span>
                <span className="block text-[9px]">{entry.pipeline}</span>
              </button>
            ))}
          </div>
        ) : tables.isSuccess ? (
          <p className="text-[10px] text-muted-foreground">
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
          className="orion-glass-control rounded-lg px-2.5 py-2 font-mono text-[11.5px] leading-relaxed text-foreground outline-none"
        />

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => query.mutate(sql)}
            disabled={query.isPending || !sql.trim()}
            className="orion-add-widget flex h-8 items-center gap-2 rounded-lg px-3 text-[12px] font-semibold disabled:opacity-60"
          >
            {query.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            Run query
          </button>
          <span className="text-[10px] text-muted-foreground">Ctrl/Cmd + Enter</span>
          {query.isSuccess ? (
            <span className="ml-auto text-[10px] text-muted-foreground">
              {query.data.row_count} row{query.data.row_count === 1 ? "" : "s"}
            </span>
          ) : null}
        </div>
      </section>

      {query.isError ? (
        <section className="orion-panel border-destructive/40 p-3">
          <p className="flex items-start gap-2 text-[11px] text-destructive">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span className="font-mono leading-relaxed">{query.error.message}</span>
          </p>
        </section>
      ) : null}

      {query.isSuccess ? (
        query.data.row_count === 0 ? (
          <Centered
            icon={Database}
            title="No rows"
            body="The query ran but returned nothing. If the table should exist, check that a run has loaded it."
          />
        ) : (
          <div className="orion-panel overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="text-[9px] uppercase tracking-wider text-muted-foreground">
                  {query.data.columns.map((column) => (
                    <th key={column} className="whitespace-nowrap px-3 py-2 font-medium">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {query.data.rows.map((row, index) => (
                  <tr
                    key={index}
                    className={cn(
                      "border-t border-border text-[11px] transition hover:bg-foreground/[0.04]",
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
        subtitle="Query the tables your pipelines load. Scoped to this workspace's own warehouse."
      />
      {children}
    </div>
  );
}
