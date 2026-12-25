"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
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
import { type BarPoint, Gauge, InsightCard, PillBars, StatCard, TargetBar } from "@/shared/components/insights";
import { compactCount, dailyBars } from "../platform-ui";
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
/** The most runs the API returns in one request. Asking for more is refused (422), which left this page's chart and list empty. */
const RUNS_LIMIT = 200;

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

/**
 * Runs per day as the shared chart's bars: one bar per day, the day's total as
 * its height, and how those runs ended in its bubble. The split across the
 * whole period is the green and red strip above the chart.
 */
function runBars(runs: Run[], days: number, now: number): BarPoint[] {
  const today = new Date(new Date(now).toDateString());
  return Array.from({ length: days }, (_, i) => {
    const start = +today - (days - 1 - i) * DAY;
    const inDay = runs.filter((r) => +new Date(r.created_at) >= start && +new Date(r.created_at) < start + DAY);
    const ok = inDay.filter((r) => r.state === "SUCCESS").length;
    const failed = inDay.filter((r) => r.state === "FAILED").length;
    const other = inDay.length - ok - failed;
    const day = new Date(start);
    return {
      label: day.toLocaleDateString(undefined, { day: "numeric", month: "short" }),
      title: day.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" }),
      value: inDay.length,
      note: `${ok} succeeded · ${failed} failed${other ? ` · ${other} running` : ""}`,
    };
  });
}

