"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  Activity, ArrowDown, ArrowUp, BarChart3, BrainCircuit, CalendarDays,
  CheckCircle2, ChevronDown, CircleDollarSign, Clock3, Download, Eye,
  Filter, Flag, LineChart, MoreHorizontal, Plus, RefreshCw, Save, Send,
  Search, Settings2, Sparkles, Target, TrendingDown, TrendingUp, Trophy, UsersRound, X,
} from "lucide-react";
import { toast } from "sonner";
import { useDealStages } from "@/features/crm/api";
import { useAnalyticsData } from "@/features/analytics/live-data";
import { readScoped, writeScoped } from "@/shared/lib/session-scope";
import type { CompanyRecord } from "@/features/contacts/types";
import type { Deal, DealStage } from "@/features/deals/types";
import type { Lead } from "@/features/leads/types";
import { cn } from "@/shared/lib/utils";
import { formatMoney } from "@/shared/lib/money";
import { useNovaReady } from "@/features/nova/api";
import { type BarPoint, Delta, Gauge, InsightCard, PillBars, PillTabs, Segmented, SERIES, seriesColor, StatCard, StatusPill, TargetBar } from "@/shared/components/insights";

const tabs = ["Overview", "Leads", "Deals", "Revenue", "Activities", "Conversion", "Pipeline", "Team", "Campaigns", "Custom Analytics"] as const;
type AnalyticsTab = (typeof tabs)[number];
const visibleTabs: Array<{ label: string; value: AnalyticsTab }> = [
  { label: "Overview", value: "Overview" }, { label: "Leads", value: "Leads" },
  { label: "Deals", value: "Deals" }, { label: "Revenue", value: "Revenue" },
  { label: "Activities", value: "Activities" }, { label: "Conversion", value: "Conversion" },
  { label: "Pipeline", value: "Pipeline" }, { label: "Custom Reports", value: "Custom Analytics" },
];
type DateRange = "Today" | "Yesterday" | "Last 7 days" | "Last 30 days" | "This month" | "Last month" | "This quarter" | "This year" | "All time";
type Comparison = "Previous period" | "Previous month" | "Previous quarter" | "Previous year" | "No comparison";
type FilterState = { owner: string; source: string; stage: string; industry: string };
type SavedView = { id: string; name: string; tab: AnalyticsTab; range: DateRange; comparison: Comparison; filters: FilterState };
type Goal = { id: string; name: string; target: number; metric: "Revenue" | "Leads" | "Won deals" | "Activities" };
type Point = { label: string; value: number; id?: string };

const dateRanges: DateRange[] = ["Today", "Yesterday", "Last 7 days", "Last 30 days", "This month", "Last month", "This quarter", "This year", "All time"];
const comparisons: Comparison[] = ["Previous period", "Previous month", "Previous quarter", "Previous year", "No comparison"];
const defaultFilters: FilterState = { owner: "All owners", source: "All sources", stage: "All stages", industry: "All industries" };
/** Chart colours for named things; checked for colour-blind separation (shared/components/insights). */
const palette = SERIES;
const ACCENT = "var(--c-main, #ff6b00)";

const money = (value: number, compact = false) => formatMoney(value, compact);

function rangeBounds(range: DateRange) {
  const now = new Date();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const start = new Date(end);
  if (range === "Today") start.setHours(0, 0, 0, 0);
  if (range === "Yesterday") { start.setDate(start.getDate() - 1); start.setHours(0, 0, 0, 0); end.setDate(end.getDate() - 1); }
  if (range === "Last 7 days") { start.setDate(start.getDate() - 6); start.setHours(0, 0, 0, 0); }
  if (range === "Last 30 days") { start.setDate(start.getDate() - 29); start.setHours(0, 0, 0, 0); }
  if (range === "This month") { start.setDate(1); start.setHours(0, 0, 0, 0); }
  if (range === "Last month") { start.setMonth(start.getMonth() - 1, 1); start.setHours(0, 0, 0, 0); end.setDate(0); }
  if (range === "This quarter") { start.setMonth(Math.floor(start.getMonth() / 3) * 3, 1); start.setHours(0, 0, 0, 0); }
  if (range === "This year") { start.setMonth(0, 1); start.setHours(0, 0, 0, 0); }
  if (range === "All time") return { start: new Date(0), end };
  return { start, end };
}

function priorBounds(range: DateRange, comparison: Comparison) {
  const current = rangeBounds(range);
  if (comparison === "No comparison") return null;
  const start = new Date(current.start);
  const end = new Date(current.end);
  if (comparison === "Previous month") { start.setMonth(start.getMonth() - 1); end.setMonth(end.getMonth() - 1); }
  else if (comparison === "Previous quarter") { start.setMonth(start.getMonth() - 3); end.setMonth(end.getMonth() - 3); }
  else if (comparison === "Previous year") { start.setFullYear(start.getFullYear() - 1); end.setFullYear(end.getFullYear() - 1); }
  else { const duration = current.end.getTime() - current.start.getTime() + 1; end.setTime(current.start.getTime() - 1); start.setTime(end.getTime() - duration + 1); }
  return { start, end };
}

function inBounds(value: string, bounds: { start: Date; end: Date }) {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && timestamp >= bounds.start.getTime() && timestamp <= bounds.end.getTime();
}

/** Change against the comparison period, or null when there is nothing to compare
 *  with (no earlier value), so a card never claims a trend it can't know. */
function percentChange(current: number, previous: number): number | null {
  if (!previous) return null;
  return ((current - previous) / previous) * 100;
}

function group<T>(items: T[], label: (item: T) => string, value: (item: T) => number = () => 1): Point[] {
  const values = new Map<string, number>();
  for (const item of items) values.set(label(item), (values.get(label(item)) ?? 0) + value(item));
  return [...values].map(([name, amount]) => ({ label: name, value: amount })).sort((a, b) => b.value - a.value);
}

function Panel({ title, subtitle, action, children, className }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <InsightCard title={title} subtitle={subtitle} action={action} className={className}>{children}</InsightCard>;
}

function Empty({ message }: { message: string }) {
  return <div className="grid min-h-48 place-items-center p-4 text-center"><span><BarChart3 className="mx-auto h-7 w-7 text-muted-foreground/50" /><p className="mt-2 text-xs text-muted-foreground">{message}</p></span></div>;
}

function Sparkline({ values, color = "#ff6b00" }: { values: number[]; color?: string }) {
  const max = Math.max(...values); const min = Math.min(...values, 0);
  if (max === min) return <svg viewBox="0 0 70 30" className="h-8 w-[70px]" aria-hidden="true"><line x1="0" x2="70" y1="27" y2="27" stroke={color} strokeOpacity="0.45" strokeWidth="1.5" strokeLinecap="round" /></svg>;
  const points = values.map((value, index) => `${(index / Math.max(values.length - 1, 1)) * 70},${28 - ((value - min) / Math.max(max - min, 1)) * 24}`).join(" ");
  return <svg viewBox="0 0 70 30" className="h-8 w-[70px]" aria-hidden="true"><polyline points={points} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" /></svg>;
}

/**
 * A trend line that fills its box. It measures the space it is given and draws
 * in real pixels, so the plot reaches the card's edges at any width and the
 * labels stay one readable size (a fixed-shape drawing scaled to fit left a
 * narrow card mostly empty).
 */
