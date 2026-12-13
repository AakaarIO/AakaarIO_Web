"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  CheckCircle2,
  ChevronRight,
  Database,
  GitBranch,
  HardDrive,
  Layers,
  Loader2,
  LogIn,
  ShieldCheck,
  XCircle,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/shared/lib/utils";
import { fetchHealth, fetchQualityRules, fetchRuns, fetchStorageOverview, type CheckStatus } from "../../api";
import { dataBeltHref } from "../../constants/sections";
import { useBackendSession, useBeltOverview } from "../../hooks";
import type { Run } from "../../types";

/**
 * Data Belt overview: every number here is this workspace's own, read from
 * the Data Belt API. A new workspace sees zeros and a way to get started,
 * never sample figures.
 */

const RANGES = [
  { days: 7, label: "Last 7 days" },
  { days: 30, label: "Last 30 days" },
  { days: 90, label: "Last 90 days" },
] as const;
const DAY = 24 * 60 * 60 * 1000;

const STATUS: Record<CheckStatus, { label: string; tone: string; dot: string }> = {
  ok: { label: "All systems operational", tone: "text-success", dot: "bg-success" },
  degraded: { label: "Degraded — some services need attention", tone: "text-warning", dot: "bg-warning" },
  down: { label: "A service is down", tone: "text-destructive", dot: "bg-destructive" },
  unconfigured: { label: "Not fully configured", tone: "text-muted-foreground", dot: "bg-muted-foreground" },
  unknown: { label: "Status unknown", tone: "text-muted-foreground", dot: "bg-muted-foreground" },
};

