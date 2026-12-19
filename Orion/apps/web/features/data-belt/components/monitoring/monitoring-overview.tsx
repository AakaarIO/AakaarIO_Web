"use client";

/**
 * Monitoring overview — `/api/v1/monitoring` + `/api/v1/logs`. Health checks
 * are run when asked and carry their own timestamp; "unconfigured" and
 * "down" are never shown as healthy. Metrics come from the database (runs,
 * warehouse queries, commits) and this API process's request counters, which
 * say since when. Issues are derived from current state — not an alerting
 * system, and labelled as such.
 */

import { useState } from "react";
import { Activity, AlertTriangle, CheckCircle2, CircleDashed, Gauge, ScrollText, XCircle } from "lucide-react";
import { useQuery } from "@tanstack/react-query";

import { cn } from "@/shared/lib/utils";
import { fetchHealth, fetchIssues, fetchLogs, fetchMonitoringMetrics, type CheckStatus } from "../../api";
import { ErrorNote, Measured, Pill, Stat, Tabs, Unavailable, ago, field, formatMs, label, when } from "../platform-ui";

const STATUS_ICON: Record<CheckStatus, typeof CheckCircle2> = { ok: CheckCircle2, degraded: AlertTriangle, down: XCircle, unconfigured: CircleDashed, unknown: CircleDashed };
const RANGES = [[1, "1 hour"], [24, "24 hours"], [168, "7 days"], [720, "30 days"]] as const;

