"use client";

import { useMemo, useState } from "react";
import { CheckCircle2, CircleDollarSign, Download, FileBarChart2, Goal, RefreshCw, Trophy, UsersRound } from "lucide-react";
import { useAnalyticsData } from "@/features/analytics/live-data";
import { useDealStages } from "@/features/crm/api";
import { useTasks } from "@/features/crm/api";
import { EmptyState } from "@/shared/components/ui/empty-state";
import { cn } from "@/shared/lib/utils";
import { formatMoney } from "@/shared/lib/money";

/**
 * Reports, from this company's own leads, deals and tasks. Nothing here is
 * sample data: a new workspace sees empty panels until it has records.
 */

const DAY = 86_400_000;
const PERIODS = [
  { id: "7", label: "Last 7 days", days: 7 },
  { id: "30", label: "Last 30 days", days: 30 },
  { id: "90", label: "Last 90 days", days: 90 },
  { id: "365", label: "Last 12 months", days: 365 },
  { id: "custom", label: "Custom range", days: 0 },
] as const;
const TABS = ["Overview", "Leads", "Deals", "Tasks"] as const;
const SOURCE_COLORS = ["#7566e8", "#2687dc", "#b96223", "#e8a522", "#db6575", "#22c55e", "#60708d"];

const money = (n: number) => formatMoney(n);
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
const within = (iso: string | null | undefined, from: number, to = Infinity) => {
  if (!iso) return false;
  const at = new Date(iso).getTime();
  return at >= from && at <= to;
};
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function Panel({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn("orion-panel min-w-0 overflow-hidden", className)}>
      <header className="border-b border-border/70 px-4 py-3">
        <h2 className="text-xs font-semibold text-foreground">{title}</h2>
      </header>
      {children}
    </section>
  );
}

