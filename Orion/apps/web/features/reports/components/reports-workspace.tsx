"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, CircleDollarSign, Download, FileBarChart2, Goal, ListChecks, RefreshCw, Search, Trophy, UsersRound } from "lucide-react";
import { useAnalyticsData } from "@/features/analytics/live-data";
import { useDealStages } from "@/features/crm/api";
import { useTasks } from "@/features/crm/api";
import { EmptyState } from "@/shared/components/ui/empty-state";
import {
  type BarPoint,
  Delta,
  Gauge,
  InsightCard,
  PillBars,
  PillTabs,
  Segmented,
  StatCard,
  StatusPill,
  TargetBar,
} from "@/shared/components/insights";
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
type Tab = (typeof TABS)[number];
const TAB_LIST = TABS.map((tab) => ({ label: tab, value: tab }));
const SERIES_CHOICES = ["Leads", "Revenue", "Tasks"] as const;
type Series = (typeof SERIES_CHOICES)[number];
const ACTIVITY_KINDS = ["All activity", "New lead", "Deal won", "Task completed"] as const;

const money = (n: number, compact = false) => formatMoney(n, compact);
const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
const within = (iso: string | null | undefined, from: number, to = Infinity) => {
  if (!iso) return false;
  const at = new Date(iso).getTime();
  return at >= from && at <= to;
};
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
/** Change against the period before; null when that period had nothing. */
const change = (now: number, before: number) => (before ? ((now - before) / before) * 100 : null);
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/**
 * Sorts items into the chart's bars: `count` bars of `size` milliseconds from
 * `from`. Each bar gets the summed amount and how many items fell in it.
 */
function bucket<T>(
  start: number,
  size: number,
  count: number,
  items: T[],
  at: (item: T) => string | null | undefined,
  amount: (item: T) => number = () => 1,
) {
  const grid = { from: start, size, count };
  const totals = Array.from({ length: grid.count }, () => ({ value: 0, n: 0 }));
  for (const item of items) {
    const when = at(item);
    if (!when) continue;
    const i = Math.min(grid.count - 1, Math.floor((new Date(when).getTime() - grid.from) / grid.size));
    if (i >= 0) {
      totals[i].value += amount(item);
      totals[i].n += 1;
    }
  }
  return totals.map((total, i) => {
    const start = new Date(grid.from + i * grid.size);
    const label = grid.size === 30 * DAY ? start.toLocaleDateString(undefined, { month: "short" }) : start.toLocaleDateString(undefined, { day: "numeric", month: "short" });
    return { label, ...total };
  });
}

/** Today as "2026-12-31" in the browser's own calendar. */
function localDay() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** What each card's change is measured against: the same length of time, just before. */
const vsBefore = "vs the period before";
const control = "orion-glass-control h-9 rounded-xl px-3 text-sm text-foreground outline-none";