function Health() {
  const q = useQuery({ queryKey: ["data-belt", "monitoring", "health"], queryFn: fetchHealth, refetchInterval: 60_000 });
  if (q.isPending) return <p className="text-xs text-muted-foreground">Checking each dependency…</p>;
  if (q.isError) return <ErrorNote error={q.error} />;
  const h = q.data;
  return (
    <section className="flex flex-col gap-2" aria-label="Service health">
      <div className="flex items-center gap-2">
        <span className={label}>Service health</span> <Pill status={h.overall}>{h.overall === "ok" ? "all healthy" : h.overall}</Pill>
        <span className="ml-auto"><Measured at={h.checked_at} onRefresh={() => q.refetch()} busy={q.isFetching} /></span>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {h.checks.map((c) => {
          const Icon = STATUS_ICON[c.status] ?? CircleDashed;
          return (
            <li key={c.name} className="orion-panel flex flex-col gap-1 px-3 py-2">
              <span className="flex items-center gap-1.5 text-sm font-medium text-foreground">
                <Icon className={cn("h-3.5 w-3.5", c.status === "ok" ? "text-emerald-400" : c.status === "down" ? "text-red-400" : c.status === "degraded" ? "text-amber-400" : "text-slate-400")} aria-hidden />
                {c.name} <span className="ml-auto"><Pill status={c.status} /></span>
              </span>
              {/* setup detail (server settings) folded away: plain words first */}
              {c.status === "ok" ? <span className="text-xs text-muted-foreground">{c.detail}</span> : (
                <details className="text-xs text-muted-foreground">
                  <summary className="cursor-pointer">{c.status === "down" ? "Not reachable" : "Not set up yet"}</summary>
                  <span className="mt-1 block font-mono">{c.detail}</span>
                </details>
              )}
              <span className="text-xs text-muted-foreground">{formatMs(c.latency_ms)} · checked {ago(c.checked_at)}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Metrics({ hours }: { hours: number }) {
  const q = useQuery({ queryKey: ["data-belt", "monitoring", "metrics", hours], queryFn: () => fetchMonitoringMetrics(hours) });
  if (q.isPending) return <p className="text-xs text-muted-foreground">Reading metrics…</p>;
  if (q.isError) return <ErrorNote error={q.error} />;
  const m = q.data;
  const failed = m.runs.by_type.reduce((n, r) => n + r.failed, 0);
  const max = Math.max(1, ...m.runs.series.map((p) => p.success + p.failed + p.other));
  return (
    <section className="flex flex-col gap-3" aria-label="Metrics">
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Stat title="Runs" value={m.runs.total} note={`${failed} failed`} tone={failed ? "bad" : undefined} />
        <Stat title="Warehouse queries" value={m.warehouse_queries.total} note={`p95 ${formatMs(m.warehouse_queries.p95_ms)} · ${m.warehouse_queries.failed} failed`} tone={m.warehouse_queries.failed ? "warn" : undefined} />
        <Stat title="Rows committed" value={m.lakehouse.rows_written.toLocaleString()} note={`${m.lakehouse.commits} commits · ${m.lakehouse.rows_rejected} rejected`} />
        <Stat title="API requests" value={m.api_requests.routes.reduce((n, r) => n + r.requests, 0).toLocaleString()} note={`this process, since ${ago(m.api_requests.since)}`} />
      </div>
      <div className="orion-panel flex flex-col gap-2 p-3">
        <span className={label}>Runs per {m.bucket} · success / failed / other</span>
        {m.runs.series.length === 0 ? <Unavailable>No runs in this range.</Unavailable> : (
          <div className="flex h-24 items-end gap-1" role="img" aria-label={`Runs per ${m.bucket}`}>
            {m.runs.series.map((p) => {
              const total = p.success + p.failed + p.other;
              return (
                <span key={p.at} title={`${when(p.at)}: ${p.success} ok, ${p.failed} failed, ${p.other} other`} className="flex min-w-[6px] flex-1 flex-col-reverse overflow-hidden rounded-t" style={{ height: `${Math.max(6, (total / max) * 100)}%` }}>
                  <span className="bg-emerald-500/70" style={{ flex: p.success }} /><span className="bg-red-500/80" style={{ flex: p.failed }} /><span className="bg-slate-400/60" style={{ flex: p.other }} />
                </span>
              );
            })}
          </div>
        )}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="orion-panel overflow-x-auto">
          <table className="w-full text-left text-xs">
            <caption className={cn(label, "px-3 pt-2 text-left")}>By job type</caption>
            <thead><tr className="text-xs uppercase tracking-wider text-muted-foreground">{["Type", "Runs", "Failed", "Failure rate", "p50", "p95"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>{m.runs.by_type.map((r) => (
              <tr key={r.type} className="border-t border-border"><td className="px-3 py-1.5 font-mono">{r.type}</td><td className="px-3 py-1.5">{r.total}</td>
                <td className={cn("px-3 py-1.5", r.failed && "text-red-300")}>{r.failed}</td><td className="px-3 py-1.5">{Math.round(r.failure_rate * 100)}%</td>
                <td className="px-3 py-1.5">{formatMs(r.p50_ms)}</td><td className="px-3 py-1.5">{formatMs(r.p95_ms)}</td></tr>
            ))}</tbody>
          </table>
          {m.runs.by_type.length === 0 ? <p className="px-3 pb-2 text-xs text-muted-foreground">No runs in this range.</p> : null}
        </div>
        <div className="orion-panel overflow-x-auto">
          <table className="w-full text-left text-xs">
            <caption className={cn(label, "px-3 pt-2 text-left")}>API routes · {m.api_requests.scope}</caption>
            <thead><tr className="text-xs uppercase tracking-wider text-muted-foreground">{["Route", "Requests", "5xx", "Mean"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>{m.api_requests.routes.slice(0, 10).map((r) => (
              <tr key={`${r.method} ${r.path}`} className="border-t border-border"><td className="max-w-[260px] truncate px-3 py-1.5 font-mono">{r.method} {r.path}</td>
                <td className="px-3 py-1.5">{r.requests}</td><td className={cn("px-3 py-1.5", r.errors_5xx && "text-red-300")}>{r.errors_5xx}</td><td className="px-3 py-1.5">{formatMs(r.mean_ms)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Measured {ago(m.measured_at)} · range since {when(m.since)}</p>
    </section>
  );
}

function Issues({ hours }: { hours: number }) {
  const q = useQuery({ queryKey: ["data-belt", "monitoring", "issues", hours], queryFn: () => fetchIssues(hours) });
  if (q.isPending) return <p className="text-xs text-muted-foreground">Checking for problems…</p>;
  if (q.isError) return <ErrorNote error={q.error} />;
  return (
    <section className="flex flex-col gap-2" aria-label="Active issues">
      <p className="text-xs text-muted-foreground">{q.data.note} Last activity: {ago(q.data.last_activity_at)}.</p>
      {q.data.issues.length === 0 ? <Unavailable>No problems found in this range.</Unavailable> : (
        <ul className="flex flex-col gap-1.5">
          {q.data.issues.map((i, n) => (
            <li key={n} className="orion-panel flex flex-wrap items-center gap-2 px-3 py-2 text-xs">
              <Pill status={i.severity} /> <span className="font-medium text-foreground">{i.title}</span>
              <span className="text-muted-foreground">{i.source}</span>
              <span className="ml-auto text-muted-foreground">last seen {ago(i.last_seen)}</span>
              {i.detail ? <details className="w-full text-xs text-muted-foreground"><summary className="cursor-pointer">Technical details</summary><p className="mt-1 break-words font-mono">{i.detail}</p></details> : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Logs({ hours }: { hours: number }) {
  const [level, setLevel] = useState("");
  const [qtext, setQtext] = useState("");
  const q = useQuery({ queryKey: ["data-belt", "monitoring", "logs", level, hours],
    queryFn: () => fetchLogs({ level, since: new Date(Date.now() - hours * 3600_000).toISOString(), limit: 200 }) });
  const rows = (q.data ?? []).filter((l) => !qtext || `${l.message} ${l.source}`.toLowerCase().includes(qtext.toLowerCase()));
  return (
    <section className="flex flex-col gap-2" aria-label="Logs">
      <div className="flex flex-wrap gap-2">
        <select value={level} onChange={(e) => setLevel(e.target.value)} className={field} aria-label="Level">
          <option value="">All levels</option>{["DEBUG", "INFO", "WARNING", "ERROR"].map((l) => <option key={l}>{l}</option>)}</select>
        <input value={qtext} onChange={(e) => setQtext(e.target.value)} placeholder="Search messages" className={cn(field, "w-56")} aria-label="Search log messages" />
        <span className="ml-auto text-xs text-muted-foreground">newest 200 in range · secrets are redacted at write time</span>
      </div>
      {q.isPending ? <p className="text-xs text-muted-foreground">Loading logs…</p> : q.isError ? <ErrorNote error={q.error} /> : rows.length === 0 ? <Unavailable>No log entries in this range.</Unavailable> : (
        <div className="orion-panel max-h-96 overflow-auto">
          <table className="w-full text-left text-xs">
            <thead className="sticky top-0 bg-background"><tr className="text-xs uppercase tracking-wider text-muted-foreground">{["Time", "Level", "Source", "Message", "Run"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>{rows.map((l) => (
              <tr key={l.id} className="border-t border-border align-top">
                <td className="whitespace-nowrap px-3 py-1 text-muted-foreground">{when(l.created_at)}</td>
                <td className="px-3 py-1"><Pill status={l.level === "ERROR" ? "error" : l.level === "WARNING" ? "warning" : "unknown"}>{l.level.toLowerCase()}</Pill></td>
                <td className="px-3 py-1 font-mono">{l.source}</td><td className="px-3 py-1 text-foreground">{l.message}</td>
                <td className="px-3 py-1 font-mono text-muted-foreground">{l.run_id ? l.run_id.slice(0, 8) : "—"}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </section>
  );
}

const TABS = [{ id: "metrics", label: "Metrics", icon: Gauge }, { id: "issues", label: "Issues", icon: AlertTriangle }, { id: "logs", label: "Logs", icon: ScrollText }, { id: "runs", label: "Runs", icon: Activity }] as const;
export type OverviewTab = (typeof TABS)[number]["id"];

export function MonitoringOverview({ tab, onTab }: { tab: OverviewTab; onTab: (t: OverviewTab) => void }) {
  const [hours, setHours] = useState(24);
  return (
    <div className="flex flex-col gap-3">
      <Health />
      <div className="flex flex-wrap items-center gap-2">
        <Tabs tabs={[...TABS]} value={tab} onChange={onTab} label="Monitoring views" />
        {tab !== "runs" ? (
          <select value={hours} onChange={(e) => setHours(Number(e.target.value))} className={cn(field, "ml-auto")} aria-label="Time range">
            {RANGES.map(([h, l]) => <option key={h} value={h}>Last {l}</option>)}
          </select>
        ) : null}
      </div>
      {tab === "metrics" ? <Metrics hours={hours} /> : tab === "issues" ? <Issues hours={hours} /> : tab === "logs" ? <Logs hours={hours} /> : null}
    </div>
  );
}