const nf = new Intl.NumberFormat();
function bytes(n: number) {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(v < 10 ? 1 : 0)} ${units[i]}`;
}
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—";
function duration(run: Run) {
  if (!run.started_at || !run.finished_at) return "—";
  const s = Math.max(0, Math.round((+new Date(run.finished_at) - +new Date(run.started_at)) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

function Card({ label, value, note, icon: Icon, href, tone }: { label: string; value: string; note: string; icon: LucideIcon; href: string; tone: string }) {
  return (
    <Link href={dataBeltHref(href)} className="orion-panel orion-panel-hover block p-3">
      <div className="flex items-start justify-between gap-2">
        <p className="truncate text-xs text-muted-foreground">{label}</p>
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg" style={{ backgroundColor: `${tone}1f`, color: tone }}>
          <Icon className="h-3.5 w-3.5" />
        </span>
      </div>
      <p className="mt-2 text-[20px] font-semibold leading-none tracking-tight text-foreground">{value}</p>
      <p className="mt-1 truncate text-xs text-muted-foreground">{note}</p>
    </Link>
  );
}

/** Runs per day in the range, split into succeeded and failed. */
function RunsChart({ runs, days, now }: { runs: Run[]; days: number; now: number }) {
  const today = new Date(new Date(now).toDateString());
  const buckets = Array.from({ length: days }, (_, i) => {
    const start = +today - (days - 1 - i) * DAY;
    const inDay = runs.filter((r) => +new Date(r.created_at) >= start && +new Date(r.created_at) < start + DAY);
    return {
      day: new Date(start),
      ok: inDay.filter((r) => r.state === "SUCCESS").length,
      failed: inDay.filter((r) => r.state === "FAILED").length,
      other: inDay.filter((r) => r.state !== "SUCCESS" && r.state !== "FAILED").length,
    };
  });
  const max = Math.max(1, ...buckets.map((b) => b.ok + b.failed + b.other));
  return (
    <div>
      <div className="flex h-36 items-end gap-[2px]" role="img" aria-label={`Pipeline runs per day over the last ${days} days`}>
        {buckets.map((b) => {
          const total = b.ok + b.failed + b.other;
          return (
            <div key={+b.day} className="flex h-full flex-1 flex-col justify-end" title={`${b.day.toLocaleDateString()}: ${b.ok} succeeded, ${b.failed} failed${b.other ? `, ${b.other} other` : ""}`}>
              {total === 0 ? <div className="h-[2px] rounded-sm bg-foreground/10" /> : null}
              <div className="rounded-t-sm bg-destructive/80" style={{ height: `${(b.failed / max) * 100}%` }} />
              <div className="bg-muted-foreground/40" style={{ height: `${(b.other / max) * 100}%` }} />
              <div className="rounded-b-sm bg-success/80" style={{ height: `${(b.ok / max) * 100}%` }} />
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
        <span>{buckets[0].day.toLocaleDateString(undefined, { day: "numeric", month: "short" })}</span>
        <span className="flex gap-3">
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-success/80" />Succeeded</span>
          <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-destructive/80" />Failed</span>
        </span>
        <span>Today</span>
      </div>
    </div>
  );
}

function GettingStarted() {
  const steps = [
    { n: 1, text: "Connect a data source", href: "data-sources" },
    { n: 2, text: "Register its schema", href: "schema-registry" },
    { n: 3, text: "Ingest into the Lakehouse", href: "lakehouse" },
    { n: 4, text: "Build a pipeline", href: "pipelines" },
  ];
  return (
    <section className="orion-panel p-4">
      <h2 className="text-sm font-semibold text-foreground">Your Data Belt is empty</h2>
      <p className="mt-1 text-xs text-muted-foreground">Nothing has been connected in this workspace yet. These four steps get data flowing.</p>
      <ol className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {steps.map((s) => (
          <li key={s.n}>
            <Link href={dataBeltHref(s.href)} className="orion-glass-control flex items-center gap-2 rounded-lg p-3 text-xs text-foreground hover:border-primary/50">
              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-primary/15 text-xs font-semibold text-primary">{s.n}</span>
              {s.text}
              <ChevronRight className="ml-auto h-3.5 w-3.5 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function DataBeltOverview() {
  const { hydrated, signedIn } = useBackendSession();
  const [days, setDays] = useState<(typeof RANGES)[number]["days"]>(30);
  const enabled = hydrated && signedIn;
  const overview = useBeltOverview();
  const health = useQuery({ queryKey: ["databelt", "health"], queryFn: fetchHealth, enabled, refetchInterval: 60_000 });
  const runs = useQuery({ queryKey: ["databelt", "runs", "overview"], queryFn: () => fetchRuns(500), enabled });
  const storage = useQuery({ queryKey: ["databelt", "storage", "overview"], queryFn: fetchStorageOverview, enabled });
  const rules = useQuery({ queryKey: ["databelt", "quality", "rules"], queryFn: fetchQualityRules, enabled });

  // "now" is when the runs were fetched, so rendering stays pure
  const now = runs.dataUpdatedAt;
  const since = now - days * DAY;
  const inRange = (runs.data?.items ?? []).filter((r) => +new Date(r.created_at) >= since);
  const finished = inRange.filter((r) => r.state === "SUCCESS" || r.state === "FAILED");
  const successRate = finished.length ? Math.round((finished.filter((r) => r.state === "SUCCESS").length / finished.length) * 100) : null;
  const status = STATUS[health.data?.overall ?? "unknown"];
  const o = overview.data;
  const lake = storage.data?.lakehouse;
  const empty = o && o.sources === 0 && o.pipelines === 0 && (lake?.tables ?? 0) === 0;

  if (hydrated && !signedIn) {
    return (
      <div className="orion-panel flex items-center gap-2 p-4 text-xs text-muted-foreground">
        <LogIn className="h-4 w-4" />Sign in to see this workspace&apos;s Data Belt.
        <Link href="/login" className="ml-auto text-primary">Sign in</Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <nav className="flex items-center gap-1 text-xs text-muted-foreground">
            <Link href={dataBeltHref("overview")} className="hover:text-foreground">Data Belt</Link>
            <ChevronRight className="h-3 w-3" />
            <span className="text-foreground">Overview</span>
          </nav>
          <h1 className="mt-0.5 text-[22px] font-semibold leading-tight tracking-tight text-foreground">Data Belt</h1>
          <p className={cn("mt-1 flex items-center gap-1.5 text-xs font-medium", status.tone)}>
            {health.isLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <span className={cn("h-2 w-2 rounded-full", status.dot)} />}
            {health.isLoading ? "Checking services…" : status.label}
            {health.data && health.data.overall !== "ok" ? (
              <Link href={dataBeltHref("monitoring")} className="ml-1 font-normal text-primary">See details</Link>
            ) : null}
          </p>
        </div>
        <div className="flex rounded-lg border border-border p-0.5" role="radiogroup" aria-label="Time range">
          {RANGES.map((r) => (
            <button key={r.days} type="button" role="radio" aria-checked={days === r.days} onClick={() => setDays(r.days)}
              className={cn("h-8 rounded-md px-3 text-xs", days === r.days ? "bg-primary/15 text-foreground" : "text-muted-foreground hover:text-foreground")}>
              {r.label}
            </button>
          ))}
        </div>
      </header>

      {overview.error ? (
        <p role="alert" className="orion-panel p-3 text-xs text-warning">{overview.error.message}</p>
      ) : null}
      {empty ? <GettingStarted /> : null}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6" aria-label="Workspace totals" aria-busy={overview.isPending}>
        <Card label="Data sources" icon={Database} href="data-sources" tone="#2f86e8"
          value={o ? nf.format(o.sources) : "—"} note={o ? `${o.sourcesHealthy} healthy` : "Loading…"} />
        <Card label="Pipelines" icon={GitBranch} href="pipelines" tone="#8c6ee8"
          value={o ? nf.format(o.pipelines) : "—"} note={o ? `${o.pipelinesActive} active` : "Loading…"} />
        <Card label={`Runs · ${days} days`} icon={Activity} href="monitoring" tone="#ff6b00"
          value={runs.data ? nf.format(inRange.length) : "—"} note={successRate === null ? "No finished runs" : `${successRate}% succeeded`} />
        <Card label="Rows stored" icon={Layers} href="lakehouse" tone="#10b981"
          value={lake ? nf.format(lake.rows) : "—"} note={lake ? `${lake.tables} lakehouse ${lake.tables === 1 ? "table" : "tables"}` : "Loading…"} />
        <Card label="Storage used" icon={HardDrive} href="storage-optimize" tone="#f0a51b"
          value={lake ? bytes(lake.bytes) : "—"} note={lake ? `${nf.format(lake.files)} files` : "Loading…"} />
        <Card label="Quality rules" icon={ShieldCheck} href="data-quality" tone="#ed6577"
          value={rules.data ? nf.format(rules.data.length) : "—"} note="Checks on your pipelines" />
      </section>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section className="orion-panel p-4" aria-labelledby="runs-chart">
          <h2 id="runs-chart" className="text-sm font-semibold text-foreground">Pipeline runs</h2>
          <p className="text-xs text-muted-foreground">Per day, last {days} days</p>
          <div className="mt-3">
            {runs.isLoading ? <div className="h-36 animate-pulse rounded-lg bg-foreground/5" /> : <RunsChart runs={inRange} days={days} now={now} />}
          </div>
        </section>

        <section className="orion-panel p-4" aria-labelledby="recent-runs">
          <div className="flex items-center justify-between">
            <h2 id="recent-runs" className="text-sm font-semibold text-foreground">Recent runs</h2>
            <Link href={dataBeltHref("pipelines")} className="text-xs text-primary">All pipelines</Link>
          </div>
          {runs.data && runs.data.items.length === 0 ? (
            <p className="mt-6 text-center text-xs text-muted-foreground">No runs yet. Run a pipeline to see it here.</p>
          ) : (
            <ul className="mt-2 divide-y divide-border">
              {(runs.data?.items ?? []).slice(0, 8).map((r) => (
                <li key={r.id} className="flex items-center gap-2 py-2 text-xs">
                  {r.state === "SUCCESS" ? <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-success" />
                    : r.state === "FAILED" ? <XCircle className="h-3.5 w-3.5 shrink-0 text-destructive" />
                    : <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-muted-foreground" />}
                  <span className="min-w-0 flex-1 truncate text-foreground" title={r.error ?? undefined}>{r.run_type.toLowerCase()} · {when(r.created_at)}</span>
                  <span className="text-muted-foreground">{nf.format(r.records_processed)} rows</span>
                  <span className="w-12 text-right text-muted-foreground">{duration(r)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