export function ReportsWorkspace() {
  const router = useRouter();
  const { dealStageOrder, dealStageMeta } = useDealStages();
  const data = useAnalyticsData();
  const tasksQuery = useTasks();
  const [tab, setTab] = useState<Tab>("Overview");
  const [periodId, setPeriodId] = useState<(typeof PERIODS)[number]["id"]>("30");
  const [owner, setOwner] = useState("all");
  const [series, setSeries] = useState<Series>("Leads");
  const [activityKind, setActivityKind] = useState<(typeof ACTIVITY_KINDS)[number]>("All activity");
  const [activitySearch, setActivitySearch] = useState("");
  // Plain values from the chosen period, taken once.
  const presetDays = PERIODS.find((p) => p.id === periodId)?.days || 30;
  const presetLabel = PERIODS.find((p) => p.id === periodId)?.label ?? "";
  // A custom range: whole days, start to end, in the browser's own calendar.
  const [customFrom, setCustomFrom] = useState(() => isoDay(Date.now() - 30 * DAY));
  const [customTo, setCustomTo] = useState(() => isoDay(Date.now()));
  const [today] = useState(localDay);
  const custom = periodId === "custom";
  const customStart = new Date(`${customFrom}T00:00:00`).getTime();
  const customEnd = new Date(`${customTo}T23:59:59.999`).getTime();
  const customOk = custom && Number.isFinite(customStart) && Number.isFinite(customEnd) && customStart <= customEnd;
  // The window is fixed when the data arrives, so the page doesn't recompute every render.
  const loadedAt = data.updatedAt || 0;
  const { from, to, days } = useMemo(
    () =>
      customOk
        ? { from: customStart, to: customEnd, days: Math.max(1, Math.ceil((customEnd - customStart) / DAY)) }
        : { from: loadedAt - presetDays * DAY, to: Infinity, days: presetDays },
    [customOk, customStart, customEnd, loadedAt, presetDays],
  );
  const periodLabel = customOk ? `${new Date(customStart).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })} – ${new Date(customEnd).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}` : presetLabel;

  const r = useMemo(() => {
    // The same length of time, immediately before: what each card's change is measured against.
    const beforeFrom = from - days * DAY;
    const beforeTo = from - 1;
    const leadsAll = owner === "all" ? data.leads : data.leads.filter((l) => (l.ownerId ?? "none") === owner);
    const leads = leadsAll.filter((l) => within(l.createdAt, from, to));
    const leadsBefore = leadsAll.filter((l) => within(l.createdAt, beforeFrom, beforeTo));
    const deals = data.deals;
    const open = deals.filter((d) => d.outcome === "open");
    const won = deals.filter((d) => d.outcome === "won" && within(d.closeDate, from, to));
    const wonBefore = deals.filter((d) => d.outcome === "won" && within(d.closeDate, beforeFrom, beforeTo));
    const lost = deals.filter((d) => d.outcome === "lost" && within(d.closeDate, from, to));
    const tasks = (tasksQuery.data ?? []).filter((t) => owner === "all" || (t.assigned_to ?? "none") === owner);
    const doneInPeriod = tasks.filter((t) => t.status === "COMPLETED" && within(t.completed_at, from, to));
    const doneBefore = tasks.filter((t) => t.status === "COMPLETED" && within(t.completed_at, beforeFrom, beforeTo));
    const openTasks = tasks.filter((t) => t.status === "OPEN");

    // One bar per day for short periods, per week for 90 days, per month for a year.
    const size = days <= 31 ? DAY : days <= 120 ? 7 * DAY : 30 * DAY;
    const count = Math.max(1, Math.ceil((days * DAY) / size));
    const unit = size === DAY ? "day" : size === 7 * DAY ? "week" : "month";
    const sources = new Map<string, number>();
    for (const l of leads) sources.set(l.source || "Other", (sources.get(l.source || "Other") ?? 0) + 1);
    const bySource = [...sources.entries()].sort((a, b) => b[1] - a[1]);

    // the workspace's real pipeline, in its own order
    const byStage = dealStageOrder.map((id) => {
      const list = deals.filter((d) => d.stage === id);
      return { id, label: dealStageMeta[id]?.label ?? "—", n: list.length, value: list.reduce((sum, d) => sum + d.value, 0) };
    });

    const activity = [
      ...leads.map((l) => ({ id: `lead-${l.id}`, at: l.createdAt, kind: "New lead" as const, icon: UsersRound, what: l.name, detail: l.company || "No company", who: l.owner, amount: "" })),
      ...won.map((d) => ({ id: `deal-${d.id}`, at: d.closeDate, kind: "Deal won" as const, icon: Trophy, what: d.name, detail: d.company || "No company", who: "", amount: money(d.value) })),
      ...doneInPeriod.map((t) => ({ id: `task-${t.id}`, at: t.completed_at!, kind: "Task completed" as const, icon: CheckCircle2, what: t.title, detail: "", who: t.assignee_name ?? "", amount: "" })),
    ].sort((a, b) => +new Date(b.at) - +new Date(a.at));

    const revenue = won.reduce((s, d) => s + d.value, 0);
    return {
      leads,
      leadsBefore,
      open,
      pipeline: open.reduce((s, d) => s + d.value, 0),
      won,
      lost,
      revenue,
      revenueBefore: wonBefore.reduce((s, d) => s + d.value, 0),
      winRate: won.length + lost.length ? Math.round((100 * won.length) / (won.length + lost.length)) : null,
      unit,
      leadBars: bucket(from, size, count, leads, (l) => l.createdAt),
      revenueBars: bucket(from, size, count, won, (d) => d.closeDate, (d) => d.value),
      taskBars: bucket(from, size, count, doneInPeriod, (t) => t.completed_at),
      bySource,
      byStage,
      topDeals: [...open].sort((a, b) => b.value - a.value).slice(0, 5),
      activity,
      doneInPeriod,
      doneBefore,
      openTasks,
      // Open tasks whose due day is before today.
      overdue: openTasks.filter((t) => t.due_date && t.due_date.slice(0, 10) < today),
    };
  }, [data.leads, data.deals, tasksQuery.data, owner, today, from, to, days, dealStageOrder, dealStageMeta]);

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

  const sourceTotal = r.bySource.reduce((s, [, n]) => s + n, 0);
  const nothing = !data.loading && !data.leads.length && !data.deals.length && !(tasksQuery.data ?? []).length;
  const show = (t: Tab) => tab === "Overview" || tab === t;
  const converted = r.leads.filter((l) => l.status === "converted").length;

  // The big chart follows the tab; on Overview its toggle picks what to plot.
  const shown: Series = tab === "Deals" ? "Revenue" : tab === "Tasks" ? "Tasks" : tab === "Leads" ? "Leads" : series;
  const chart = {
    Leads: {
      title: "Lead insights",
      total: r.leads.length.toLocaleString(),
      delta: change(r.leads.length, r.leadsBefore.length),
      caption: `new leads · ${periodLabel.toLowerCase()}`,
      bars: r.leadBars.map<BarPoint>((b) => ({ label: b.label, value: b.value })),
      format: (v: number) => plural(v, "lead"),
      tick: (v: number) => v.toLocaleString(),
      href: "/leads",
    },
    Revenue: {
      title: "Revenue insights",
      total: money(r.revenue),
      delta: change(r.revenue, r.revenueBefore),
      caption: `won · ${periodLabel.toLowerCase()}`,
      bars: r.revenueBars.map<BarPoint>((b) => ({ label: b.label, value: b.value, note: plural(b.n, "deal") })),
      format: (v: number) => money(v, true),
      tick: (v: number) => money(v, true),
      href: "/deals",
    },
    Tasks: {
      title: "Task insights",
      total: r.doneInPeriod.length.toLocaleString(),
      delta: change(r.doneInPeriod.length, r.doneBefore.length),
      caption: `tasks completed · ${periodLabel.toLowerCase()}`,
      bars: r.taskBars.map<BarPoint>((b) => ({ label: b.label, value: b.value })),
      format: (v: number) => plural(v, "task"),
      tick: (v: number) => v.toLocaleString(),
      href: "/tasks",
    },
  }[shown];

  const taskTotal = r.doneInPeriod.length + r.openTasks.length;
  const completion = taskTotal ? r.doneInPeriod.length / taskTotal : null;
  const inPlay = r.revenue + r.pipeline;

  const activityRows = r.activity.filter(
    (a) =>
      (activityKind === "All activity" || a.kind === activityKind) &&
      (!activitySearch.trim() || `${a.what} ${a.detail} ${a.who}`.toLowerCase().includes(activitySearch.trim().toLowerCase())),
  );

  return (
    <div className="space-y-4 pb-5">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Reports</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Your company’s leads, deals and tasks{data.updatedAt ? ` · updated ${new Date(data.updatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={periodId} onChange={(e) => setPeriodId(e.target.value as typeof periodId)} aria-label="Period" className={control}>
            {PERIODS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
          {custom ? (
            <span className="flex items-center gap-1.5 text-sm">
              <input type="date" value={customFrom} max={customTo} onChange={(e) => setCustomFrom(e.target.value)} aria-label="From" className={control} />
              <span className="text-muted-foreground">to</span>
              <input type="date" value={customTo} min={customFrom} onChange={(e) => setCustomTo(e.target.value)} aria-label="To" className={control} />
            </span>
          ) : null}
          <select value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Owner" className={control}>
            <option value="all">All owners</option>
            {owners.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
          <button type="button" onClick={() => void data.refetch()} aria-label="Refresh" title="Refresh" className="orion-glass-control grid h-9 w-9 place-items-center rounded-xl text-foreground">
            <RefreshCw className={cn("h-4 w-4", data.loading && "animate-spin")} />
          </button>
          <button type="button" onClick={exportCsv} disabled={nothing} className="orion-glass-control flex h-9 items-center gap-2 rounded-xl px-3.5 text-sm font-medium text-foreground disabled:opacity-50">
            <Download className="h-4 w-4" /> Export
          </button>
        </div>
      </header>

      <PillTabs tabs={TAB_LIST} value={tab} onChange={setTab} label="Report categories" />

      {data.error ? <p className="rounded-xl border border-destructive/40 p-3 text-sm text-destructive">Some data couldn’t be loaded. Try Refresh.</p> : null}

      {nothing ? (
        <EmptyState icon={FileBarChart2} title="Nothing to report yet" description="Reports fill in as your team adds leads, moves deals and completes tasks." action={{ label: "Add a lead", href: "/leads" }} />
      ) : (
        <>
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label={`${tab} numbers`}>
            {tab === "Leads" ? (
              <>
                <StatCard icon={UsersRound} label="New leads" value={r.leads.length.toLocaleString()} delta={change(r.leads.length, r.leadsBefore.length)} caption={r.leadsBefore.length ? vsBefore : periodLabel} info="Leads created in the period." onClick={() => router.push("/leads")} />
                <StatCard icon={CheckCircle2} label="Converted" value={converted.toLocaleString()} caption="of the new leads" info="New leads in the period that are now marked converted." />
                <StatCard icon={Goal} label="Conversion rate" value={r.leads.length ? `${Math.round((100 * converted) / r.leads.length)}%` : "—"} caption={r.leads.length ? "converted ÷ new" : "No new leads"} info="Converted leads divided by new leads." />
                <StatCard icon={UsersRound} label="Top source" value={r.bySource[0]?.[0] ?? "—"} caption={r.bySource[0] ? plural(r.bySource[0][1], "lead") : "No new leads"} info="The source that brought the most new leads." />
              </>
            ) : tab === "Deals" ? (
              <>
                <StatCard icon={Goal} label="Open deals" value={r.open.length.toLocaleString()} caption="right now" info="Deals that are neither won nor lost." onClick={() => router.push("/deals")} />
                <StatCard icon={CircleDollarSign} label="Pipeline value" value={money(r.pipeline)} caption="sum of open deals" info="The value of every open deal added up." />
                <StatCard icon={Trophy} label="Revenue won" value={money(r.revenue)} delta={change(r.revenue, r.revenueBefore)} caption={`${plural(r.won.length, "deal")} won${r.revenueBefore ? ` · ${vsBefore}` : ""}`} info="The value of deals won in the period." />
                <StatCard icon={CheckCircle2} label="Win rate" value={r.winRate === null ? "—" : `${r.winRate}%`} caption={r.winRate === null ? "No deals closed yet" : "won ÷ (won + lost)"} info="Of the deals closed in the period, the share that were won." />
              </>
            ) : tab === "Tasks" ? (
              <>
                <StatCard icon={CheckCircle2} label="Completed" value={r.doneInPeriod.length.toLocaleString()} delta={change(r.doneInPeriod.length, r.doneBefore.length)} caption={r.doneBefore.length ? vsBefore : periodLabel} info="Tasks completed in the period." onClick={() => router.push("/tasks")} />
                <StatCard icon={ListChecks} label="Open" value={r.openTasks.length.toLocaleString()} caption="right now" info="Tasks not yet completed." />
                <StatCard icon={Goal} label="Overdue" value={r.overdue.length.toLocaleString()} caption="open and past due" info="Open tasks whose due date has passed." />
                <StatCard icon={CheckCircle2} label="Completion rate" value={completion === null ? "—" : `${Math.round(completion * 100)}%`} caption={taskTotal ? "done ÷ (done + open)" : "No tasks yet"} info="Tasks completed in the period divided by those plus the open ones." />
              </>
            ) : (
              <>
                <StatCard icon={UsersRound} label="New leads" value={r.leads.length.toLocaleString()} delta={change(r.leads.length, r.leadsBefore.length)} caption={r.leadsBefore.length ? vsBefore : periodLabel} info="Leads created in the period." onClick={() => router.push("/leads")} />
                <StatCard icon={Goal} label="Open deals" value={r.open.length.toLocaleString()} caption={`${money(r.pipeline, true)} in the pipeline`} info="Deals that are neither won nor lost, right now." onClick={() => router.push("/deals")} />
                <StatCard icon={CircleDollarSign} label="Revenue won" value={money(r.revenue)} delta={change(r.revenue, r.revenueBefore)} caption={`${plural(r.won.length, "deal")} won${r.revenueBefore ? ` · ${vsBefore}` : ""}`} info="The value of deals won in the period." onClick={() => router.push("/deals")} />
                <StatCard icon={CheckCircle2} label="Tasks completed" value={r.doneInPeriod.length.toLocaleString()} delta={change(r.doneInPeriod.length, r.doneBefore.length)} caption={`${r.openTasks.length} open · ${r.overdue.length} overdue`} info="Tasks completed in the period." onClick={() => router.push("/tasks")} />
              </>
            )}
          </section>

          <section className="grid gap-4 xl:grid-cols-[minmax(0,2.2fr)_minmax(300px,1fr)]">
            <InsightCard
              title={chart.title}
              action={tab === "Overview" ? <Segmented options={SERIES_CHOICES} value={series} onChange={setSeries} label="What to chart" /> : undefined}
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 pt-1">
                <span className="text-[34px] font-semibold leading-10 tracking-tight tabular-nums text-foreground">{chart.total}</span>
                <Delta value={chart.delta} />
                <span className="text-xs text-muted-foreground">{chart.caption} · one bar per {r.unit}</span>
              </div>
              <PillBars data={chart.bars} format={chart.format} tickFormat={chart.tick} height={270} ariaLabel={`${chart.title}, ${periodLabel}`} onSelect={() => router.push(chart.href)} empty={`Nothing in this period yet.`} />
            </InsightCard>

            {tab === "Tasks" ? (
              <InsightCard title="Task overview" bodyClassName="flex flex-col justify-between gap-5 px-5 pb-5 pt-2">
                <Gauge share={completion} value={completion === null ? "—" : `${(completion * 100).toFixed(1)}%`} label="Completion rate" />
                <TargetBar label="Completed" value={plural(r.doneInPeriod.length, "task")} targetLabel="Done + open" target={taskTotal.toLocaleString()} share={completion} />
              </InsightCard>
            ) : (
              <InsightCard title="Sales overview" bodyClassName="flex flex-col justify-between gap-5 px-5 pb-5 pt-2">
                <Gauge share={r.winRate === null ? null : r.winRate / 100} value={r.winRate === null ? "—" : `${r.winRate}%`} label={r.winRate === null ? "No deals closed yet" : "Win rate"} />
                <TargetBar label="Revenue won" value={money(r.revenue)} targetLabel="Won + open pipeline" target={money(inPlay, true)} share={inPlay ? r.revenue / inPlay : null} />
              </InsightCard>
            )}
          </section>

          {show("Leads") || show("Deals") ? (
            <section className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
              {show("Leads") ? (
                <InsightCard title="Lead sources" subtitle={`${periodLabel} · ${plural(sourceTotal, "lead")}`}>
                  <PillBars
                    data={r.bySource.slice(0, 6).map<BarPoint>(([name, n]) => ({ label: name, title: name, value: n, note: `${Math.round((100 * n) / Math.max(sourceTotal, 1))}% of leads` }))}
                    format={(v) => plural(v, "lead")}
                    tickFormat={(v) => v.toLocaleString()}
                    height={272}
                    ariaLabel={`Lead sources, ${periodLabel}`}
                    onSelect={(point) => router.push(`/leads?source=${encodeURIComponent(point.title ?? point.label)}`)}
                    empty="No leads in this period."
                  />
                  {r.bySource.length > 6 ? <p className="px-5 pb-4 text-xs text-muted-foreground">The top 6 of {r.bySource.length} sources. The export has them all.</p> : null}
                </InsightCard>
              ) : null}
              {show("Deals") ? (
                <InsightCard title="Deals by stage" subtitle={`All time · ${plural(data.deals.length, "deal")}`}>
                  <PillBars
                    data={r.byStage.map<BarPoint>((stage) => ({ label: stage.label, title: stage.label, value: stage.n, note: money(stage.value, true) }))}
                    format={(v) => plural(v, "deal")}
                    tickFormat={(v) => v.toLocaleString()}
                    height={296}
                    ariaLabel="Deals by stage, all time"
                    onSelect={(_, index) => router.push(`/deals?stage=${r.byStage[index].id}`)}
                    empty="No deals yet."
                  />
                </InsightCard>
              ) : null}
              {show("Deals") ? (
                <InsightCard title="Biggest open deals" bodyClassName="pb-2 pt-1" className="lg:col-span-2 xl:col-span-1">
                  {r.topDeals.length ? (
                    <ul className="divide-y divide-border/60">
                      {r.topDeals.map((d) => (
                        <li key={d.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                          <span className="min-w-0"><span className="block truncate font-medium text-foreground">{d.name}</span><span className="block truncate text-xs text-muted-foreground">{d.company || "No company"} · {dealStageMeta[d.stage]?.label ?? "—"}</span></span>
                          <span className="shrink-0 font-semibold tabular-nums text-foreground">{money(d.value)}</span>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="py-8 text-center text-xs text-muted-foreground">No open deals.</p>}
                </InsightCard>
              ) : null}
            </section>
          ) : null}

          <section className="orion-panel overflow-hidden rounded-[20px] p-4">
            <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border/70 bg-foreground/[0.03] px-4 py-2.5">
              <h2 className="mr-auto text-[15px] font-semibold text-foreground">Recent activity</h2>
              <label className="relative">
                <span className="sr-only">Search recent activity</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input type="search" value={activitySearch} onChange={(e) => setActivitySearch(e.target.value)} placeholder="Search" className={cn(control, "w-44 pl-8 placeholder:text-muted-foreground sm:w-56")} />
              </label>
              <select value={activityKind} onChange={(e) => setActivityKind(e.target.value as typeof activityKind)} aria-label="Kind of activity" className={control}>
                {ACTIVITY_KINDS.map((kind) => <option key={kind}>{kind}</option>)}
              </select>
            </div>
            {activityRows.length ? (
              <div className="mt-3 overflow-x-auto rounded-2xl border border-border/70">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead>
                    <tr className="bg-foreground/[0.03] text-xs text-muted-foreground">
                      <th className="px-4 py-3 font-medium">Activity</th>
                      <th className="px-4 py-3 font-medium">Date</th>
                      <th className="px-4 py-3 font-medium">Company</th>
                      <th className="px-4 py-3 font-medium">Person</th>
                      <th className="px-4 py-3 font-medium">Kind</th>
                      <th className="px-4 py-3 text-right font-medium">Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activityRows.slice(0, 10).map((a) => (
                      <tr key={a.id} className="border-t border-border/60">
                        <td className="max-w-[260px] px-4 py-3"><span className="flex min-w-0 items-center gap-2.5"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-foreground/[0.05] text-foreground"><a.icon className="h-3.5 w-3.5" /></span><span className="truncate font-medium text-foreground">{a.what}</span></span></td>
                        <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{day(a.at)}</td>
                        <td className="max-w-[180px] truncate px-4 py-3 text-foreground">{a.detail || "—"}</td>
                        <td className="max-w-[160px] truncate px-4 py-3 text-foreground">{a.who || "—"}</td>
                        <td className="px-4 py-3"><StatusPill tone={a.kind === "Deal won" ? "good" : "quiet"}>{a.kind}</StatusPill></td>
                        <td className="px-4 py-3 text-right font-medium tabular-nums text-foreground">{a.amount || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="px-4 py-10 text-center text-xs text-muted-foreground">{r.activity.length ? "Nothing matches that search." : "Nothing happened in this period."}</p>
            )}
            {activityRows.length > 10 ? <p className="mt-2 px-1 text-xs text-muted-foreground">Showing the latest 10 of {activityRows.length}. Narrow the period or search to see others.</p> : null}
          </section>
        </>
      )}
    </div>
  );
}