function Metric({ label, value, hint, icon: Icon, color }: { label: string; value: string; hint: string; icon: typeof Goal; color: string }) {
  return (
    <div className="orion-panel p-4">
      <div className="flex justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-foreground">{value}</p>
          <p className="mt-1 truncate text-[11px] text-muted-foreground">{hint}</p>
        </div>
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg" style={{ background: `${color}22`, color }}>
          <Icon className="h-5 w-5" />
        </span>
      </div>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="px-4 py-8 text-center text-xs text-muted-foreground">{text}</p>;
}

export function ReportsWorkspace() {
  const { dealStageOrder, dealStageMeta } = useDealStages();
  const data = useAnalyticsData();
  const tasksQuery = useTasks();
  const [tab, setTab] = useState<(typeof TABS)[number]>("Overview");
  const [periodId, setPeriodId] = useState<(typeof PERIODS)[number]["id"]>("30");
  const [owner, setOwner] = useState("all");
  const period = PERIODS.find((p) => p.id === periodId)!;
  // A custom range: whole days, start to end, in the browser's own calendar.
  const [customFrom, setCustomFrom] = useState(() => isoDay(Date.now() - 30 * DAY));
  const [customTo, setCustomTo] = useState(() => isoDay(Date.now()));
  const custom = periodId === "custom";
  const customStart = new Date(`${customFrom}T00:00:00`).getTime();
  const customEnd = new Date(`${customTo}T23:59:59.999`).getTime();
  const customOk = custom && Number.isFinite(customStart) && Number.isFinite(customEnd) && customStart <= customEnd;
  // The window is fixed when the data arrives, so the page doesn't recompute every render.
  const from = customOk ? customStart : (data.updatedAt || 0) - (period.days || 30) * DAY;
  const to = customOk ? customEnd : Infinity;
  const days = customOk ? Math.max(1, Math.ceil((customEnd - customStart) / DAY)) : period.days || 30;
  const periodLabel = customOk ? `${new Date(customStart).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })} – ${new Date(customEnd).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}` : period.label;

  const r = useMemo(() => {
    const leadsAll = owner === "all" ? data.leads : data.leads.filter((l) => (l.ownerId ?? "none") === owner);
    const leads = leadsAll.filter((l) => within(l.createdAt, from, to));
    const deals = data.deals;
    const open = deals.filter((d) => d.outcome === "open");
    const won = deals.filter((d) => d.outcome === "won" && within(d.closeDate, from, to));
    const lost = deals.filter((d) => d.outcome === "lost" && within(d.closeDate, from, to));
    const tasks = (tasksQuery.data ?? []).filter((t) => owner === "all" || (t.assigned_to ?? "none") === owner);
    const doneInPeriod = tasks.filter((t) => t.status === "COMPLETED" && within(t.completed_at, from, to));
    const openTasks = tasks.filter((t) => t.status === "OPEN");

    // leads per bucket: days for short periods, weeks for 90 days, months for a year
    const size = days <= 31 ? DAY : days <= 120 ? 7 * DAY : 30 * DAY;
    const count = Math.max(1, Math.ceil((days * DAY) / size));
    const buckets = Array.from({ length: count }, (_, i) => ({ start: from + i * size, n: 0 }));
    for (const l of leads) {
      const i = Math.min(count - 1, Math.floor((new Date(l.createdAt).getTime() - from) / size));
      if (i >= 0) buckets[i].n += 1;
    }

    const sources = new Map<string, number>();
    for (const l of leads) sources.set(l.source || "Other", (sources.get(l.source || "Other") ?? 0) + 1);
    const bySource = [...sources.entries()].sort((a, b) => b[1] - a[1]);

    // the workspace's real pipeline, in its own order and colours
    const byStage = dealStageOrder.map((id) => {
      const list = deals.filter((d) => d.stage === id);
      const meta = dealStageMeta[id];
      return { id, label: meta?.label ?? "—", color: meta?.color ?? "#60708d", n: list.length, value: list.reduce((sum, d) => sum + d.value, 0) };
    });

    const activity = [
      ...leads.map((l) => ({ at: l.createdAt, icon: UsersRound, what: "New lead", who: `${l.name}${l.company ? ` · ${l.company}` : ""}` })),
      ...won.map((d) => ({ at: d.closeDate, icon: Trophy, what: "Deal won", who: `${d.name} · ${money(d.value)}` })),
      ...doneInPeriod.map((t) => ({ at: t.completed_at!, icon: CheckCircle2, what: "Task completed", who: `${t.title}${t.assignee_name ? ` · ${t.assignee_name}` : ""}` })),
    ]
      .sort((a, b) => +new Date(b.at) - +new Date(a.at))
      .slice(0, 8);

    return {
      leads,
      open,
      won,
      lost,
      revenue: won.reduce((s, d) => s + d.value, 0),
      winRate: won.length + lost.length ? Math.round((100 * won.length) / (won.length + lost.length)) : null,
      buckets,
      bySource,
      byStage,
      topDeals: [...open].sort((a, b) => b.value - a.value).slice(0, 5),
      activity,
      doneInPeriod,
      openTasks,
      overdue: openTasks.filter((t) => t.due_date && new Date(`${t.due_date}T23:59:59`).getTime() < (data.updatedAt || 0)),
    };
  }, [data.leads, data.deals, data.updatedAt, tasksQuery.data, owner, from, to, days, dealStageOrder, dealStageMeta]);

  const owners = useMemo(() => {
    const seen = new Map<string, string>();
    for (const l of data.leads) seen.set(l.ownerId ?? "none", l.owner);
    return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [data.leads]);

  function exportCsv() {
    const rows: (string | number)[][] = [
      ["Report", tab],
      ["Period", periodLabel],
      ["Owner", owner === "all" ? "All owners" : owners.find(([id]) => id === owner)?.[1] ?? ""],
      ["Generated", new Date().toISOString()],
      [],
      ["Metric", "Value"],
      ["New leads", r.leads.length],
      ["Open deals", r.open.length],
      ["Deals won", r.won.length],
      ["Revenue won", r.revenue],
      ["Win rate %", r.winRate ?? ""],
      ["Tasks completed", r.doneInPeriod.length],
      ["Open tasks", r.openTasks.length],
      [],
      ["Stage", "Deals", "Value"],
      ...r.byStage.map((s) => [s.label, s.n, s.value]),
      [],
      ["Lead source", "Leads"],
      ...r.bySource,
    ];
    const csv = rows.map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `orion-report-${tab.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  const max = Math.max(1, ...r.buckets.map((b) => b.n));
  const sourceTotal = r.bySource.reduce((s, [, n]) => s + n, 0);
  const nothing = !data.loading && !data.leads.length && !data.deals.length && !(tasksQuery.data ?? []).length;
  const show = (t: (typeof TABS)[number]) => tab === "Overview" || tab === t;

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Reports</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Your company’s leads, deals and tasks{data.updatedAt ? ` · updated ${new Date(data.updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <select value={periodId} onChange={(e) => setPeriodId(e.target.value as typeof periodId)} aria-label="Period" className="h-9 rounded-lg border border-border bg-transparent px-3 text-sm">
            {PERIODS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          {custom ? (
            <span className="flex items-center gap-1.5 text-sm">
              <input type="date" value={customFrom} max={customTo} onChange={(e) => setCustomFrom(e.target.value)} aria-label="From" className="h-9 rounded-lg border border-border bg-transparent px-2 text-sm" />
              <span className="text-muted-foreground">to</span>
              <input type="date" value={customTo} min={customFrom} onChange={(e) => setCustomTo(e.target.value)} aria-label="To" className="h-9 rounded-lg border border-border bg-transparent px-2 text-sm" />
            </span>
          ) : null}
          <select value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Owner" className="h-9 rounded-lg border border-border bg-transparent px-3 text-sm">
            <option value="all">All owners</option>
            {owners.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <button type="button" onClick={() => void data.refetch()} className="flex h-9 items-center gap-2 rounded-lg border border-border px-3 text-sm hover:bg-glass-hover">
            <RefreshCw className={cn("h-4 w-4", data.loading && "animate-spin")} /> Refresh
          </button>
          <button type="button" onClick={exportCsv} disabled={nothing} className="flex h-9 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-medium text-primary-foreground disabled:opacity-50">
            <Download className="h-4 w-4" /> Export CSV
          </button>
        </div>
      </header>

      <nav className="flex overflow-x-auto border-b border-border" aria-label="Report categories">
        {TABS.map((item) => (
          <button key={item} type="button" onClick={() => setTab(item)} className={cn("shrink-0 border-b-2 px-5 py-3 text-sm font-medium", tab === item ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {item}
          </button>
        ))}
      </nav>

      {data.error ? <p className="rounded-lg border border-destructive/40 p-3 text-sm text-destructive">Some data couldn’t be loaded. Try Refresh.</p> : null}

      {nothing ? (
        <EmptyState icon={FileBarChart2} title="Nothing to report yet" description="Reports fill in as your team adds leads, moves deals and completes tasks." action={{ label: "Add a lead", href: "/leads" }} />
      ) : (
        <>
          <section className="grid grid-cols-2 gap-4 lg:grid-cols-4" aria-label={`${tab} numbers`}>
            {tab === "Leads" ? (() => {
              const converted = r.leads.filter((l) => l.status === "converted").length;
              const top = r.bySource[0];
              return <>
                <Metric label="New leads" value={r.leads.length.toLocaleString()} hint={periodLabel} icon={UsersRound} color="#7566e8" />
                <Metric label="Converted" value={converted.toLocaleString()} hint="of the new leads" icon={CheckCircle2} color="#22c55e" />
                <Metric label="Conversion rate" value={r.leads.length ? `${Math.round((100 * converted) / r.leads.length)}%` : "—"} hint={r.leads.length ? "converted ÷ new" : "No new leads"} icon={Goal} color="#2e82dc" />
                <Metric label="Top source" value={top ? top[0] : "—"} hint={top ? `${top[1]} lead${top[1] === 1 ? "" : "s"}` : "No new leads"} icon={UsersRound} color="#e5a225" />
              </>;
            })() : tab === "Deals" ? <>
              <Metric label="Open deals" value={r.open.length.toLocaleString()} hint="right now" icon={Goal} color="#2e82dc" />
              <Metric label="Pipeline value" value={money(r.open.reduce((s, d) => s + d.value, 0))} hint="sum of open deals" icon={CircleDollarSign} color="#7566e8" />
              <Metric label="Won" value={money(r.revenue)} hint={`${r.won.length} deal${r.won.length === 1 ? "" : "s"} · ${periodLabel}`} icon={CircleDollarSign} color="#22c55e" />
              <Metric label="Win rate" value={r.winRate === null ? "—" : `${r.winRate}%`} hint={r.winRate === null ? "No deals closed yet" : "won ÷ (won + lost)"} icon={CheckCircle2} color="#e5a225" />
            </> : tab === "Tasks" ? (() => {
              const total = r.doneInPeriod.length + r.openTasks.length;
              return <>
                <Metric label="Completed" value={r.doneInPeriod.length.toLocaleString()} hint={periodLabel} icon={CheckCircle2} color="#22c55e" />
                <Metric label="Open" value={r.openTasks.length.toLocaleString()} hint="right now" icon={Goal} color="#2e82dc" />
                <Metric label="Overdue" value={r.overdue.length.toLocaleString()} hint="open and past due" icon={CheckCircle2} color="#ef4d55" />
                <Metric label="Completion rate" value={total ? `${Math.round((100 * r.doneInPeriod.length) / total)}%` : "—"} hint={total ? "done ÷ (done + open)" : "No tasks yet"} icon={CheckCircle2} color="#e5a225" />
              </>;
            })() : <>
              <Metric label="New leads" value={r.leads.length.toLocaleString()} hint={periodLabel} icon={UsersRound} color="#7566e8" />
              <Metric label="Open deals" value={r.open.length.toLocaleString()} hint={`${money(r.open.reduce((s, d) => s + d.value, 0))} in the pipeline`} icon={Goal} color="#2e82dc" />
              <Metric label="Revenue won" value={money(r.revenue)} hint={`${r.won.length} won${r.winRate === null ? "" : ` · ${r.winRate}% win rate`}`} icon={CircleDollarSign} color="#22c55e" />
              <Metric label="Tasks completed" value={r.doneInPeriod.length.toLocaleString()} hint={`${r.openTasks.length} open · ${r.overdue.length} overdue`} icon={CheckCircle2} color="#e5a225" />
            </>}
          </section>

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
            <div className="min-w-0 space-y-4">
              {show("Leads") ? (
                <section className="grid gap-4 lg:grid-cols-2">
                  <Panel title={`New leads · ${periodLabel.toLowerCase()}`}>
                    {r.leads.length ? (
                      <div className="flex h-[200px] items-end gap-1 p-4" role="img" aria-label={`${r.leads.length} new leads`}>
                        {r.buckets.map((b) => (
                          <div key={b.start} className="group relative flex h-full flex-1 items-end" title={`${day(new Date(b.start).toISOString())}: ${b.n}`}>
                            <div className="w-full rounded-t bg-primary/80 transition group-hover:bg-primary" style={{ height: `${Math.max(2, (100 * b.n) / max)}%`, opacity: b.n ? 1 : 0.25 }} />
                          </div>
                        ))}
                      </div>
                    ) : <Empty text="No new leads in this period." />}
                  </Panel>
                  <Panel title="Lead sources">
                    {r.bySource.length ? (
                      <div className="space-y-2.5 p-4">
                        {r.bySource.slice(0, 7).map(([name, n], i) => (
                          <div key={name} className="grid grid-cols-[1fr_auto] items-center gap-3 text-xs">
                            <div>
                              <div className="flex justify-between"><span>{name}</span><span className="tabular-nums text-muted-foreground">{n} · {Math.round((100 * n) / sourceTotal)}%</span></div>
                              <div className="mt-1 h-1.5 rounded-full bg-muted"><div className="h-full rounded-full" style={{ width: `${(100 * n) / sourceTotal}%`, background: SOURCE_COLORS[i % SOURCE_COLORS.length] }} /></div>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : <Empty text="No leads in this period." />}
                  </Panel>
                </section>
              ) : null}

              {show("Deals") ? (
                <section className="grid gap-4 lg:grid-cols-2">
                  <Panel title="Deals by stage (all time)">
                    {data.deals.length ? (
                      <div className="space-y-3 p-4">
                        {r.byStage.map((s) => (
                          <div key={s.id} className="grid grid-cols-[1fr_40px_90px] items-center gap-3 text-xs">
                            <span className="flex items-center gap-2"><i className="h-2 w-2 rounded-full" style={{ background: s.color }} />{s.label}</span>
                            <span className="text-right tabular-nums">{s.n}</span>
                            <span className="text-right tabular-nums text-muted-foreground">{money(s.value)}</span>
                          </div>
                        ))}
                      </div>
                    ) : <Empty text="No deals yet." />}
                  </Panel>
                  <Panel title="Biggest open deals">
                    {r.topDeals.length ? (
                      <ul className="divide-y divide-border/60">
                        {r.topDeals.map((d) => (
                          <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
                            <span className="min-w-0"><span className="block truncate font-medium">{d.name}</span><span className="text-muted-foreground">{d.company || "No company"} · {dealStageMeta[d.stage]?.label ?? "—"}</span></span>
                            <span className="shrink-0 tabular-nums">{money(d.value)}</span>
                          </li>
                        ))}
                      </ul>
                    ) : <Empty text="No open deals." />}
                  </Panel>
                </section>
              ) : null}

              {show("Tasks") ? (
                <Panel title="Tasks">
                  <div className="grid grid-cols-3 divide-x divide-border/60 text-center">
                    {[
                      ["Completed", r.doneInPeriod.length, periodLabel],
                      ["Open", r.openTasks.length, "right now"],
                      ["Overdue", r.overdue.length, "right now"],
                    ].map(([label, n, sub]) => (
                      <div key={label as string} className="p-4">
                        <p className={cn("text-2xl font-semibold tabular-nums", label === "Overdue" && Number(n) > 0 && "text-destructive")}>{n}</p>
                        <p className="text-xs">{label}</p>
                        <p className="text-[11px] text-muted-foreground">{sub}</p>
                      </div>
                    ))}
                  </div>
                </Panel>
              ) : null}
            </div>

            <aside>
              <Panel title="Recent activity">
                {r.activity.length ? (
                  <ul className="space-y-3.5 p-4">
                    {r.activity.map((a, i) => (
                      <li key={i} className="flex gap-3 text-xs">
                        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><a.icon className="h-3.5 w-3.5" /></span>
                        <span className="min-w-0 flex-1"><span className="block font-medium">{a.what}</span><span className="block truncate text-muted-foreground">{a.who}</span></span>
                        <span className="shrink-0 text-muted-foreground">{day(a.at)}</span>
                      </li>
                    ))}
                  </ul>
                ) : <Empty text="Nothing happened in this period." />}
              </Panel>
            </aside>
          </div>
        </>
      )}
    </div>
  );
}
