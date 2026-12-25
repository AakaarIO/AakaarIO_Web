"use client";

/**
 * Storage & Optimize — `/api/v1/storage`. Every number is measured from the
 * Delta log / filesystem when the page asks; nothing is estimated except dry
 * runs, which say so. Compaction is safe (row count verified); vacuum and
 * retention delete data, so they always run a dry run first and need the
 * table's name typed back.
 */

import { SkeletonCard } from "@/shared/components/ui/skeleton";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Boxes, Database, Eraser, HardDrive, History, Layers, Loader2, Network, Rows3, Scissors, Search, Sparkles } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { cn } from "@/shared/lib/utils";
import {
  compactTable, fetchStorageJobs, fetchStorageOverview, fetchStorageTable, fetchStorageTables, retentionTable, vacuumTable,
  type StorageTable,
} from "../../api";
import { dataBeltHref } from "../../constants/sections";
import { BeltPageFrame } from "../belt-page-frame";
import { LineageFlow } from "../lineage-flow";
import { ConfirmTyped, ErrorNote, Measured, Pill, Stat, Tabs, Unavailable, ago, compactCount, dailyBars, field, formatBytes, label, when } from "../platform-ui";
import { Centered } from "../shell";
import { type BarPoint, Gauge, InsightCard, PillBars, TargetBar } from "@/shared/components/insights";

const keys = { overview: ["data-belt", "storage", "overview"] as const, tables: ["data-belt", "storage", "tables"] as const,
  table: (id: string) => ["data-belt", "storage", "table", id] as const, jobs: ["data-belt", "storage", "jobs"] as const };
const LAYER_TONE: Record<string, string> = { bronze: "bg-amber-600/70", silver: "bg-slate-300/70", gold: "bg-yellow-400/80" };
const PAGE = 25;

function Overview() {
  const q = useQuery({ queryKey: keys.overview, queryFn: fetchStorageOverview });
  if (q.isPending) return <p className="text-xs text-muted-foreground">Measuring the workspace’s storage…</p>;
  if (q.isError) return <ErrorNote error={q.error} />;
  const o = q.data;
  // Bronze, silver, gold in that order, whatever order the API lists them in.
  const order = ["bronze", "silver", "gold"];
  const layers = Object.entries(o.layers).sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
  const daily = dailyBars(o.growth, o.measured_at);
  const committed = daily.reduce((n, d) => n + d.value, 0);
  const commits = o.growth.reduce((n, g) => n + g.commits, 0);
  const healthy = Math.max(0, o.lakehouse.tables - o.lakehouse.needs_compaction);
  return (
    <section className="flex flex-col gap-4" aria-label="Storage overview">
      <div className="flex justify-end"><Measured at={o.measured_at} onRefresh={() => q.refetch()} busy={q.isFetching} /></div>
      <div className="fill-row [--fill-min:170px]">
        <Stat title="Lakehouse size" value={formatBytes(o.lakehouse.bytes)} note={`${o.lakehouse.tables} tables · Delta`} />
        <Stat title="Data files" value={o.lakehouse.files.toLocaleString()} note={`${o.lakehouse.small_files} under ${formatBytes(o.small_file_bytes)}`} tone={o.lakehouse.small_files > o.lakehouse.tables ? "warn" : undefined} />
        <Stat title="Rows" value={o.lakehouse.rows.toLocaleString()} note="current versions" />
        <Stat title="Need compaction" value={o.lakehouse.needs_compaction} note="tables with >1 small file" tone={o.lakehouse.needs_compaction ? "warn" : "good"} />
        <Stat title="Warehouse size" value={o.warehouse.measurable ? formatBytes(o.warehouse.bytes) : "—"} note={o.warehouse.measurable ? "DuckDB files" : "object store — not measurable here"} />
        <Stat title="Quota" value={o.quota ? `${Math.round((o.quota.used_bytes / o.quota.bytes) * 100)}%` : "—"} note={o.quota ? `${formatBytes(o.quota.used_bytes)} of ${formatBytes(o.quota.bytes)}` : "your plan doesn’t define a storage quota"} />
      </div>
      <div className="grid items-stretch gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)_minmax(280px,0.9fr)]">
        <InsightCard title="Storage by layer" subtitle="Space each layer takes up">
          {layers.length === 0 ? <div className="px-5 pb-5"><Unavailable>No lakehouse tables yet — create one in the Lakehouse.</Unavailable></div> : (
            <PillBars
              data={layers.map<BarPoint>(([name, v]) => ({ label: name[0].toUpperCase() + name.slice(1), value: v.bytes, note: `${v.tables} tables · ${v.rows.toLocaleString()} rows` }))}
              format={formatBytes}
              height={250}
              ariaLabel="Storage used by each layer"
              empty="Nothing stored yet."
            />
          )}
        </InsightCard>
        <InsightCard title="Rows committed" subtitle="Per day, last 30 days">
          <div className="flex flex-wrap items-end gap-x-3 gap-y-1 px-5 pt-1">
            <span className="text-[30px] font-semibold leading-9 tracking-tight tabular-nums text-foreground">{committed.toLocaleString()}</span>
            <span className="pb-1 text-xs text-muted-foreground">rows in {commits.toLocaleString()} {commits === 1 ? "commit" : "commits"}</span>
          </div>
          <PillBars data={daily} format={(n) => `${n.toLocaleString()} rows`} tickFormat={compactCount} height={206} ariaLabel="Rows committed each day, last 30 days" empty="No commits in the last 30 days." />
        </InsightCard>
        <InsightCard title="Table health" subtitle="Tables that don't need compacting" bodyClassName="flex flex-col justify-between gap-5 px-5 pb-5 pt-2">
          <Gauge share={o.lakehouse.tables ? healthy / o.lakehouse.tables : null} value={o.lakehouse.tables ? `${Math.round((100 * healthy) / o.lakehouse.tables)}%` : "—"} label={o.lakehouse.tables ? `${healthy} of ${o.lakehouse.tables} tables healthy` : "No tables yet"} />
          <TargetBar label="Small files" value={o.lakehouse.small_files.toLocaleString()} targetLabel="All data files" target={o.lakehouse.files.toLocaleString()} share={o.lakehouse.files ? o.lakehouse.small_files / o.lakehouse.files : null} />
        </InsightCard>
      </div>
    </section>
  );
}