function LinePlot({ data, format = String, onPoint }: { data: Point[]; format?: (value: number) => string; onPoint?: (point: Point) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      setSize({ width: Math.round(entry.contentRect.width), height: Math.round(entry.contentRect.height) });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const [hover, setHover] = useState<number | null>(null);
  // The measured box is always rendered, with or without data: the observer
  // attaches once, on mount, and the data usually arrives after that.
  if (!data.length) return <div ref={box} className="h-full min-h-[230px] w-full"><Empty message="No data is available for this period." /></div>;

  const { width, height } = size;
  const dataMax = Math.max(...data.map((item) => item.value), 1);
  const axisMax = dataMax <= 4 ? 4 : Math.ceil((dataMax * 1.1) / 4) * 4;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((share) => axisMax * share);
  const plot = { left: 34, right: Math.max(width - 12, 60), top: 22, bottom: Math.max(height - 26, 60) };
  const points = data.map((item, index) => ({
    ...item,
    x: data.length === 1 ? (plot.left + plot.right) / 2 : plot.left + (index / (data.length - 1)) * (plot.right - plot.left),
    y: plot.bottom - (item.value / axisMax) * (plot.bottom - plot.top),
  }));
  // One date about every 80 pixels, always including the first and the last.
  const dateCount = Math.max(2, Math.min(points.length, Math.floor((plot.right - plot.left) / 80) + 1));
  const dated = new Set(Array.from({ length: dateCount }, (_, index) => Math.round((index / Math.max(dateCount - 1, 1)) * (points.length - 1))));
  const peak = points.reduce((best, point, index) => (point.value > points[best].value ? index : best), 0);
  const active = Math.min(hover ?? peak, points.length - 1);
  // Dots only where there is room for them; on a crowded line just the active one.
  const dots = (plot.right - plot.left) / Math.max(points.length, 1) >= 14;
  const line = points.map((point) => `${point.x},${point.y}`).join(" ");
  const anchor = (x: number) => (x < plot.left + 40 ? "start" : x > plot.right - 40 ? "end" : "middle");

  return (
    <div ref={box} className="h-full min-h-[230px] w-full px-4 pb-3 pt-1">
      {width > 0 && height > 0 ? (
        <svg width={width} height={height} role="img" aria-label="Trend chart" className="block" onMouseLeave={() => setHover(null)}>
          {ticks.map((value) => {
            const y = plot.bottom - (value / axisMax) * (plot.bottom - plot.top);
            return (
              <g key={value}>
                <line x1={plot.left} x2={plot.right} y1={y} y2={y} stroke="rgba(125, 130, 129, .24)" strokeWidth="1" strokeDasharray={value === 0 ? undefined : "4 4"} />
                <text x={plot.left - 8} y={y + 4} textAnchor="end" className="fill-muted-foreground" fontSize="12">{format(value)}</text>
              </g>
            );
          })}
          <path d={`M ${points.map((point) => `${point.x} ${point.y}`).join(" L ")} L ${points.at(-1)?.x} ${plot.bottom} L ${points[0]?.x} ${plot.bottom} Z`} fill={ACCENT} fillOpacity=".12" />
          <polyline points={line} fill="none" stroke={ACCENT} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          {/* The value under the pointer (or, at rest, the highest): a guide line, a dot and its number. */}
          <line x1={points[active].x} x2={points[active].x} y1={plot.top} y2={plot.bottom} stroke={ACCENT} strokeOpacity=".35" strokeWidth="1" />
          {points.map((point, index) => (
            <g key={`${point.label}-${index}`}>
              {dots || index === active ? (
                <circle cx={point.x} cy={point.y} r={index === active ? 5 : 3.5} className="fill-popover" stroke={ACCENT} strokeWidth={index === active ? 2.5 : 2} />
              ) : null}
              {dated.has(index) ? (
                <text x={point.x} y={height - 6} textAnchor={anchor(point.x)} className={index === active ? "fill-foreground" : "fill-muted-foreground"} fontSize="12" fontWeight={index === active ? 600 : 400}>{point.label}</text>
              ) : null}
            </g>
          ))}
          <text x={points[active].x} y={Math.max(points[active].y - 12, 14)} textAnchor={anchor(points[active].x)} className="fill-foreground" fontSize="13" fontWeight="600">
            {format(points[active].value)}{dated.has(active) ? "" : ` · ${points[active].label}`}
          </text>
          {/* One tall, invisible target per point: easier to hit than the dot, and it carries the label for screen readers. */}
          {points.map((point, index) => {
            const half = points.length > 1 ? (plot.right - plot.left) / (points.length - 1) / 2 : (plot.right - plot.left) / 2;
            return (
              <rect
                key={`hit-${index}`}
                x={point.x - half}
                y={plot.top}
                width={half * 2}
                height={plot.bottom - plot.top}
                fill="transparent"
                role="button"
                tabIndex={0}
                aria-label={`${point.label}: ${format(point.value)}`}
                className={cn("outline-none", onPoint && "cursor-pointer")}
                onMouseEnter={() => setHover(index)}
                onFocus={() => setHover(index)}
                onBlur={() => setHover(null)}
                onClick={() => onPoint?.(point)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") onPoint?.(point);
                }}
              />
            );
          })}
        </svg>
      ) : null}
    </div>
  );
}

function LeadTrendPanel({ data, onOpen }: { data: Point[]; onOpen: () => void }) {
  const [interval, setInterval] = useState<"Daily" | "Weekly">("Weekly");
  const displayed = useMemo(() => {
    if (interval === "Daily" || data.length <= 6) return data;
    const size = Math.ceil(data.length / 6);
    return Array.from({ length: Math.ceil(data.length / size) }, (_, index) => {
      const bucket = data.slice(index * size, (index + 1) * size);
      return { label: bucket.length > 1 ? `${bucket[0].label}–${bucket.at(-1)?.label}` : bucket[0].label, value: bucket.reduce((sum, item) => sum + item.value, 0) };
    });
  }, [data, interval]);
  return <Panel title="Leads Over Time" action={<label className="orion-glass-control flex h-7 items-center rounded-lg px-2"><select value={interval} onChange={(event) => setInterval(event.target.value as "Daily" | "Weekly")} className="bg-transparent text-xs outline-none" aria-label="Lead trend interval"><option>Daily</option><option>Weekly</option></select></label>}><LinePlot data={displayed} onPoint={onOpen} /></Panel>;
}

function Bars({ data, format = String, onPoint }: { data: Point[]; format?: (value: number) => string; onPoint?: (point: Point) => void; color?: string }) {
  if (!data.length) return <Empty message="No matching records for the active filters." />;
  // Long names are cut for the axis; the whole name is in the bar's label and tooltip.
  const bars = data.map<BarPoint>((item) => ({ label: item.label.length > 11 ? `${item.label.slice(0, 10)}…` : item.label, title: item.label, value: item.value }));
  return <PillBars data={bars} format={format} height={250} ariaLabel="Bar chart" onSelect={onPoint ? (_, index) => onPoint(data[index]) : undefined} empty="No matching records for the active filters." />;
}

function LeadLifecycle({ data, onPoint }: { data: Point[]; onPoint: (point: Point) => void }) {
  const count = (status: string) => data.find((item) => item.label.toLowerCase() === status)?.value ?? 0;
  const total = data.reduce((sum, item) => sum + item.value, 0);
  const engaged = count("contacted") + count("qualified") + count("converted");
  const salesReady = count("qualified") + count("converted");
  const converted = count("converted");
  const metrics = [
    { label: "Total leads", value: total, detail: "In the filtered period", color: "#ff6b00" },
    { label: "Engaged", value: engaged, detail: `${total ? Math.round(engaged / total * 100) : 0}% of total leads`, color: "#2f86e8" },
    { label: "Sales-ready", value: salesReady, detail: `${total ? Math.round(salesReady / total * 100) : 0}% qualified or converted`, color: "#8c6ee8" },
    { label: "Converted", value: converted, detail: `${total ? Math.round(converted / total * 100) : 0}% conversion rate`, color: "#c96219" },
  ];

  return <div className="grid min-w-0 md:grid-cols-[minmax(0,2fr)_minmax(230px,.9fr)]"><Bars data={data} onPoint={onPoint} /><div className="border-t border-border p-4 md:border-l md:border-t-0"><div className="mb-3 flex items-center justify-between"><span className="text-xs font-semibold">Lifecycle summary</span><span className="rounded-full bg-primary/10 px-2 py-1 text-xs text-primary">Live data</span></div><div className="grid grid-cols-2 gap-2">{metrics.map((metric) => <div key={metric.label} className="rounded-xl border border-border/70 bg-foreground/[.018] p-3"><span className="mb-2 block h-1 w-7 rounded-full" style={{ backgroundColor: metric.color }} /><b className="block text-base tabular-nums">{metric.value}</b><span className="mt-0.5 block text-xs font-medium">{metric.label}</span><small className="mt-1 block text-xs leading-relaxed text-muted-foreground">{metric.detail}</small></div>)}</div></div></div>;
}

/**
 * Shares of a whole: a ring on the left, the same slices as rows on the right.
 * Six colours at most. Past that the smallest are added up into one grey
 * "Other", so no two slices ever share a colour. Pointing at a slice or its row
 * lights both and puts that slice's number in the middle of the ring.
 */