/** One bar split three ways: how the period's runs ended. */
function Outcomes({ ok, failed, other }: { ok: number; failed: number; other: number }) {
  const total = ok + failed + other;
  if (!total) return null;
  const parts = [
    { label: "Succeeded", n: ok, tone: "bg-success" },
    { label: "Failed", n: failed, tone: "bg-destructive" },
    { label: "Running or queued", n: other, tone: "bg-muted-foreground/50" },
  ].filter((part) => part.n > 0);
  return (
    <div className="flex h-2.5 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={parts.map((part) => `${part.label} ${part.n}`).join(", ")}>
      {parts.map((part) => <span key={part.label} className={cn("block h-full rounded-full", part.tone)} style={{ width: `${(part.n / total) * 100}%` }} title={`${part.label}: ${part.n}`} />)}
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
    <section className="orion-panel rounded-[20px] p-5">
      <h2 className="text-[15px] font-semibold text-foreground">Your Data Belt is empty</h2>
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
  const router = useRouter();
  const go = (section: string) => () => router.push(dataBeltHref(section));
  const { hydrated, signedIn } = useBackendSession();
  const [days, setDays] = useState<(typeof RANGES)[number]["days"]>(30);
  const enabled = hydrated && signedIn;
  const overview = useBeltOverview();
  const health = useQuery({ queryKey: ["databelt", "health"], queryFn: fetchHealth, enabled, refetchInterval: 60_000 });
  const runs = useQuery({ queryKey: ["databelt", "runs", "overview"], queryFn: () => fetchRuns(RUNS_LIMIT), enabled });
  const storage = useQuery({ queryKey: ["databelt", "storage", "overview"], queryFn: fetchStorageOverview, enabled });
  const rules = useQuery({ queryKey: ["databelt", "quality", "rules"], queryFn: fetchQualityRules, enabled });

  // "now" is when the runs were fetched, so rendering stays pure
  const now = runs.dataUpdatedAt;
  const since = now - days * DAY;
  const inRange = (runs.data?.items ?? []).filter((r) => +new Date(r.created_at) >= since);
  const finished = inRange.filter((r) => r.state === "SUCCESS" || r.state === "FAILED");
  // A number that hasn't arrived says "…"; one that failed to load says "—",
  // so a card never claims to be loading after the request has failed.
  const failedToLoad = Boolean(overview.error || runs.error || storage.error || rules.error);
  const pending = failedToLoad ? "—" : "…";
  const pendingNote = failedToLoad ? "Not available" : "Loading…";
  // The API hands back at most RUNS_LIMIT runs, newest first. When that many came back
  // and they don't reach the start of the period, older runs are missing from the count.
  const all = runs.data?.items ?? [];
  const capped = all.length >= RUNS_LIMIT && all.every((r) => +new Date(r.created_at) >= since);
  const daily = dailyBars(storage.data?.growth ?? [], storage.data?.measured_at);
  const written = daily.reduce((n, d) => n + d.value, 0);
  const okCount = inRange.filter((r) => r.state === "SUCCESS").length;
  const failedCount = inRange.filter((r) => r.state === "FAILED").length;
  const successRate = finished.length ? Math.round((finished.filter((r) => r.state === "SUCCESS").length / finished.length) * 100) : null;
  const status = STATUS[health.data?.overall ?? "unknown"];
  const o = overview.data;
  const lake = storage.data?.lakehouse;
  const empty = o && o.sources === 0 && o.pipelines === 0 && (lake?.tables ?? 0) === 0;

  if (hydrated && !signedIn) {
    return (
      <div className="orion-panel flex items-center gap-2 rounded-[20px] p-5 text-sm text-muted-foreground">
        <LogIn className="h-4 w-4" />Sign in to see this workspace&apos;s Data Belt.
        <Link href="/login" className="ml-auto text-primary">Sign in</Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <nav className="flex items-center gap-1 text-xs text-muted-foreground">
            <Link href={dataBeltHref("overview")} className="hover:text-foreground">Data Belt</Link>
            <ChevronRight className="h-3 w-3" />
            <span className="text-foreground">Overview</span>
          </nav>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground">Data Belt</h1>
          <p className={cn("mt-1 flex items-center gap-1.5 text-xs font-medium", status.tone)}>
            {health.isLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <span className={cn("h-2 w-2 rounded-full", status.dot)} />}
            {health.isLoading ? "Checking services…" : status.label}
            {health.data && health.data.overall !== "ok" ? (
              <Link href={dataBeltHref("monitoring")} className="ml-1 font-normal text-primary">See details</Link>
            ) : null}
          </p>
        </div>
        <div className="flex items-center gap-1 rounded-full border border-border/70 bg-foreground/[0.03] p-1" role="radiogroup" aria-label="Time range">
          {RANGES.map((r) => (
            <button key={r.days} type="button" role="radio" aria-checked={days === r.days} onClick={() => setDays(r.days)}
              className={cn("h-7 rounded-full px-3 text-xs font-medium transition", days === r.days ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}>
              {r.label}
            </button>
          ))}
        </div>
      </header>

      {overview.error ? (
        <p role="alert" className="orion-panel p-3 text-xs text-warning">{overview.error.message}</p>
      ) : null}
      {empty ? <GettingStarted /> : null}

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Workspace totals" aria-busy={overview.isPending}>
        <StatCard icon={Database} label="Data sources" value={o ? nf.format(o.sources) : pending} caption={o ? `${o.sourcesHealthy} healthy` : pendingNote} info="Sources connected to this workspace, and how many passed their last check." onClick={go("data-sources")} />
        <StatCard icon={GitBranch} label="Pipelines" value={o ? nf.format(o.pipelines) : pending} caption={o ? `${o.pipelinesActive} active` : pendingNote} info="Pipelines in this workspace, and how many are switched on." onClick={go("pipelines")} />
        <StatCard icon={Activity} label={`Runs · ${days} days`} value={runs.data ? nf.format(inRange.length) : pending} caption={successRate === null ? "No finished runs" : `${successRate}% succeeded`} info="Pipeline runs started in the period. The rate is succeeded out of finished." onClick={go("monitoring")} />
        <StatCard icon={Layers} label="Rows stored" value={lake ? nf.format(lake.rows) : pending} caption={lake ? `${lake.tables} lakehouse ${lake.tables === 1 ? "table" : "tables"}` : pendingNote} info="Rows held in the lakehouse tables." onClick={go("lakehouse")} />
        <StatCard icon={HardDrive} label="Storage used" value={lake ? bytes(lake.bytes) : pending} caption={lake ? `${nf.format(lake.files)} files` : pendingNote} info="Space the lakehouse files take up." onClick={go("storage-optimize")} />
        <StatCard icon={ShieldCheck} label="Quality rules" value={rules.data ? nf.format(rules.data.length) : pending} caption="Checks on your pipelines" info="Data quality rules defined across your pipelines." onClick={go("data-quality")} />
      </section>

      <div className="grid items-stretch gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <InsightCard title="Pipeline runs" subtitle={`Per day, last ${days} days`} bodyClassName="px-5 pb-2 pt-2">
          {runs.isLoading ? <div className="h-52 animate-pulse rounded-xl bg-foreground/5" /> : (
            <>
              <div className="mb-4 flex flex-wrap items-end gap-x-3 gap-y-1">
                <span className="text-[30px] font-semibold leading-9 tracking-tight tabular-nums text-foreground">{nf.format(inRange.length)}</span>
                <span className="pb-1 text-xs text-muted-foreground">{inRange.length === 1 ? "run" : "runs"}{successRate === null ? "" : ` · ${successRate}% of finished runs succeeded`}{capped ? ` · counting the latest ${RUNS_LIMIT} runs only` : ""}</span>
              </div>
              <Outcomes ok={okCount} failed={failedCount} other={inRange.length - okCount - failedCount} />
              <div className="-mx-5 mt-1">
                <PillBars data={runBars(inRange, days, now)} format={(n) => `${nf.format(n)} ${n === 1 ? "run" : "runs"}`} tickFormat={(n) => nf.format(n)} height={244} ariaLabel={`Pipeline runs per day over the last ${days} days`} onSelect={go("monitoring")} empty="No runs in this period." />
              </div>
            </>
          )}
        </InsightCard>

        <InsightCard title="Recent runs" action={<Link href={dataBeltHref("pipelines")} className="text-xs font-medium text-primary transition hover:text-primary/80">All pipelines</Link>} bodyClassName="px-5 pb-4 pt-1">
          {runs.data && runs.data.items.length === 0 ? (
            <p className="mt-6 text-center text-xs text-muted-foreground">No runs yet. Run a pipeline to see it here.</p>
          ) : (
            <ul className="divide-y divide-border/60">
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
        </InsightCard>
      </div>

      <div className="grid items-stretch gap-4 xl:grid-cols-[minmax(0,2.2fr)_minmax(300px,1fr)]">
        <InsightCard title="Rows committed" subtitle="To the lakehouse, per day, last 30 days">
          {storage.data ? (
            <>
              <div className="flex flex-wrap items-end gap-x-3 gap-y-1 px-5 pt-1">
                <span className="text-[30px] font-semibold leading-9 tracking-tight tabular-nums text-foreground">{nf.format(written)}</span>
                <span className="pb-1 text-xs text-muted-foreground">rows written · {nf.format(lake?.rows ?? 0)} stored now</span>
              </div>
              <PillBars data={daily} format={(n) => `${nf.format(n)} rows`} tickFormat={compactCount} height={232} ariaLabel="Rows committed to the lakehouse each day, last 30 days" onSelect={go("storage-optimize")} empty="Nothing was written in the last 30 days." />
            </>
          ) : <div className="m-5 h-56 animate-pulse rounded-xl bg-foreground/5" />}
        </InsightCard>
        <InsightCard title="Run reliability" subtitle={`Last ${days} days`} bodyClassName="flex flex-col justify-between gap-5 px-5 pb-5 pt-2">
          <Gauge share={successRate === null ? null : successRate / 100} value={successRate === null ? "—" : `${successRate}%`} label={successRate === null ? "No finished runs" : "Finished runs that succeeded"} />
          <TargetBar label="Succeeded" value={nf.format(okCount)} targetLabel="Finished" target={nf.format(finished.length)} share={finished.length ? okCount / finished.length : null} />
        </InsightCard>
      </div>
    </div>
  );
}