function TableActions({ t }: { t: StorageTable & { columns: { name: string; data_type: string }[] } }) {
  const qc = useQueryClient();
  const refresh = () => { qc.invalidateQueries({ queryKey: ["data-belt", "storage"] }); };
  const [hours, setHours] = useState(168);
  const [column, setColumn] = useState(t.columns.find((c) => c.data_type === "datetime")?.name ?? "");
  const [cutoff, setCutoff] = useState("");
  const [confirm, setConfirm] = useState<null | "vacuum" | "retention">(null);
  const compact = useMutation({
    mutationFn: () => compactTable(t.id),
    onSuccess: (r) => { toast.success(`Compacted ${r.files_before} → ${r.files_after} files · ${r.rows.toLocaleString()} rows unchanged`); refresh(); },
    onError: (e: Error) => toast.error("Compaction failed", { description: e.message }),
  });
  const vacDry = useMutation({ mutationFn: () => vacuumTable(t.id, { dry_run: true, retention_hours: hours }) });
  const vac = useMutation({
    mutationFn: () => vacuumTable(t.id, { dry_run: false, retention_hours: hours, confirm: t.fqn }),
    onSuccess: (r) => { toast.success(`Removed ${r.files} files (${formatBytes(r.bytes)})`); setConfirm(null); vacDry.reset(); refresh(); },
    onError: (e: Error) => toast.error("Vacuum failed", { description: e.message }),
  });
  const retDry = useMutation({ mutationFn: () => retentionTable(t.id, { dry_run: true, column, cutoff }) });
  const ret = useMutation({
    mutationFn: () => retentionTable(t.id, { dry_run: false, column, cutoff, confirm: t.fqn }),
    onSuccess: (r) => { toast.success(`Deleted ${r.rows_deleted?.toLocaleString()} rows · ${r.rows_remaining?.toLocaleString()} remain`); setConfirm(null); retDry.reset(); refresh(); },
    onError: (e: Error) => toast.error("Retention failed", { description: e.message }),
  });
  const dateCols = t.columns.filter((c) => c.data_type === "datetime");
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground"><Sparkles className="h-3.5 w-3.5 text-primary" /> Compact</span>
        <p className="text-xs text-muted-foreground">Merges small files into larger ones. Data is unchanged — the row count is verified before success is reported.</p>
        <button type="button" onClick={() => compact.mutate()} disabled={compact.isPending || !t.exists || t.files < 2}
          className="orion-add-widget mt-auto flex h-8 w-fit items-center gap-1.5 rounded-lg px-3 text-sm font-semibold disabled:opacity-50"
          title={t.files < 2 ? "Nothing to compact" : undefined}>
          {compact.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} Compact {t.files} file{t.files === 1 ? "" : "s"}
        </button>
      </div>
      <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground"><Eraser className="h-3.5 w-3.5 text-amber-300" /> Vacuum</span>
        <p className="text-xs text-muted-foreground">Deletes data files no version within the window needs. Time travel before the window stops working.</p>
        <label className="flex items-center gap-2 text-xs text-muted-foreground">Keep
          <select value={hours} onChange={(e) => { setHours(Number(e.target.value)); vacDry.reset(); }} className={field} aria-label="Retention window">
            {[168, 336, 720, 2160].map((h) => <option key={h} value={h}>{h / 24} days</option>)}
          </select>
        </label>
        {vacDry.data ? <p className="text-xs text-foreground">Dry run: <b>{vacDry.data.files}</b> files · {formatBytes(vacDry.data.bytes)} would be removed</p> : null}
        <ErrorNote error={vacDry.error} />
        <div className="mt-auto flex gap-2">
          <button type="button" onClick={() => vacDry.mutate()} disabled={vacDry.isPending || !t.exists} className="flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-sm disabled:opacity-50">
            {vacDry.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Dry run
          </button>
          <button type="button" onClick={() => setConfirm("vacuum")} disabled={!vacDry.data || vacDry.data.files === 0}
            className="flex h-8 items-center rounded-lg border border-red-400/40 px-3 text-sm text-red-200 disabled:opacity-40">Vacuum…</button>
        </div>
      </div>
      <div className="flex flex-col gap-2 rounded-lg border border-border p-3">
        <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground"><Scissors className="h-3.5 w-3.5 text-red-300" /> Retention</span>
        <p className="text-xs text-muted-foreground">Deletes rows older than a date. A new Delta version — recoverable by time travel until a vacuum.</p>
        {dateCols.length === 0 ? <Unavailable>This table has no date/time column.</Unavailable> : (
          <div className="grid grid-cols-2 gap-2">
            <select value={column} onChange={(e) => { setColumn(e.target.value); retDry.reset(); }} className={field} aria-label="Date column">
              {dateCols.map((c) => <option key={c.name}>{c.name}</option>)}
            </select>
            <input type="date" value={cutoff} onChange={(e) => { setCutoff(e.target.value); retDry.reset(); }} className={field} aria-label="Delete rows before" />
          </div>
        )}
        {retDry.data ? <p className="text-xs text-foreground">Dry run: <b>{retDry.data.rows_matching?.toLocaleString()}</b> of {retDry.data.rows_total?.toLocaleString()} rows are older</p> : null}
        <ErrorNote error={retDry.error} />
        <div className="mt-auto flex gap-2">
          <button type="button" onClick={() => retDry.mutate()} disabled={retDry.isPending || !cutoff || !column} className="flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-sm disabled:opacity-50">
            {retDry.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Dry run
          </button>
          <button type="button" onClick={() => setConfirm("retention")} disabled={!retDry.data || !retDry.data.rows_matching}
            className="flex h-8 items-center rounded-lg border border-red-400/40 px-3 text-sm text-red-200 disabled:opacity-40">Delete rows…</button>
        </div>
      </div>
      <ConfirmTyped open={confirm === "vacuum"} title={`Vacuum ${t.fqn}?`} phrase={t.fqn} action="Delete files" busy={vac.isPending}
        body={<>Removes {vacDry.data?.files} data files ({formatBytes(vacDry.data?.bytes)}). Versions older than {hours / 24} days can no longer be read. This can’t be undone.</>}
        onConfirm={() => vac.mutate()} onClose={() => setConfirm(null)} />
      <ConfirmTyped open={confirm === "retention"} title={`Delete old rows from ${t.fqn}?`} phrase={t.fqn} action="Delete rows" busy={ret.isPending}
        body={<>Deletes {retDry.data?.rows_matching?.toLocaleString()} rows where <span className="font-mono">{column}</span> is before {cutoff}. The result is verified against this count.</>}
        onConfirm={() => ret.mutate()} onClose={() => setConfirm(null)} />
    </div>
  );
}

const DETAIL_TABS = [
  { id: "maintain", label: "Maintain", icon: Sparkles },
  { id: "jobs", label: "Job history", icon: History },
  { id: "history", label: "Commits", icon: Rows3 },
  { id: "lineage", label: "Dependencies", icon: Network },
] as const;

function Detail({ id }: { id: string }) {
  const [tab, setTab] = useState<(typeof DETAIL_TABS)[number]["id"]>("maintain");
  const q = useQuery({ queryKey: keys.table(id), queryFn: () => fetchStorageTable(id) });
  if (q.isPending) return <SkeletonCard className="min-h-[300px] flex-1" lines={6} />;
  if (q.isError) return <ErrorNote error={q.error} />;
  const t = q.data;
  return (
    <section className="orion-panel flex min-w-0 flex-col gap-3 p-4" aria-label={`Storage detail for ${t.fqn}`}>
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-mono text-[15px] font-semibold text-foreground">{t.fqn} <Pill status="unknown">{t.layer}</Pill></h2>
          <p className="text-xs text-muted-foreground">
            {t.format} · version {t.version ?? "—"} · last commit {ago(t.last_commit_at)} ·{" "}
            <Link className="text-primary hover:underline" href={`${dataBeltHref("lakehouse")}?table=${t.id}`}>open in Lakehouse</Link>
          </p>
        </div>
        <div className="ml-auto"><Measured at={t.measured_at} onRefresh={() => q.refetch()} busy={q.isFetching} /></div>
      </header>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat title="Size" value={formatBytes(t.bytes)} />
        <Stat title="Files" value={t.files} note={`${t.small_files} small`} tone={t.needs_compaction ? "warn" : undefined} />
        <Stat title="Rows" value={t.rows.toLocaleString()} />
        <Stat title="Served as" value={t.warehouse_relation ? <span className="font-mono text-sm">{t.warehouse_relation}</span> : "—"} note={t.warehouse_relation ? "warehouse relation" : "not published"} />
      </div>
      {t.error ? <ErrorNote error={t.error} /> : null}
      <Tabs tabs={[...DETAIL_TABS]} value={tab} onChange={setTab} label="Table sections" />
      {tab === "maintain" ? <TableActions t={t} />
        : tab === "jobs" ? (
          t.jobs.length === 0 ? <Unavailable>No maintenance has run on this table.</Unavailable> : (
            <ul className="flex flex-col gap-1.5">
              {t.jobs.map((j) => (
                <li key={j.id} className="flex flex-wrap items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-xs">
                  <Pill status={j.state} /> <span className="font-mono text-foreground">{j.type}</span>
                  <span className="text-muted-foreground">{when(j.created_at)}</span>
                  <span className="ml-auto truncate text-muted-foreground">{j.error ?? (j.output ? Object.entries(j.output).filter(([k]) => k !== "sample").map(([k, v]) => `${k}: ${v}`).join(" · ") : "")}</span>
                </li>
              ))}
            </ul>
          ))
          : tab === "history" ? (
            <ul className="flex flex-col gap-1 text-xs">
              {t.history.map((h) => (
                <li key={h.version} className="flex gap-3 rounded-md border border-border px-2.5 py-1.5">
                  <span className="font-mono text-foreground">v{h.version}</span><span>{h.operation}</span>
                  <span className="text-muted-foreground">{when(h.timestamp)}</span>
                  <span className="ml-auto text-muted-foreground">+{h.files_added ?? 0} / −{h.files_removed ?? 0} files</span>
                </li>
              ))}
            </ul>
          ) : <LineageFlow graph={t.lineage} empty="Nothing depends on this table yet." />}
    </section>
  );
}

export function StorageWorkspace() {
  const router = useRouter();
  const params = useSearchParams();
  const [q, setQ] = useState("");
  const [layer, setLayer] = useState("");
  const [sort, setSort] = useState("bytes");
  const [page, setPage] = useState(0);
  const [view, setView] = useState<"tables" | "jobs">("tables");
  const tables = useQuery({ queryKey: [...keys.tables, q, layer, sort, page], queryFn: () => fetchStorageTables({ q, layer, sort, limit: PAGE, offset: page * PAGE }) });
  const jobs = useQuery({ queryKey: keys.jobs, queryFn: () => fetchStorageJobs(50), enabled: view === "jobs" });
  const selected = params.get("table");
  const pages = useMemo(() => Math.max(1, Math.ceil((tables.data?.total ?? 0) / PAGE)), [tables.data]);
  return (
    <BeltPageFrame title="Storage & Optimize" subtitle="What your lakehouse and warehouse occupy, measured from the Delta log — and the maintenance that keeps them efficient. Destructive jobs always dry-run first.">
      <Overview />
      <Tabs tabs={[{ id: "tables", label: "Inventory", icon: Boxes }, { id: "jobs", label: "Job history", icon: History }]} value={view} onChange={setView} label="Storage views" />
      {view === "jobs" ? (
        jobs.isPending ? <p className="text-xs text-muted-foreground">Loading jobs…</p> : jobs.isError ? <ErrorNote error={jobs.error} /> :
          jobs.data.items.length === 0 ? <Unavailable>No storage jobs have run yet.</Unavailable> : (
            <div className="orion-panel overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead><tr className="text-xs uppercase tracking-wider text-muted-foreground">{["State", "Job", "Table", "Started", "Result"].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
                <tbody>
                  {jobs.data.items.map((j) => (
                    <tr key={j.id} className="border-t border-border">
                      <td className="px-3 py-1.5"><Pill status={j.state} /></td><td className="px-3 py-1.5 font-mono">{j.type}</td>
                      <td className="px-3 py-1.5 font-mono">{j.table ?? "—"}</td><td className="px-3 py-1.5 text-muted-foreground">{when(j.created_at)}</td>
                      <td className="max-w-[360px] truncate px-3 py-1.5 text-muted-foreground">{j.error ?? JSON.stringify(j.output ?? {})}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <label className="orion-glass-control flex items-center gap-1.5 rounded-md px-2 py-1.5">
              <Search className="h-3.5 w-3.5 text-muted-foreground" />
              <input value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} placeholder="Search tables" aria-label="Search tables" className="w-44 bg-transparent text-xs outline-none" />
            </label>
            <select value={layer} onChange={(e) => { setLayer(e.target.value); setPage(0); }} className={field} aria-label="Layer">
              <option value="">All layers</option><option value="bronze">Bronze</option><option value="silver">Silver</option><option value="gold">Gold</option>
            </select>
            <select value={sort} onChange={(e) => setSort(e.target.value)} className={field} aria-label="Sort by">
              {[["bytes", "Largest"], ["files", "Most files"], ["small_files", "Most small files"], ["rows", "Most rows"], ["last_commit", "Recently changed"], ["name", "Name"]].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            {tables.data ? <span className="ml-auto text-xs text-muted-foreground">{tables.data.total} tables</span> : null}
          </div>
          {tables.isPending ? <SkeletonCard className="min-h-[300px] flex-1" lines={6} /> : tables.isError ? <ErrorNote error={tables.error} /> :
            tables.data.items.length === 0 ? <Centered icon={HardDrive} title="No tables match" body="Create lakehouse tables in the Lakehouse; they appear here with their footprint." action={{ label: "Open Lakehouse", href: dataBeltHref("lakehouse") }} /> : (
              <div className="orion-panel overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead><tr className="text-xs uppercase tracking-wider text-muted-foreground">
                    {["Table", "Layer", "Size", "Files", "Small", "Rows", "Version", "Last commit", "Status"].map((h) => <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">{h}</th>)}
                  </tr></thead>
                  <tbody>
                    {tables.data.items.map((t) => (
                      <tr key={t.id} className={cn("cursor-pointer border-t border-border transition hover:bg-foreground/[0.04]", selected === t.id && "bg-primary/10")}
                        onClick={() => router.replace(`?table=${t.id}`, { scroll: false })}>
                        <td className="px-3 py-1.5"><button type="button" className="font-mono text-foreground hover:text-primary" onClick={() => router.replace(`?table=${t.id}`, { scroll: false })}>{t.fqn}</button></td>
                        <td className="px-3 py-1.5 capitalize">{t.layer}</td><td className="px-3 py-1.5">{formatBytes(t.bytes)}</td>
                        <td className="px-3 py-1.5">{t.files}</td><td className={cn("px-3 py-1.5", t.small_files > 1 && "text-amber-300")}>{t.small_files}</td>
                        <td className="px-3 py-1.5">{t.rows.toLocaleString()}</td><td className="px-3 py-1.5">{t.version ?? "—"}</td>
                        <td className="px-3 py-1.5 text-muted-foreground">{ago(t.last_commit_at)}</td>
                        <td className="px-3 py-1.5">{t.error ? <Pill status="error">unreadable</Pill> : !t.exists ? <Pill status="unknown">empty</Pill> : t.needs_compaction ? <Pill status="warning">compact</Pill> : <Pill status="ok">healthy</Pill>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {pages > 1 ? (
                  <div className="flex items-center justify-end gap-2 border-t border-border px-3 py-1.5 text-xs">
                    <button type="button" disabled={page === 0} onClick={() => setPage(page - 1)} className="rounded px-2 py-0.5 disabled:opacity-40">Previous</button>
                    <span className="text-muted-foreground">Page {page + 1} of {pages}</span>
                    <button type="button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)} className="rounded px-2 py-0.5 disabled:opacity-40">Next</button>
                  </div>
                ) : null}
              </div>
            )}
          {selected ? <Detail key={selected} id={selected} /> : null}
        </>
      )}
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Database className="h-3 w-3" /> Lakehouse: Delta Lake · Warehouse: DuckDB <Layers className="ml-2 h-3 w-3" /> Compaction also runs nightly when a job worker is running.
      </p>
    </BeltPageFrame>
  );
}