function Donut({ data, onPoint }: { data: Point[]; onPoint?: (point: Point) => void }) {
  const [hover, setHover] = useState<number | null>(null);
  const total = data.reduce((sum, item) => sum + item.value, 0);
  if (!total) return <Empty message="No source data available." />;
  const ranked = data.toSorted((a, b) => b.value - a.value);
  const kept = ranked.length > 6 ? ranked.slice(0, 5) : ranked;
  const rest = ranked.slice(kept.length);
  const slices = [
    ...kept.map((item, index) => ({ item, color: seriesColor(index), other: false })),
    ...(rest.length ? [{ item: { label: `Other (${rest.length})`, value: rest.reduce((sum, item) => sum + item.value, 0) }, color: seriesColor(99), other: true }] : []),
  ];
  // Slices as lengths of a 100-unit ring, with a small gap of the card showing between them.
  const gap = slices.length > 1 ? 1.2 : 0;
  const arcs = slices.map((slice, index) => {
    const share = (slice.item.value / total) * 100;
    const start = slices.slice(0, index).reduce((sum, entry) => sum + (entry.item.value / total) * 100, 0);
    return { ...slice, share, start };
  });
  const active = hover === null ? null : arcs[hover];
  const open = (arc: (typeof arcs)[number]) => (arc.other ? undefined : () => onPoint?.(arc.item));
  return (
    <div className="flex h-full min-h-[230px] min-w-0 items-center gap-5 px-5 pb-4 pt-1" onMouseLeave={() => setHover(null)}>
      <div className="relative h-36 w-36 shrink-0 sm:h-40 sm:w-40">
        <svg viewBox="0 0 42 42" className="h-full w-full -rotate-90" role="img" aria-label={`Lead sources, ${total} leads in all`}>
          <circle cx="21" cy="21" r="15.9" fill="none" className="stroke-foreground/[0.06]" strokeWidth="5" />
          {arcs.map((arc, index) => (
            <circle
              key={arc.item.label}
              cx="21"
              cy="21"
              r="15.9"
              fill="none"
              stroke={arc.color}
              strokeWidth={hover === index ? 6.2 : 5}
              strokeOpacity={hover === null || hover === index ? 1 : 0.35}
              strokeDasharray={`${Math.max(arc.share - gap, 0.4)} ${100 - Math.max(arc.share - gap, 0.4)}`}
              strokeDashoffset={-(arc.start + gap / 2)}
              pathLength="100"
              className={cn("transition-[stroke-width,stroke-opacity] duration-150", !arc.other && onPoint && "cursor-pointer")}
              onMouseEnter={() => setHover(index)}
              onClick={open(arc)}
            />
          ))}
        </svg>
        <span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
          <b className="text-2xl font-semibold leading-7 tabular-nums text-foreground">{active ? active.item.value : total}</b>
          <small className="mt-0.5 max-w-full truncate text-xs text-muted-foreground">{active ? active.item.label : "Total"}</small>
        </span>
      </div>
      <ul className="flex h-full min-w-0 flex-1 flex-col justify-center">
        {arcs.map((arc, index) => {
          const row = (
            <>
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: arc.color }} />
              <span className="min-w-0 flex-1 truncate text-sm text-foreground">{arc.item.label}</span>
              <b className="shrink-0 text-sm font-semibold tabular-nums text-foreground">{Math.round(arc.share)}%</b>
              <span className="w-8 shrink-0 text-right text-sm tabular-nums text-muted-foreground">{arc.item.value}</span>
            </>
          );
          const shell = cn("flex w-full items-center gap-2.5 rounded-lg px-2 py-[7px] text-left transition-colors", hover === index && "bg-foreground/[0.05]");
          return (
            <li key={arc.item.label} className="border-b border-border/50 last:border-0" onMouseEnter={() => setHover(index)}>
              {arc.other || !onPoint ? (
                <div className={shell} title={arc.other ? rest.map((item) => `${item.label}: ${item.value}`).join("\n") : undefined}>{row}</div>
              ) : (
                <button type="button" onClick={open(arc)} onFocus={() => setHover(index)} onBlur={() => setHover(null)} title={`${arc.item.label}: ${arc.item.value} leads`} className={cn(shell, "outline-none focus-visible:ring-2 focus-visible:ring-primary/50")}>
                  {row}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Modal({ title, description, onClose, children }: { title: string; description: string; onClose: () => void; children: ReactNode }) {
  return <div className="fixed inset-0 z-[70] grid place-items-center p-4" role="dialog" aria-modal="true"><button aria-label="Close dialog" onClick={onClose} className="absolute inset-0 bg-black/75 backdrop-blur-sm" /><section className="orion-panel relative z-10 w-full max-w-lg p-5 shadow-2xl"><header className="flex items-start justify-between"><span><h2 className="text-base font-semibold">{title}</h2><p className="mt-1 text-xs text-muted-foreground">{description}</p></span><button onClick={onClose} className="rounded-lg p-2 text-muted-foreground hover:bg-foreground/5"><X className="h-4 w-4" /></button></header>{children}</section></div>;
}

export function AnalyticsWorkspace() {
  const router = useRouter();
  // The workspace's own pipeline: real stage names, in their real order.
  const { dealStageOrder, dealStageMeta } = useDealStages();
  const wonStageId = dealStageOrder.find((id) => dealStageMeta[id]?.isWon) ?? null;
  const wonDealsHref = wonStageId ? `/deals?stage=${wonStageId}` : "/deals";
  const novaReady = useNovaReady();
  const [tab, setTab] = useState<AnalyticsTab>("Overview");
  const [range, setRange] = useState<DateRange>("Last 30 days");
  const [comparison, setComparison] = useState<Comparison>("Previous period");
  const [filters, setFilters] = useState<FilterState>(defaultFilters);
  const live = useAnalyticsData();
  const leadsData = live.leads;
  const dealsData = live.deals;
  const companies = live.companies;
  const [filterOpen, setFilterOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [dialog, setDialog] = useState<"save" | "customize" | "nova" | "goal" | null>(null);
  const [savedViews, setSavedViews] = useState<SavedView[]>(() => readScoped<SavedView[]>("analytics-views", []));
  const [goals, setGoals] = useState<Goal[]>(() => readScoped<Goal[]>("analytics-goals", []));
  const updatedAt = live.updatedAt ? new Date(live.updatedAt) : null;
  const [novaQuestion, setNovaQuestion] = useState("");
  const [teamSort, setTeamSort] = useState<"revenue" | "leads" | "won" | "winRate">("revenue");
  const [widgets, setWidgets] = useState(() => readScoped("analytics-widgets", { trends: true, sources: true, funnel: true, team: true, insights: true, goals: true }));

  const analytics = useMemo(() => {
    const bounds = rangeBounds(range);
    const previous = priorBounds(range, comparison);
    const companyByName = new Map(companies.map((company) => [company.name, company]));
    const matchesCommon = (owner: string, companyName: string) => {
      const company = companyByName.get(companyName);
      return (filters.owner === "All owners" || owner === filters.owner) && (filters.industry === "All industries" || company?.industry === filters.industry);
    };
    const filterLeads = (items: Lead[], time: { start: Date; end: Date }) => items.filter((lead) => inBounds(lead.createdAt, time) && matchesCommon(lead.owner, lead.company) && (filters.source === "All sources" || lead.source === filters.source));
    const leads = filterLeads(leadsData, bounds);
    const priorLeads = previous ? filterLeads(leadsData, previous) : [];
    const deals = dealsData.filter((deal) => matchesCommon(deal.owner, deal.company) && (filters.stage === "All stages" || dealStageMeta[deal.stage]?.label === filters.stage));
    const closedDeals = deals.filter((deal) => deal.outcome === "won" && inBounds(deal.closeDate, bounds));
    const priorClosedDeals = previous ? deals.filter((deal) => deal.outcome === "won" && inBounds(deal.closeDate, previous)) : [];
    const openDeals = deals.filter((deal) => deal.outcome === "open");
    const converted = leads.filter((lead) => lead.status === "converted");
    const revenue = closedDeals.reduce((sum, deal) => sum + deal.value, 0);
    const priorRevenue = priorClosedDeals.reduce((sum, deal) => sum + deal.value, 0);
    const lostDeals = deals.filter((deal) => deal.outcome === "lost" && inBounds(deal.closeDate, bounds));
    const decided = closedDeals.length + lostDeals.length;
    const winRate = decided ? closedDeals.length / decided * 100 : 0;
    // The funnel follows the period: leads that came in, and deals opened, during it.
    const periodDeals = deals.filter((deal) => inBounds(deal.createdAt ?? deal.lastActivity, bounds));
    const sourceData = group(leads, (lead) => lead.source);
    const leadStatus = group(leads, (lead) => lead.status[0].toUpperCase() + lead.status.slice(1));
    const dealStages = dealStageOrder.map((stage) => ({ label: dealStageMeta[stage]?.label ?? "—", value: deals.filter((deal) => deal.stage === stage).length, id: stage }));
    const leadTrend = group(leads, (lead) => new Date(lead.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })).sort((a, b) => Date.parse(`${a.label}, ${new Date().getFullYear()}`) - Date.parse(`${b.label}, ${new Date().getFullYear()}`));
    const revenueTrend = group(closedDeals, (deal) => new Date(deal.closeDate).toLocaleDateString("en-US", { month: "short", day: "numeric" }), (deal) => deal.value).sort((a, b) => a.label.localeCompare(b.label));
    const owners = [...new Set([...leads.map((lead) => lead.owner), ...deals.map((deal) => deal.owner)])];
    const team = owners.map((owner) => { const ownerLeads = leads.filter((lead) => lead.owner === owner); const ownerDeals = deals.filter((deal) => deal.owner === owner); const won = ownerDeals.filter((deal) => deal.outcome === "won"); const ownerRevenue = won.reduce((sum, deal) => sum + deal.value, 0); return { owner, leads: ownerLeads.length, converted: ownerLeads.filter((lead) => lead.status === "converted").length, deals: ownerDeals.length, won: won.length, revenue: ownerRevenue, winRate: ownerDeals.length ? won.length / ownerDeals.length * 100 : 0 }; }).sort((a, b) => b[teamSort] - a[teamSort]);
    const activities = [
      { label: "Calls", value: live.calls },
      { label: "Meetings", value: live.meetings },
      { label: "Tasks completed", value: live.tasksCompleted },
      { label: "Notes", value: companies.reduce((sum, company) => sum + company.notes.length, 0) },
    ];
    const campaigns = sourceData.map((source) => { const sourceLeads = leads.filter((lead) => lead.source === source.label); const sourceCompanies = new Set(sourceLeads.map((lead) => lead.company)); const sourceDeals = closedDeals.filter((deal) => sourceCompanies.has(deal.company)); return { name: source.label, leads: sourceLeads.length, converted: sourceLeads.filter((lead) => lead.status === "converted").length, revenue: sourceDeals.reduce((sum, deal) => sum + deal.value, 0), rate: sourceLeads.length ? sourceLeads.filter((lead) => lead.status === "converted").length / sourceLeads.length * 100 : 0 }; });
    return { bounds, previous, leads, priorLeads, deals, periodDeals, decided, closedDeals, priorClosedDeals, openDeals, converted, revenue, priorRevenue, winRate, sourceData, leadStatus, dealStages, leadTrend, revenueTrend, team, activities, campaigns, pipeline: openDeals.reduce((sum, deal) => sum + deal.value, 0), weightedPipeline: openDeals.reduce((sum, deal) => sum + deal.value * (dealStageMeta[deal.stage]?.probability ?? 0), 0), avgDeal: closedDeals.length ? revenue / closedDeals.length : 0 };
  }, [companies, comparison, dealsData, dealStageMeta, dealStageOrder, filters, leadsData, live.calls, live.meetings, live.tasksCompleted, range, teamSort]);

  const kpis = useMemo(() => {
    const previousLeadCount = analytics.priorLeads.length;
    const priorWon = analytics.priorClosedDeals.length;
    const entries = [
      { label: "Total Leads", value: String(analytics.leads.length), previous: previousLeadCount, current: analytics.leads.length, icon: UsersRound, color: "#8c72ef", href: "/leads" },
      { label: "Converted Leads", value: String(analytics.converted.length), previous: analytics.priorLeads.filter((lead) => lead.status === "converted").length, current: analytics.converted.length, icon: CheckCircle2, color: "#bf6220", href: "/leads?status=converted" },
      { label: "Open Deals", value: String(analytics.openDeals.length), previous: analytics.openDeals.length, current: analytics.openDeals.length, icon: Target, color: "#2f86e8", href: "/deals" },
      { label: "Won Deals", value: String(analytics.closedDeals.length), previous: priorWon, current: analytics.closedDeals.length, icon: Trophy, color: "#bf6220", href: wonDealsHref },
      { label: "Revenue", value: money(analytics.revenue, true), previous: analytics.priorRevenue, current: analytics.revenue, icon: CircleDollarSign, color: "#f0a51b", href: wonDealsHref },
      { label: "Avg. Deal Value", value: money(analytics.avgDeal, true), previous: 0, current: analytics.avgDeal, icon: BarChart3, color: "#ed6577", href: wonDealsHref },
      { label: "Win Rate", value: `${analytics.winRate.toFixed(1)}%`, previous: 0, current: analytics.winRate, icon: TrendingUp, color: "#2f86e8", href: "/deals" },
      { label: "Sales Cycle", value: "—", previous: 0, current: 0, icon: Clock3, color: "#8c72ef", href: "/deals" },
    ];
    // only cards with a real earlier value get a trend; "previous: 0" placeholders don't
    const compared = new Set(["Total Leads", "Converted Leads", "Won Deals", "Revenue"]);
    return entries.map((entry) => {
      const on = comparison !== "No comparison" && compared.has(entry.label);
      const extra: Record<string, { info: string; note: string }> = {
        "Total Leads": { info: "Leads created in the selected period, after filters.", note: range.toLowerCase() },
        "Won Deals": { info: "Deals won with a close date in the selected period.", note: range.toLowerCase() },
        Revenue: { info: "The value of deals won in the selected period.", note: `${money(analytics.avgDeal, true)} average deal` },
        "Win Rate": { info: "Of the deals closed in the period, the share that were won.", note: analytics.decided ? `${analytics.closedDeals.length} won of ${analytics.decided} closed` : "No deals closed in the period" },
      };
      return { ...entry, compared: on, change: on ? percentChange(entry.current, entry.previous) : null, info: extra[entry.label]?.info, note: extra[entry.label]?.note ?? "" };
    });
  }, [analytics, comparison, wonDealsHref, range]);

  const insights = useMemo(() => {
    const items: string[] = [];
    const trend = (delta: number | null, what: string) => {
      if (delta === null || Math.abs(delta) < 0.05) return;
      items.push(`${what} is ${Math.abs(delta).toFixed(1)}% ${delta > 0 ? "higher" : "lower"} than the comparison period.`);
    };
    if (comparison !== "No comparison") {
      trend(percentChange(analytics.leads.length, analytics.priorLeads.length), "Lead volume");
      trend(percentChange(analytics.revenue, analytics.priorRevenue), "Revenue");
    }
    // a "best" source needs at least two sources with conversions to compare
    const converting = analytics.campaigns.filter((c) => c.converted > 0);
    const bestSource = converting.toSorted((a, b) => b.rate - a.rate)[0];
    if (bestSource && converting.length > 1) items.push(`${bestSource.name} currently has the highest lead conversion rate at ${bestSource.rate.toFixed(1)}%.`);
    const leader = analytics.team.filter((t) => t.revenue > 0).toSorted((a, b) => b.revenue - a.revenue)[0];
    if (leader) items.push(`${leader.owner} leads revenue contribution with ${money(leader.revenue)} in won business.`);
    if (!items.length) items.push("Not enough data yet for insights. They appear as leads and won deals come in.");
    return items;
  }, [analytics, comparison]);

  const activeFilterCount = Object.entries(filters).filter(([key, value]) => value !== defaultFilters[key as keyof FilterState]).length;
  const applyView = (view: SavedView) => { setTab(view.tab); setRange(view.range); setComparison(view.comparison); setFilters(view.filters); toast.success(`${view.name} opened`); };
  const saveViews = (next: SavedView[]) => { setSavedViews(next); writeScoped("analytics-views", next); };
  const saveGoals = (next: Goal[]) => { setGoals(next); writeScoped("analytics-goals", next); };
  const drillLead = (point: Point) => router.push(`/leads?source=${encodeURIComponent(point.label)}`);
  const drillDeal = (point: Point) => router.push(`/deals?stage=${point.id ?? "all"}`);
  const exportCsv = () => { const rows = [["Metric", "Value"], ...kpis.map((item) => [item.label, item.value]), [], ["Owner", "Leads", "Deals", "Won", "Revenue"], ...analytics.team.map((item) => [item.owner, item.leads, item.deals, item.won, item.revenue])]; const csv = rows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\n"); const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); link.download = `orion-analytics-${new Date().toISOString().slice(0, 10)}.csv`; link.click(); URL.revokeObjectURL(link.href); toast.success("Filtered analytics exported"); setExportOpen(false); };
  const askNova = (event: FormEvent) => { event.preventDefault(); if (novaQuestion.trim()) router.push(`/ai?prompt=${encodeURIComponent(novaQuestion.trim())}`); };

  const renderPrimary = () => {
    if (tab === "Leads") return <><Panel title="Leads over time" subtitle={`${analytics.leads.length} records match the current filters`} className="xl:col-span-2"><LinePlot data={analytics.leadTrend} onPoint={() => router.push("/leads")} /></Panel><Panel title="Leads by source"><Donut data={analytics.sourceData} onPoint={drillLead} /></Panel><Panel title="Lead lifecycle distribution" subtitle="Status volume and progression across the filtered lead pipeline" className="xl:col-span-3"><LeadLifecycle data={analytics.leadStatus} onPoint={(point) => router.push(`/leads?status=${point.label.toLowerCase()}`)} /></Panel></>;
    if (tab === "Deals" || tab === "Pipeline") return <><Panel title={tab === "Pipeline" ? "Pipeline by stage" : "Deals by stage"} subtitle={`${money(analytics.pipeline)} open pipeline`} className="xl:col-span-2"><Bars data={analytics.dealStages} onPoint={drillDeal} /></Panel><Panel title="Pipeline health"><div className="grid grid-cols-2 gap-3 p-5">{[["Pipeline value", money(analytics.pipeline)], ["Weighted", money(analytics.weightedPipeline)], ["Average deal", money(analytics.deals.length ? analytics.deals.reduce((sum, deal) => sum + deal.value, 0) / analytics.deals.length : 0)], ["Past close date", String(analytics.openDeals.filter((deal) => Date.parse(deal.closeDate) < Date.now()).length)]].map(([label, value]) => <button key={label} onClick={() => router.push("/deals")} className="rounded-xl border border-border p-4 text-left hover:border-primary/30"><b className="block text-lg">{value}</b><span className="text-xs text-muted-foreground">{label}</span></button>)}</div></Panel><Funnel deals={analytics.periodDeals} leadCount={analytics.leads.length} onDrill={drillDeal} /></>;
    if (tab === "Revenue") return <><Panel title="Revenue over time" subtitle="Won deal value in the selected period" className="xl:col-span-2"><Bars data={analytics.revenueTrend} format={(value) => money(value, true)} onPoint={() => router.push(wonDealsHref)} /></Panel><Panel title="Revenue by owner"><Bars data={analytics.team.map((item) => ({ label: item.owner.split(" ")[0], value: item.revenue }))} format={(value) => money(value, true)} /></Panel><Panel title="Forecast" subtitle="Directional estimate based on weighted open pipeline"><div className="p-5"><div className="rounded-xl border border-primary/20 bg-primary/5 p-4"><span className="text-xs uppercase tracking-wider text-primary">Forecast · not confirmed</span><b className="mt-2 block text-3xl">{money(analytics.revenue + analytics.weightedPipeline * .25)}</b><p className="mt-2 text-xs text-muted-foreground">Current revenue plus 25% of weighted pipeline. Confidence improves as deal data is completed.</p></div></div></Panel></>;
    if (tab === "Activities") return <><Panel title="Activity overview" className="xl:col-span-2"><Bars data={analytics.activities} onPoint={(point) => point.label.includes("Tasks") ? router.push("/tasks") : router.push("/calendar")} /></Panel><Panel title="Activity and revenue"><div className="space-y-3 p-5">{analytics.activities.map((item) => <div key={item.label} className="flex items-center gap-3"><span className="grid h-8 w-8 place-items-center rounded-lg bg-primary/10 text-primary"><Activity className="h-4 w-4" /></span><span className="flex-1 text-xs">{item.label}</span><b>{item.value}</b></div>)}<p className="border-t border-border pt-3 text-xs text-muted-foreground">Revenue correlation requires historical activity attribution; current CRM records do not contain it.</p></div></Panel></>;
    if (tab === "Conversion") return <ConversionPanel deals={analytics.periodDeals} leadCount={analytics.leads.length} />;
    if (tab === "Team") return <TeamTable rows={analytics.team} sort={teamSort} onSort={setTeamSort} onOwner={(owner) => { setFilters((current) => ({ ...current, owner })); setTab("Overview"); }} />;
    if (tab === "Campaigns") return <CampaignTable rows={analytics.campaigns} onOpen={(source) => router.push(`/leads?source=${encodeURIComponent(source)}`)} />;
    if (tab === "Custom Analytics") return <CustomBuilder onCreate={(dataset, metric, visualization) => { const view: SavedView = { id: crypto.randomUUID(), name: `${dataset} · ${metric} · ${visualization}`, tab: "Custom Analytics", range, comparison, filters }; saveViews([view, ...savedViews]); toast.success("Custom analytics view saved"); }} />;
    return <>{widgets.trends ? <Panel title="Leads over time" subtitle="Click a point to open the underlying records" className="xl:col-span-2"><LinePlot data={analytics.leadTrend} onPoint={() => router.push("/leads")} /></Panel> : null}{widgets.sources ? <Panel title="Leads by source" action={<button onClick={() => setTab("Leads")} className="text-xs text-primary">View report</button>}><Donut data={analytics.sourceData} onPoint={drillLead} /></Panel> : null}{widgets.funnel ? <Funnel deals={analytics.periodDeals} leadCount={analytics.leads.length} onDrill={drillDeal} /> : null}<Panel title="Revenue over time" className="xl:col-span-2"><Bars data={analytics.revenueTrend} format={(value) => money(value, true)} onPoint={() => router.push(wonDealsHref)} /></Panel><Panel title="Deals by stage"><Bars data={analytics.dealStages} onPoint={drillDeal} /></Panel></>;
  };

  return <div className="space-y-4 pb-5">
    <header className="flex flex-wrap items-end justify-between gap-4"><div><h1 className="text-2xl font-semibold tracking-tight text-foreground">Analytics</h1><p className="mt-1 text-sm text-muted-foreground">Track key metrics and see where your pipeline is going.</p></div><div className="flex flex-wrap items-center gap-2"><label className="orion-glass-control flex h-9 items-center gap-2 rounded-xl px-3"><CalendarDays className="h-4 w-4 text-muted-foreground" /><select value={range} onChange={(event) => setRange(event.target.value as DateRange)} className="bg-transparent text-sm outline-none" aria-label="Date range">{dateRanges.map((item) => <option key={item}>{item}</option>)}</select></label><div className="relative"><button onClick={() => { setFilterOpen(!filterOpen); setExportOpen(false); }} aria-expanded={filterOpen} className="orion-glass-control flex h-9 items-center gap-2 rounded-xl px-3 text-sm"><Filter className="h-4 w-4" />Filters{activeFilterCount ? <span className="rounded-full bg-primary px-1.5 text-primary-foreground">{activeFilterCount}</span> : null}<ChevronDown className="h-3 w-3" /></button>{filterOpen ? <FilterMenu filters={filters} companies={companies} leads={leadsData} deals={dealsData} comparison={comparison} onComparison={setComparison} onChange={setFilters} onClose={() => setFilterOpen(false)} /> : null}</div><div className="relative ml-1"><button onClick={() => { setExportOpen(!exportOpen); setFilterOpen(false); }} aria-expanded={exportOpen} className="orion-glass-control flex h-9 items-center gap-2 rounded-xl px-3.5 text-sm font-medium"><Download className="h-4 w-4" />Export<ChevronDown className="h-3 w-3" /></button>{exportOpen ? <div className="absolute right-0 top-11 z-40 w-44 rounded-xl border border-border bg-popover p-1.5 shadow-2xl"><button onClick={exportCsv} className="w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-foreground/5">Export CSV</button><button onClick={() => { window.print(); setExportOpen(false); }} className="w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-foreground/5">Print / PDF</button><div className="my-1 h-px bg-border" /><button onClick={() => { setExportOpen(false); setDialog("save"); }} className="w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-foreground/5">Save current view</button><button onClick={() => { setExportOpen(false); setDialog("customize"); }} className="w-full rounded-lg px-3 py-2 text-left text-xs hover:bg-foreground/5">Customize dashboard</button></div> : null}</div></div></header>

    {activeFilterCount ? <div className="flex flex-wrap items-center gap-2">{Object.entries(filters).filter(([key, value]) => value !== defaultFilters[key as keyof FilterState]).map(([key, value]) => <button key={key} onClick={() => setFilters((current) => ({ ...current, [key]: defaultFilters[key as keyof FilterState] }))} className="flex items-center gap-1 rounded-full border border-primary/20 bg-primary/5 px-2.5 py-1 text-xs text-primary">{key}: {value}<X className="h-3 w-3" /></button>)}<button onClick={() => setFilters(defaultFilters)} className="text-xs text-muted-foreground hover:text-foreground">Clear all</button></div> : null}

    <PillTabs tabs={visibleTabs} value={tab} onChange={setTab} label="Analytics sections" />

    <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Key numbers">
      {kpis.filter((item) => ["Total Leads", "Won Deals", "Revenue", "Win Rate"].includes(item.label)).map((item) => (
        <StatCard
          key={item.label}
          icon={item.icon}
          label={item.label}
          value={item.value}
          delta={item.change}
          caption={item.compared && item.change !== null ? `vs ${comparison.toLowerCase()}` : item.compared && item.current ? "New this period" : item.note}
          info={item.info}
          onClick={() => router.push(item.href)}
        />
      ))}
    </section>

    {tab === "Overview" ? <AnalyticsOverview analytics={analytics} insights={insights} asOf={live.updatedAt} revenueGoal={goals.find((goal) => goal.metric === "Revenue")?.target ?? null} periodRevenue={analytics.revenue} winRate={analytics.winRate} periodLabel={range} stageLabel={(id) => dealStageMeta[id]?.label ?? "—"} onSetGoal={() => setDialog("goal")} onLead={drillLead} onDeal={drillDeal} onAllLeads={() => router.push("/leads")} onWonDeals={() => router.push(wonDealsHref)} onOwner={(owner) => { setFilters((current) => ({ ...current, owner })); setTab("Team"); }} onActivities={() => setTab("Activities")} onCampaign={(source) => router.push(`/leads?source=${encodeURIComponent(source)}`)} /> : <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_270px]"><main className="grid min-w-0 auto-rows-max gap-3 md:grid-cols-2 xl:grid-cols-3">{renderPrimary()}</main><aside className="space-y-3">{widgets.insights ? <Panel title="Real-time insights" action={<Sparkles className="h-4 w-4 text-primary" />}><div className="space-y-2 p-3">{insights.map((insight, index) => <div key={insight} className="flex gap-2 rounded-lg border border-border/60 p-2.5"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-primary/10 text-xs text-primary">{index + 1}</span><p className="text-xs leading-relaxed text-muted-foreground">{insight}</p></div>)}</div></Panel> : null}<Panel title="Top team performance" action={<button onClick={() => setTab("Team")} className="text-xs text-primary">View all</button>}><div className="space-y-1 p-3">{analytics.team.slice(0, 5).map((item, index) => <button key={item.owner} onClick={() => { setFilters((current) => ({ ...current, owner: item.owner })); setTab("Team"); }} className="flex w-full items-center gap-2 rounded-lg p-2 text-left hover:bg-foreground/[.035]"><span className="grid h-6 w-6 place-items-center rounded-full bg-primary/10 text-xs text-primary">{index + 1}</span><span className="min-w-0 flex-1"><b className="block truncate text-xs">{item.owner}</b><span className="text-xs text-muted-foreground">{item.won} won · {item.winRate.toFixed(1)}%</span></span><b className="text-xs text-success">{money(item.revenue, true)}</b></button>)}</div></Panel>{widgets.goals ? <Panel title="Goals & targets" action={<button onClick={() => setDialog("goal")} aria-label="Create goal" className="text-primary"><Plus className="h-4 w-4" /></button>}><div className="space-y-3 p-3">{goals.map((goal) => { const current = goal.metric === "Revenue" ? analytics.revenue : goal.metric === "Leads" ? analytics.leads.length : goal.metric === "Won deals" ? analytics.closedDeals.length : analytics.activities.reduce((sum, item) => sum + item.value, 0); const progress = Math.min(current / goal.target * 100, 100); return <div key={goal.id} className="rounded-lg border border-border p-3"><div className="flex items-center justify-between"><span><b className="block text-xs">{goal.name}</b><span className="text-xs text-muted-foreground">{goal.metric}: {goal.metric === "Revenue" ? money(current) : current} / {goal.metric === "Revenue" ? money(goal.target) : goal.target}</span></span><button onClick={() => saveGoals(goals.filter((item) => item.id !== goal.id))} className="text-muted-foreground hover:text-destructive"><X className="h-3 w-3" /></button></div><div className="mt-2 h-1.5 rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: `${progress}%` }} /></div></div>; })}</div></Panel> : null}<Panel title="Analytics controls"><div className="grid grid-cols-2 gap-2 p-3">{novaReady !== false ? <button onClick={() => setDialog("nova")} className="orion-glass-control flex h-9 items-center justify-center gap-2 rounded-lg text-xs"><BrainCircuit className="h-3.5 w-3.5 text-primary" />Ask Nova</button> : null}</div><div className="border-t border-border px-3 py-2 text-xs text-muted-foreground"><span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-success" />Data updated {updatedAt ? updatedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "loading…"}</span></div></Panel>{savedViews.length ? <Panel title="Saved views"><div className="space-y-1 p-2">{savedViews.slice(0, 4).map((view) => <div key={view.id} className="flex items-center gap-1"><button onClick={() => applyView(view)} className="min-w-0 flex-1 truncate rounded-lg px-2 py-2 text-left text-xs hover:bg-foreground/5"><Eye className="mr-2 inline h-3 w-3 text-primary" />{view.name}</button><button onClick={() => saveViews(savedViews.filter((item) => item.id !== view.id))} className="p-2 text-muted-foreground hover:text-destructive"><X className="h-3 w-3" /></button></div>)}</div></Panel> : null}</aside></div>}

    <footer className="orion-panel flex flex-wrap items-center justify-between gap-3 p-3"><span className="flex items-center gap-2 text-xs text-muted-foreground"><RefreshCw className="h-3.5 w-3.5 text-primary" />Metrics recalculate from {leadsData.length} leads, {dealsData.length} deals, {companies.length} companies, {live.tasksTotal} tasks, and {live.activityTotal} calendar activities.</span><div className="flex gap-2">{novaReady !== false ? <button onClick={() => setDialog("nova")} className="orion-glass-control flex h-8 items-center gap-2 rounded-lg px-3 text-xs"><BrainCircuit className="h-3.5 w-3.5" />Ask Nova</button> : null}<button onClick={() => setDialog("customize")} className="orion-add-widget flex h-8 items-center gap-2 rounded-lg px-3 text-xs font-semibold"><Plus className="h-3.5 w-3.5" />Customize</button></div></footer>

    {dialog === "save" ? <SaveViewModal onClose={() => setDialog(null)} onSave={(name) => { saveViews([{ id: crypto.randomUUID(), name, tab, range, comparison, filters }, ...savedViews]); setDialog(null); toast.success("Analytics view saved"); }} /> : null}
    {dialog === "goal" ? <GoalModal onClose={() => setDialog(null)} onSave={(goal) => { saveGoals([goal, ...goals]); setDialog(null); toast.success("Goal created"); }} /> : null}
    {dialog === "customize" ? <Modal title="Customize analytics" description="Choose which widgets appear in the overview." onClose={() => setDialog(null)}><div className="mt-5 grid grid-cols-2 gap-2">{Object.entries(widgets).map(([key, enabled]) => <button key={key} onClick={() => setWidgets((current) => ({ ...current, [key]: !enabled }))} className={cn("flex items-center justify-between rounded-xl border p-3 text-xs capitalize", enabled ? "border-primary/30 bg-primary/5 text-primary" : "border-border text-muted-foreground")}>{key}<span className={cn("h-2 w-2 rounded-full", enabled ? "bg-primary" : "bg-muted")} /></button>)}</div><button onClick={() => { writeScoped("analytics-widgets", widgets); setDialog(null); toast.success("Dashboard layout saved"); }} className="orion-add-widget mt-5 h-9 w-full rounded-lg text-xs font-semibold">Save layout</button></Modal> : null}
    {dialog === "nova" ? <Modal title="Ask Nova" description="Nova looks it up in ORION. It doesn’t use the filters on this page." onClose={() => setDialog(null)}><form onSubmit={askNova} className="mt-5"><label className="orion-glass-control flex h-11 items-center rounded-xl px-3"><input autoFocus value={novaQuestion} onChange={(event) => setNovaQuestion(event.target.value)} placeholder="Which lead source converts best?" className="min-w-0 flex-1 bg-transparent text-xs outline-none" /><button className="text-primary" aria-label="Analyze"><Send className="h-4 w-4" /></button></label></form></Modal> : null}
  </div>;
}

type OverviewAnalytics = {
  leadTrend: Point[];
  sourceData: Point[];
  revenueTrend: Point[];
  dealStages: Point[];
  deals: Deal[];
  /** Deals opened in the selected period: what the funnel counts. */
  periodDeals: Deal[];
  decided: number;
  leads: Lead[];
  team: TeamRow[];
  activities: Point[];
  campaigns: Array<{ name: string; leads: number; converted: number; revenue: number; rate: number }>;
};

function AnalyticsOverview({ analytics, insights, asOf, revenueGoal, periodRevenue, winRate, periodLabel, stageLabel, onSetGoal, onLead, onDeal, onAllLeads, onWonDeals, onOwner, onActivities, onCampaign }: {
  analytics: OverviewAnalytics;
  insights: string[];
  /** When the data was last loaded: "now" for the trend chart. */
  asOf: number;
  revenueGoal: number | null;
  periodRevenue: number;
  winRate: number;
  periodLabel: string;
  stageLabel: (id: DealStage) => string;
  onSetGoal: () => void;
  onLead: (point: Point) => void;
  onDeal: (point: Point) => void;
  onAllLeads: () => void;
  onWonDeals: () => void;
  onOwner: (owner: string) => void;
  onActivities: () => void;
  onCampaign: (source: string) => void;
}) {
  const totalDealValue = analytics.deals.reduce((sum, deal) => sum + deal.value, 0);
  const wonCount = analytics.deals.filter((deal) => deal.outcome === "won").length;
  return <div className="grid min-w-0 items-stretch gap-4 md:grid-cols-2 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1.15fr)_minmax(300px,.9fr)]">
    <RevenueInsights deals={analytics.deals} asOf={asOf} onOpen={onWonDeals} />
    <InsightCard title="Sales overview" subtitle={periodLabel} bodyClassName="flex flex-col justify-between gap-5 px-5 pb-5 pt-2">
      <Gauge share={analytics.decided ? winRate / 100 : null} value={analytics.decided ? `${winRate.toFixed(1)}%` : "—"} label={analytics.decided ? "Win rate" : "No deals closed yet"} />
      <div>
        <TargetBar label="Revenue won" value={money(periodRevenue)} targetLabel="Target" target={revenueGoal ? money(revenueGoal) : "not set"} share={revenueGoal ? periodRevenue / revenueGoal : null} />
        {revenueGoal ? null : <button type="button" onClick={onSetGoal} className="mt-2 text-xs font-medium text-primary transition hover:text-primary/80">Set a revenue target</button>}
      </div>
    </InsightCard>
    <LeadTrendPanel data={analytics.leadTrend} onOpen={onAllLeads} />
    <Panel title="Leads by Source" action={<button onClick={onAllLeads} className="text-xs text-primary">View full report</button>}><Donut data={analytics.sourceData} onPoint={onLead} /></Panel>
    <Funnel deals={analytics.periodDeals} leadCount={analytics.leads.length} onDrill={onDeal} />

    <Panel title="Deals by Stage" action={<button onClick={() => onDeal({ label: "All", value: analytics.deals.length, id: "all" })} className="text-xs text-primary">View full report</button>}><div className="p-3"><div className="grid grid-cols-[1fr_42px_70px_55px] gap-2 border-b border-border pb-2 text-xs text-muted-foreground"><span>Stage</span><span>Deals</span><span>Value</span><span>Conversion</span></div>{analytics.dealStages.map((stage, index) => { const value = analytics.deals.filter((deal) => deal.stage === stage.id).reduce((sum, deal) => sum + deal.value, 0); return <button key={stage.label} onClick={() => onDeal(stage)} className="grid w-full grid-cols-[1fr_42px_70px_55px] gap-2 border-b border-border/50 py-2 text-left text-xs hover:bg-foreground/[.025]"><span className="flex min-w-0 items-center gap-2"><i className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: palette[index % palette.length] }} /><span className="truncate">{stage.label}</span></span><span>{stage.value}</span><span>{money(value, true)}</span><span>{totalDealValue ? (value / totalDealValue * 100).toFixed(1) : "0.0"}%</span></button>; })}<div className="mt-2 flex justify-between text-xs text-muted-foreground"><span>{analytics.deals.length} total deals</span><span>{wonCount} won</span></div></div></Panel>
    <Panel title="Leads by Owner" action={<button onClick={onAllLeads} className="text-xs text-primary">View full report</button>}><div className="flex min-h-60 flex-col p-3"><div className="grid grid-cols-[1fr_38px_38px_66px] gap-2 border-b border-border pb-2 text-xs text-muted-foreground"><span>Owner</span><span>Leads</span><span>Won</span><span>Conversion</span></div>{analytics.team.slice(0, 5).map((item) => <button key={item.owner} onClick={() => onOwner(item.owner)} className="grid w-full grid-cols-[1fr_38px_38px_66px] items-center gap-2 border-b border-border/50 py-2.5 text-left text-xs hover:bg-foreground/[.025]"><span className="flex min-w-0 items-center gap-2"><i className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/10 not-italic text-xs text-primary">{item.owner.split(" ").map((part) => part[0]).join("")}</i><b className="truncate">{item.owner}</b></span><span>{item.leads}</span><span>{item.won}</span><span className="flex items-center gap-1"><b>{item.winRate.toFixed(1)}%</b><i className="h-1 flex-1 rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: `${item.winRate}%` }} /></i></span></button>)}<div className="mt-auto flex items-center justify-between border-t border-border pt-3 text-xs text-muted-foreground"><span>{analytics.team.length} active owners</span><b className="text-foreground">{analytics.leads.length} assigned leads</b></div></div></Panel>

    <Panel title="Activity Overview" action={<button onClick={onActivities} className="text-xs text-primary">View full report</button>}><div className="grid grid-cols-2 gap-2 p-3">{analytics.activities.map((item, index) => <button key={item.label} onClick={onActivities} className="flex min-w-0 items-center gap-2 rounded-lg border border-border/60 p-2 text-left hover:border-primary/25"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg" style={{ color: palette[index % palette.length], backgroundColor: `${palette[index % palette.length]}16` }}><Activity className="h-3.5 w-3.5" /></span><span className="min-w-0"><b className="block text-xs">{item.value}</b><small className="block truncate text-xs text-muted-foreground">{item.label}</small></span></button>)}</div></Panel>

    <Panel title="Insights" className="md:col-span-2 xl:col-span-3"><div className="grid gap-3 p-4 md:grid-cols-3">{insights.slice(0, 3).map((insight, index) => <div key={insight} className="flex items-center gap-3 border-border md:border-r md:pr-4 md:last:border-0"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"><Sparkles className="h-4 w-4" /></span><p className="text-xs leading-relaxed text-muted-foreground">{insight}<button onClick={index === 0 ? onAllLeads : onWonDeals} className="ml-1 text-primary">View</button></p></div>)}</div></Panel>
    <Panel title="Top Campaign Performance" className="md:col-span-2 xl:col-span-3" action={<button onClick={() => analytics.campaigns[0] && onCampaign(analytics.campaigns[0].name)} className="text-xs text-primary">View full report</button>}>{analytics.campaigns.length ? <div className="grid gap-2 p-3 md:grid-cols-3">{analytics.campaigns.slice(0, 3).map((campaign, index) => <button key={campaign.name} onClick={() => onCampaign(campaign.name)} className="rounded-xl border border-border/70 p-3 text-left hover:border-primary/25 hover:bg-foreground/[.02]"><div className="flex items-center justify-between gap-2"><span className="flex min-w-0 items-center gap-2"><i className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-primary/10 not-italic text-xs text-primary">{index + 1}</i><b className="truncate text-xs">{campaign.name} acquisition</b></span><span className="rounded-full bg-success/10 px-2 py-1 text-xs text-success">Active</span></div><div className="mt-3 grid grid-cols-4 divide-x divide-border text-center"><span><small className="block text-xs text-muted-foreground">Leads</small><b className="text-xs">{campaign.leads}</b></span><span><small className="block text-xs text-muted-foreground">Converted</small><b className="text-xs">{campaign.converted}</b></span><span><small className="block text-xs text-muted-foreground">Revenue</small><b className="text-xs">{money(campaign.revenue, true)}</b></span><span><small className="block text-xs text-muted-foreground">Conversion</small><b className="text-xs">{campaign.rate.toFixed(1)}%</b></span></div></button>)}</div> : <Empty message="No attributed campaign data." />}</Panel>
    <RecentDeals deals={analytics.deals} stageLabel={stageLabel} onOpen={() => onDeal({ label: "All", value: analytics.deals.length, id: "all" })} />
  </div>;
}

const TREND_STEPS = ["Weekly", "Monthly"] as const;

/** Won revenue over the last twelve weeks or months, with the change against the twelve before. */
function RevenueInsights({ deals, asOf, onOpen }: { deals: Deal[]; asOf: number; onOpen: () => void }) {
  const [step, setStep] = useState<(typeof TREND_STEPS)[number]>("Monthly");
  const trend = useMemo(() => {
    const now = new Date(asOf || 0);
    const won = deals.filter((deal) => deal.outcome === "won").map((deal) => ({ at: Date.parse(deal.closeDate), value: deal.value })).filter((deal) => Number.isFinite(deal.at));
    // Bucket starts, oldest first: 24 of them, so the first 12 are the period before.
    const starts: Date[] = [];
    for (let back = 23; back >= 0; back -= 1) {
      if (step === "Monthly") starts.push(new Date(now.getFullYear(), now.getMonth() - back, 1));
      else {
        const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) - back * 7);
        starts.push(monday);
      }
    }
    const ends = starts.map((start, index) => starts[index + 1]?.getTime() ?? Infinity);
    const totals = starts.map((start, index) => {
      const inside = won.filter((deal) => deal.at >= start.getTime() && deal.at < ends[index]);
      return { start, value: inside.reduce((sum, deal) => sum + deal.value, 0), n: inside.length };
    });
    const current = totals.slice(12);
    const before = totals.slice(0, 12).reduce((sum, bucket) => sum + bucket.value, 0);
    const total = current.reduce((sum, bucket) => sum + bucket.value, 0);
    return {
      total,
      delta: percentChange(total, before),
      bars: current.map<BarPoint>((bucket) => ({
        label: step === "Monthly" ? bucket.start.toLocaleDateString("en-US", { month: "short" }) : bucket.start.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
        title: step === "Monthly" ? bucket.start.toLocaleDateString("en-US", { month: "long", year: "numeric" }) : `Week of ${bucket.start.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`,
        value: bucket.value,
        note: `${bucket.n} ${bucket.n === 1 ? "deal" : "deals"} won`,
      })),
    };
  }, [deals, asOf, step]);
  const span = step === "Monthly" ? "12 months" : "12 weeks";
  return (
    <InsightCard title="Revenue insights" className="md:col-span-2" action={<Segmented options={TREND_STEPS} value={step} onChange={setStep} label="Bar size" />}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 pt-1">
        <span className="text-[34px] font-semibold leading-10 tracking-tight tabular-nums text-foreground">{money(trend.total)}</span>
        <Delta value={trend.delta} />
        <span className="text-xs text-muted-foreground">won in the last {span}{trend.delta === null ? "" : ` · vs the ${span} before`}</span>
      </div>
      <PillBars data={trend.bars} format={(value) => money(value, true)} height={270} ariaLabel={`Revenue won, last ${span}`} onSelect={onOpen} empty={`No deals were won in the last ${span}.`} />
    </InsightCard>
  );
}

const DEAL_STATES = ["All deals", "Open", "Won", "Lost"] as const;

/** The latest deals as a table: the numbers above, row by row. */
function RecentDeals({ deals, stageLabel, onOpen }: { deals: Deal[]; stageLabel: (id: DealStage) => string; onOpen: () => void }) {
  const [query, setQuery] = useState("");
  const [state, setState] = useState<(typeof DEAL_STATES)[number]>("All deals");
  const rows = useMemo(() => {
    const text = query.trim().toLowerCase();
    return deals
      .filter((deal) => state === "All deals" || deal.outcome === state.toLowerCase())
      .filter((deal) => !text || `${deal.name} ${deal.company}`.toLowerCase().includes(text))
      .toSorted((a, b) => Date.parse(b.lastActivity) - Date.parse(a.lastActivity));
  }, [deals, query, state]);
  return (
    <section className="orion-panel overflow-hidden rounded-[20px] p-4 md:col-span-2 xl:col-span-3">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border/70 bg-foreground/[0.03] px-4 py-2.5">
        <h2 className="mr-auto text-[15px] font-semibold text-foreground">Recent deals</h2>
        <label className="relative">
          <span className="sr-only">Search deals</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search" className="orion-glass-control h-9 w-44 rounded-xl pl-8 pr-3 text-sm text-foreground outline-none placeholder:text-muted-foreground sm:w-56" />
        </label>
        <select value={state} onChange={(event) => setState(event.target.value as typeof state)} aria-label="Deal status" className="orion-glass-control h-9 rounded-xl px-3 text-sm text-foreground outline-none">
          {DEAL_STATES.map((item) => <option key={item}>{item}</option>)}
        </select>
        <button type="button" onClick={onOpen} className="orion-glass-control h-9 rounded-xl px-3.5 text-sm font-medium text-foreground">Open deals</button>
      </div>
      {rows.length ? (
        <div className="mt-3 overflow-x-auto rounded-2xl border border-border/70">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="bg-foreground/[0.03] text-xs text-muted-foreground">
                <th className="px-4 py-3 font-medium">Deal</th>
                <th className="px-4 py-3 font-medium">Last change</th>
                <th className="px-4 py-3 font-medium">Company</th>
                <th className="px-4 py-3 font-medium">Stage</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Value</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 8).map((deal) => (
                <tr key={deal.id} className="border-t border-border/60">
                  <td className="max-w-[260px] truncate px-4 py-3 font-medium text-foreground">{deal.name}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{new Date(deal.lastActivity).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" })}</td>
                  <td className="max-w-[200px] truncate px-4 py-3 text-foreground">{deal.company || "—"}</td>
                  <td className="max-w-[160px] truncate px-4 py-3 text-foreground">{stageLabel(deal.stage)}</td>
                  <td className="px-4 py-3"><StatusPill tone={deal.outcome === "won" ? "good" : deal.outcome === "lost" ? "bad" : "warn"}>{deal.outcome === "won" ? "Won" : deal.outcome === "lost" ? "Lost" : "Open"}</StatusPill></td>
                  <td className="px-4 py-3 text-right font-medium tabular-nums text-foreground">{money(deal.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="px-4 py-10 text-center text-xs text-muted-foreground">{deals.length ? "No deals match that search." : "No deals yet."}</p>
      )}
      {rows.length > 8 ? <p className="mt-2 px-1 text-xs text-muted-foreground">Showing the latest 8 of {rows.length}.</p> : null}
    </section>
  );
}

/** Leads, then each open stage of the real pipeline (deals that reached it or
 *  went further), then Won. Lost deals drop out of the funnel. */
function useFunnelRows(deals: Deal[], leadCount: number) {
  const { dealStageOrder, dealStageMeta } = useDealStages();
  const open = dealStageOrder.filter((id) => !dealStageMeta[id]?.isWon && !dealStageMeta[id]?.isLost);
  const wonId = dealStageOrder.find((id) => dealStageMeta[id]?.isWon);
  const won = deals.filter((deal) => deal.outcome === "won").length;
  const reached = (index: number) => deals.filter((deal) => deal.outcome === "open" && open.indexOf(deal.stage) >= index).length + won;
  return [
    { label: "Leads", value: leadCount, id: "all" },
    ...open.map((id, index) => ({ label: dealStageMeta[id]?.label ?? "—", value: reached(index), id })),
    { label: "Won", value: won, id: wonId ?? "all" },
  ];
}

function Funnel({ deals, leadCount, onDrill }: { deals: Deal[]; leadCount: number; onDrill: (point: Point) => void }) {
  const rows = useFunnelRows(deals, leadCount);
  const funnelShade = (index: number, count: number) => 1 - (index / Math.max(count - 1, 1)) * 0.62;
  const maximum = Math.max(rows[0].value, ...rows.map((row) => row.value), 1);
  const visualWidth = (value: number) => 30 + (value / maximum) * 70;

  return <Panel title="Sales Funnel" action={<button onClick={() => onDrill(rows[0])} className="text-xs text-primary">View full report</button>}><div className="space-y-1.5 p-4">{rows.map((row, index) => {
    const currentWidth = visualWidth(row.value);
    const nextWidth = index < rows.length - 1 ? visualWidth(rows[index + 1].value) : Math.max(currentWidth * .68, 20);
    const totalRate = row.value / maximum * 100;
    const previousValue = index ? rows[index - 1].value : row.value;
    const stageRate = previousValue ? row.value / previousValue * 100 : 0;
    return <button key={row.label} onClick={() => onDrill(row)} title={`${row.label}: ${row.value} · ${Math.round(totalRate)}% of the widest step`} aria-label={`Open ${row.label} records`} className="group grid w-full grid-cols-[minmax(150px,1.25fr)_minmax(125px,.9fr)] items-center gap-4 text-left"><span className="relative block h-9"><span className="absolute inset-0 rounded-sm transition-opacity group-hover:opacity-80" style={{ backgroundColor: ACCENT, opacity: funnelShade(index, rows.length), clipPath: `polygon(${(100 - currentWidth) / 2}% 0, ${100 - (100 - currentWidth) / 2}% 0, ${100 - (100 - nextWidth) / 2}% 100%, ${(100 - nextWidth) / 2}% 100%)` }} /></span><span className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-xs"><span className="truncate text-muted-foreground">{index === 0 ? "Total Leads" : row.label}</span><span className="whitespace-nowrap"><b className="tabular-nums">{row.value}</b><small className="ml-1 tabular-nums text-muted-foreground">({Math.round(totalRate)}%)</small></span></span><span className="sr-only">{index ? `${Math.round(stageRate)}% advanced from the previous stage` : "All filtered leads"}</span></button>;
  })}<div className="grid grid-cols-[minmax(150px,1.25fr)_minmax(125px,.9fr)] gap-4 pt-1"><span className="text-center text-xs text-muted-foreground">Segment width reflects record volume</span><span className="text-right text-xs text-muted-foreground">% of the widest step</span></div></div></Panel>;
}

function ConversionPanel({ deals, leadCount }: { deals: Deal[]; leadCount: number }) {
  const rows = useFunnelRows(deals, leadCount);
  const steps = rows.slice(1).map((row, index) => ({ label: `${rows[index].label} → ${row.label}`, from: rows[index].value, to: row.value }));
  return <Panel title="Conversion journey" subtitle="Stage progression calculated from current records" className="md:col-span-2 xl:col-span-3"><div className="grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-4">{steps.map((step) => { const conversion = step.from ? step.to / step.from * 100 : 0; return <div key={step.label} className="rounded-xl border border-border p-4"><span className="text-xs text-muted-foreground">{step.label}</span><b className="mt-3 block text-2xl">{conversion.toFixed(1)}%</b><div className="mt-3 h-1.5 rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(conversion, 100)}%` }} /></div><span className="mt-2 block text-xs text-muted-foreground">{step.to} converted · {(100 - Math.min(conversion, 100)).toFixed(1)}% drop-off</span></div>; })}</div></Panel>;
}

type TeamRow = { owner: string; leads: number; converted: number; deals: number; won: number; revenue: number; winRate: number };
function TeamTable({ rows, sort, onSort, onOwner }: { rows: TeamRow[]; sort: "revenue" | "leads" | "won" | "winRate"; onSort: (sort: "revenue" | "leads" | "won" | "winRate") => void; onOwner: (owner: string) => void }) {
  return <Panel title="Team performance" subtitle="Select a member to filter the complete dashboard" className="md:col-span-2 xl:col-span-3"><div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-xs"><thead><tr className="border-b border-border text-xs text-muted-foreground"><th className="px-4 py-3">Owner</th>{(["leads", "won", "revenue", "winRate"] as const).map((key) => <th key={key}><button onClick={() => onSort(key)} className={cn("capitalize", sort === key && "text-primary")}>{key === "winRate" ? "Win rate" : key}</button></th>)}<th>Deals</th><th>Converted</th></tr></thead><tbody>{rows.map((row) => <tr key={row.owner} className="border-b border-border/60 hover:bg-foreground/[.025]"><td className="px-4 py-3"><button onClick={() => onOwner(row.owner)} className="flex items-center gap-2"><span className="grid h-7 w-7 place-items-center rounded-full bg-primary/10 text-xs text-primary">{row.owner.split(" ").map((part) => part[0]).join("")}</span><b>{row.owner}</b></button></td><td>{row.leads}</td><td>{row.won}</td><td className="text-success">{money(row.revenue)}</td><td>{row.winRate.toFixed(1)}%</td><td>{row.deals}</td><td>{row.converted}</td></tr>)}</tbody></table></div></Panel>;
}

function CampaignTable({ rows, onOpen }: { rows: Array<{ name: string; leads: number; converted: number; revenue: number; rate: number }>; onOpen: (name: string) => void }) {
  return <Panel title="Campaign & source attribution" subtitle="Revenue is matched through lead company attribution; campaign cost is not available" className="md:col-span-2 xl:col-span-3">{rows.length ? <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left text-xs"><thead><tr className="border-b border-border text-muted-foreground"><th className="px-4 py-3">Source / campaign</th><th>Leads</th><th>Converted</th><th>Revenue</th><th>Conversion rate</th><th>Cost / ROI</th></tr></thead><tbody>{rows.map((row) => <tr key={row.name} className="border-b border-border/60"><td className="px-4 py-3"><button onClick={() => onOpen(row.name)} className="font-medium text-primary hover:underline">{row.name}</button></td><td>{row.leads}</td><td>{row.converted}</td><td>{money(row.revenue)}</td><td>{row.rate.toFixed(1)}%</td><td className="text-muted-foreground">Not tracked</td></tr>)}</tbody></table></div> : <Empty message="No campaign attribution exists for this period." />}</Panel>;
}

function CustomBuilder({ onCreate }: { onCreate: (dataset: string, metric: string, visualization: string) => void }) {
  const [dataset, setDataset] = useState("Leads"); const [metric, setMetric] = useState("Count"); const [visualization, setVisualization] = useState("Bar");
  return <Panel title="Custom analytics builder" subtitle="Create a reusable visualization from CRM datasets" className="md:col-span-2 xl:col-span-3"><div className="grid gap-4 p-5 sm:grid-cols-3">{[["Dataset", dataset, setDataset, ["Leads", "Deals", "Contacts", "Activities", "Revenue"]], ["Metric", metric, setMetric, ["Count", "Value", "Conversion rate", "Average"]], ["Visualization", visualization, setVisualization, ["Line", "Bar", "Area", "Donut", "Funnel", "Table", "KPI"]]].map(([label, value, setter, options]) => <label key={label as string} className="text-xs text-muted-foreground">{label as string}<select value={value as string} onChange={(event) => (setter as (value: string) => void)(event.target.value)} className="orion-glass-control mt-2 h-10 w-full rounded-lg px-3 text-xs">{(options as string[]).map((option) => <option key={option}>{option}</option>)}</select></label>)}</div><div className="border-t border-border p-5"><button onClick={() => onCreate(dataset, metric, visualization)} className="orion-add-widget h-9 rounded-lg px-4 text-xs font-semibold">Create visualization</button></div></Panel>;
}

function FilterMenu({ filters, companies, leads, deals, comparison, onComparison, onChange, onClose }: { filters: FilterState; companies: CompanyRecord[]; leads: Lead[]; deals: Deal[]; comparison: Comparison; onComparison: (comparison: Comparison) => void; onChange: (filters: FilterState) => void; onClose: () => void }) {
  const { dealStageOrder, dealStageMeta } = useDealStages();
  const stageNames = dealStageOrder.map((id) => dealStageMeta[id]?.label ?? "—");
  const owners = [...new Set([...leads.map((lead) => lead.owner), ...deals.map((deal) => deal.owner)])]; const industries = [...new Set(companies.map((company) => company.industry))];
  return <div className="absolute right-0 top-11 z-50 w-72 rounded-xl border border-border bg-popover p-3 shadow-2xl"><div className="grid grid-cols-2 gap-3">{[["Owner", "owner", ["All owners", ...owners]], ["Lead source", "source", ["All sources", ...new Set(leads.map((lead) => lead.source))]], ["Deal stage", "stage", ["All stages", ...stageNames]], ["Industry", "industry", ["All industries", ...industries]]].map(([label, key, options]) => <label key={key as string} className="text-xs text-muted-foreground">{label as string}<select value={filters[key as keyof FilterState]} onChange={(event) => onChange({ ...filters, [key as string]: event.target.value })} className="orion-glass-control mt-1 h-9 w-full rounded-lg px-2 text-xs">{(options as string[]).map((option) => <option key={option} value={option}>{option}</option>)}</select></label>)}</div><label className="mt-3 block text-xs text-muted-foreground">Comparison<select value={comparison} onChange={(event) => onComparison(event.target.value as Comparison)} className="orion-glass-control mt-1 h-9 w-full rounded-lg px-2 text-xs">{comparisons.map((item) => <option key={item}>{item}</option>)}</select></label><div className="mt-3 flex justify-between border-t border-border pt-3"><button onClick={() => { onChange(defaultFilters); onComparison("Previous period"); }} className="text-xs text-muted-foreground">Reset</button><button onClick={onClose} className="text-xs font-medium text-primary">Apply filters</button></div></div>;
}

function SaveViewModal({ onClose, onSave }: { onClose: () => void; onSave: (name: string) => void }) { const [name, setName] = useState("Sales manager overview"); return <Modal title="Save analytics view" description="Preserve the current filters, period, comparison, and active tab." onClose={onClose}><form onSubmit={(event) => { event.preventDefault(); if (name.trim()) onSave(name.trim()); }} className="mt-5"><label className="text-xs text-muted-foreground">View name<input autoFocus value={name} onChange={(event) => setName(event.target.value)} className="orion-glass-control mt-2 h-10 w-full rounded-lg px-3 text-xs outline-none" /></label><button className="orion-add-widget mt-4 h-9 w-full rounded-lg text-xs font-semibold">Save view</button></form></Modal>; }
function GoalModal({ onClose, onSave }: { onClose: () => void; onSave: (goal: Goal) => void }) { const [name, setName] = useState("Monthly revenue target"); const [metric, setMetric] = useState<Goal["metric"]>("Revenue"); const [target, setTarget] = useState(50000); return <Modal title="Create goal" description="Track progress using live analytics metrics." onClose={onClose}><div className="mt-5 space-y-3"><input value={name} onChange={(event) => setName(event.target.value)} className="orion-glass-control h-10 w-full rounded-lg px-3 text-xs outline-none" /><select value={metric} onChange={(event) => setMetric(event.target.value as Goal["metric"])} className="orion-glass-control h-10 w-full rounded-lg px-3 text-xs"><option>Revenue</option><option>Leads</option><option>Won deals</option><option>Activities</option></select><input type="number" min="1" value={target} onChange={(event) => setTarget(Number(event.target.value))} className="orion-glass-control h-10 w-full rounded-lg px-3 text-xs outline-none" /><button onClick={() => onSave({ id: crypto.randomUUID(), name, metric, target })} className="orion-add-widget h-9 w-full rounded-lg text-xs font-semibold">Create goal</button></div></Modal>; }
