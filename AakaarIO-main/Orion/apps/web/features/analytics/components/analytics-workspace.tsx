"use client";

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  Activity, ArrowDown, ArrowUp, BarChart3, BrainCircuit, CalendarDays,
  CheckCircle2, ChevronDown, CircleDollarSign, Clock3, Download, Eye,
  Filter, Flag, LineChart, MoreHorizontal, Plus, RefreshCw, Save, Send,
  Settings2, Sparkles, Target, TrendingDown, TrendingUp, Trophy, UsersRound, X,
} from "lucide-react";
import { toast } from "sonner";
import { mockLeads } from "@/features/leads/constants/mock-leads";
import { mockDeals, dealStageMeta, dealStageOrder } from "@/features/deals/constants/mock-deals";
import { mockCompanies } from "@/features/contacts/constants/mock-relationships";
import { workspaceTasks } from "@/features/tasks/constants/workspace-tasks";
import { initialCalendarEvents } from "@/features/calendar/constants/events";
import type { CompanyRecord } from "@/features/contacts/types";
import type { Deal, DealStage } from "@/features/deals/types";
import type { Lead } from "@/features/leads/types";
import { cn } from "@/shared/lib/utils";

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
const palette = ["#ff6b00", "#2f86e8", "#8c6ee8", "#f0a51b", "#ed6577", "#64748b"];
const companyStorageKey = "orion-crm-companies";

function money(value: number, compact = false) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0, notation: compact ? "compact" : "standard" }).format(value);
}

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

function percentChange(current: number, previous: number) {
  if (!previous) return current ? 100 : 0;
  return ((current - previous) / previous) * 100;
}

function group<T>(items: T[], label: (item: T) => string, value: (item: T) => number = () => 1): Point[] {
  const values = new Map<string, number>();
  for (const item of items) values.set(label(item), (values.get(label(item)) ?? 0) + value(item));
  return [...values].map(([name, amount]) => ({ label: name, value: amount })).sort((a, b) => b.value - a.value);
}

function Panel({ title, subtitle, action, children, className }: { title: string; subtitle?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return <section className={cn("orion-panel min-w-0 overflow-hidden", className)}><header className="flex min-h-12 items-center justify-between gap-3 border-b border-border px-4 py-3"><span><h2 className="text-xs font-semibold">{title}</h2>{subtitle ? <p className="mt-0.5 text-[9px] text-muted-foreground">{subtitle}</p> : null}</span>{action}</header>{children}</section>;
}

function Empty({ message }: { message: string }) {
  return <div className="grid min-h-48 place-items-center p-6 text-center"><span><BarChart3 className="mx-auto h-7 w-7 text-muted-foreground/50" /><p className="mt-2 text-xs text-muted-foreground">{message}</p></span></div>;
}

function Sparkline({ values, color = "#ff6b00" }: { values: number[]; color?: string }) {
  const max = Math.max(...values, 1); const min = Math.min(...values, 0);
  const points = values.map((value, index) => `${(index / Math.max(values.length - 1, 1)) * 70},${28 - ((value - min) / Math.max(max - min, 1)) * 24}`).join(" ");
  return <svg viewBox="0 0 70 30" className="h-8 w-[70px]" aria-hidden="true"><polyline points={points} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" /></svg>;
}

function LinePlot({ data, format = String, onPoint }: { data: Point[]; format?: (value: number) => string; onPoint?: (point: Point) => void }) {
  if (!data.length) return <Empty message="No data is available for this period." />;
  const dataMax = Math.max(...data.map((item) => item.value), 1);
  const axisMax = dataMax <= 5 ? Math.ceil(dataMax) : Math.ceil(dataMax / 4) * 4;
  const tickValues = axisMax <= 5
    ? Array.from({ length: axisMax + 1 }, (_, index) => index)
    : Array.from({ length: 5 }, (_, index) => (axisMax / 4) * index);
  const plot = { left: 52, right: 700, top: 30, bottom: 205 };
  const coordinates = data.map((item, index) => ({
    ...item,
    x: plot.left + (index / Math.max(data.length - 1, 1)) * (plot.right - plot.left),
    y: plot.bottom - (item.value / axisMax) * (plot.bottom - plot.top),
  }));
  const visibleLabelCount = Math.min(6, coordinates.length);
  const visibleLabelIndexes = new Set(Array.from({ length: visibleLabelCount }, (_, index) => (
    Math.round((index / Math.max(visibleLabelCount - 1, 1)) * (coordinates.length - 1))
  )));

  return <div className="px-4 pb-4 pt-2"><svg viewBox="0 0 720 250" className="h-auto min-h-56 w-full" role="img" aria-label="Interactive trend chart"><defs><linearGradient id="analytics-area" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7561df" stopOpacity=".38" /><stop offset="1" stopColor="#7561df" stopOpacity="0" /></linearGradient></defs>{tickValues.map((value) => { const y = plot.bottom - (value / axisMax) * (plot.bottom - plot.top); return <g key={value}><line x1={plot.left} x2={plot.right} y1={y} y2={y} stroke="rgba(125, 130, 129,.14)" strokeWidth="1" /><text x="38" y={y + 4} textAnchor="end" fill="#838585" fontSize="10">{format(value)}</text></g>; })}<path d={`M ${coordinates.map((point) => `${point.x} ${point.y}`).join(" L ")} L ${coordinates.at(-1)?.x} ${plot.bottom} L ${coordinates[0]?.x} ${plot.bottom} Z`} fill="url(#analytics-area)" /><polyline points={coordinates.map((point) => `${point.x},${point.y}`).join(" ")} fill="none" stroke="#8c72ef" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />{coordinates.map((point, index) => <g key={point.label} role="button" tabIndex={0} onClick={() => onPoint?.(point)} onKeyDown={(event) => { if (event.key === "Enter") onPoint?.(point); }} className="cursor-pointer outline-none"><circle cx={point.x} cy={point.y} r="5" fill="#0d0f0f" stroke="#a18cf6" strokeWidth="3"><title>{`${point.label}: ${format(point.value)}`}</title></circle>{visibleLabelIndexes.has(index) || point.value === dataMax ? <text x={point.x} y={point.y - 12} textAnchor="middle" fill="#e1e2e2" fontSize="11" fontWeight="600">{format(point.value)}</text> : null}{visibleLabelIndexes.has(index) ? <text x={point.x} y="235" textAnchor="middle" fill="#8a8d8d" fontSize="10">{point.label}</text> : null}</g>)}</svg></div>;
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
  return <Panel title="Leads Over Time" action={<label className="orion-glass-control flex h-7 items-center rounded-lg px-2"><select value={interval} onChange={(event) => setInterval(event.target.value as "Daily" | "Weekly")} className="bg-transparent text-[8px] outline-none" aria-label="Lead trend interval"><option>Daily</option><option>Weekly</option></select></label>}><LinePlot data={displayed} onPoint={onOpen} /></Panel>;
}

function Bars({ data, format = String, onPoint, color }: { data: Point[]; format?: (value: number) => string; onPoint?: (point: Point) => void; color?: string }) {
  if (!data.length) return <Empty message="No matching records for the active filters." />;
  const max = Math.max(...data.map((item) => item.value), 1);
  return <div className="flex h-60 items-end gap-3 p-5">{data.map((item, index) => <button key={item.label} type="button" onClick={() => onPoint?.(item)} title={`${item.label}: ${format(item.value)}`} className="group flex h-full min-w-0 flex-1 flex-col justify-end text-center"><span className="mb-2 truncate text-[9px] font-medium">{format(item.value)}</span><span className="mx-auto w-full max-w-14 rounded-t-md transition-opacity group-hover:opacity-80" style={{ height: `${Math.max((item.value / max) * 78, 3)}%`, backgroundColor: color ?? palette[index % palette.length] }} /><span className="mt-2 truncate text-[8px] text-muted-foreground">{item.label}</span></button>)}</div>;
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

  return <div className="grid min-w-0 md:grid-cols-[minmax(0,2fr)_minmax(230px,.9fr)]"><Bars data={data} onPoint={onPoint} /><div className="border-t border-border p-4 md:border-l md:border-t-0"><div className="mb-3 flex items-center justify-between"><span className="text-[10px] font-semibold">Lifecycle summary</span><span className="rounded-full bg-primary/10 px-2 py-1 text-[8px] text-primary">Live data</span></div><div className="grid grid-cols-2 gap-2">{metrics.map((metric) => <div key={metric.label} className="rounded-xl border border-border/70 bg-foreground/[.018] p-3"><span className="mb-2 block h-1 w-7 rounded-full" style={{ backgroundColor: metric.color }} /><b className="block text-base tabular-nums">{metric.value}</b><span className="mt-0.5 block text-[9px] font-medium">{metric.label}</span><small className="mt-1 block text-[7px] leading-relaxed text-muted-foreground">{metric.detail}</small></div>)}</div></div></div>;
}

function Donut({ data, onPoint }: { data: Point[]; onPoint?: (point: Point) => void }) {
  const total = data.reduce((sum, item) => sum + item.value, 0);
  if (!total) return <Empty message="No source data available." />;
  const segments = data.map((item, index) => ({ item, index, length: item.value / total * 100, offset: data.slice(0, index).reduce((sum, entry) => sum + entry.value / total * 100, 0) }));
  return <div className="grid min-h-56 min-w-0 grid-cols-[112px_minmax(0,1fr)] items-center gap-4 overflow-hidden p-4"><div className="relative mx-auto h-28 w-28"><svg viewBox="0 0 42 42" className="h-full w-full -rotate-90" aria-label={`Lead sources, ${total} total leads`}>{segments.map(({ item, index, length, offset }) => <circle key={item.label} cx="21" cy="21" r="15.9" fill="none" stroke={palette[index % palette.length]} strokeWidth="5" strokeDasharray={`${length} ${100 - length}`} strokeDashoffset={-offset} pathLength="100" className="cursor-pointer transition-opacity hover:opacity-75" onClick={() => onPoint?.(item)}><title>{`${item.label}: ${item.value} (${Math.round(length)}%)`}</title></circle>)}</svg><span className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center"><b className="text-xl leading-none">{total}</b><small className="mt-1 text-[8px] text-muted-foreground">Total</small></span></div><div className="min-w-0 space-y-2">{data.map((item, index) => <button key={item.label} onClick={() => onPoint?.(item)} title={`${item.label}: ${item.value} leads`} className="grid w-full min-w-0 grid-cols-[8px_minmax(0,1fr)_30px_18px] items-center gap-1.5 text-left text-[8px]"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: palette[index % palette.length] }} /><span className="truncate text-muted-foreground">{item.label}</span><b className="text-right tabular-nums">{Math.round(item.value / total * 100)}%</b><span className="text-right tabular-nums text-muted-foreground">{item.value}</span></button>)}</div></div>;
}

function Modal({ title, description, onClose, children }: { title: string; description: string; onClose: () => void; children: ReactNode }) {
  return <div className="fixed inset-0 z-[70] grid place-items-center p-4" role="dialog" aria-modal="true"><button aria-label="Close dialog" onClick={onClose} className="absolute inset-0 bg-black/75 backdrop-blur-sm" /><section className="orion-panel relative z-10 w-full max-w-lg p-5 shadow-2xl"><header className="flex items-start justify-between"><span><h2 className="text-base font-semibold">{title}</h2><p className="mt-1 text-[11px] text-muted-foreground">{description}</p></span><button onClick={onClose} className="rounded-lg p-2 text-muted-foreground hover:bg-foreground/5"><X className="h-4 w-4" /></button></header>{children}</section></div>;
}

export function AnalyticsWorkspace() {
  const router = useRouter();
  const [tab, setTab] = useState<AnalyticsTab>("Overview");
  const [range, setRange] = useState<DateRange>("Last 30 days");
  const [comparison, setComparison] = useState<Comparison>("Previous period");
  const [filters, setFilters] = useState<FilterState>(defaultFilters);
  const [leadsData, setLeadsData] = useState<Lead[]>(mockLeads);
  const [dealsData, setDealsData] = useState<Deal[]>(mockDeals);
  const [companies, setCompanies] = useState<CompanyRecord[]>(mockCompanies);
  const [filterOpen, setFilterOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [dialog, setDialog] = useState<"save" | "schedule" | "customize" | "nova" | "goal" | null>(null);
  const [savedViews, setSavedViews] = useState<SavedView[]>([]);
  const [goals, setGoals] = useState<Goal[]>([{ id: "revenue", name: "Monthly revenue", target: 50000, metric: "Revenue" }]);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [novaQuestion, setNovaQuestion] = useState("");
  const [novaAnswer, setNovaAnswer] = useState("");
  const [teamSort, setTeamSort] = useState<"revenue" | "leads" | "won" | "winRate">("revenue");
  const [widgets, setWidgets] = useState({ trends: true, sources: true, funnel: true, team: true, insights: true, goals: true });

  useEffect(() => {
    const hydrate = () => {
      try {
        const storedCompanies = JSON.parse(localStorage.getItem(companyStorageKey) ?? "null");
        const storedLeads = JSON.parse(localStorage.getItem("orion-crm-leads") ?? "null");
        const storedDeals = JSON.parse(localStorage.getItem("orion-crm-deals") ?? "null");
        const storedViews = JSON.parse(localStorage.getItem("orion-analytics-views") ?? "[]");
        const storedGoals = JSON.parse(localStorage.getItem("orion-analytics-goals") ?? "null");
        if (Array.isArray(storedCompanies)) setCompanies(storedCompanies);
        if (Array.isArray(storedLeads)) setLeadsData(storedLeads);
        if (Array.isArray(storedDeals)) setDealsData(storedDeals);
        if (Array.isArray(storedViews)) setSavedViews(storedViews);
        if (Array.isArray(storedGoals)) setGoals(storedGoals);
      } catch { /* Keep the valid shared seed data if storage is malformed. */ }
      setUpdatedAt(new Date());
    };
    hydrate();
    window.addEventListener("storage", hydrate);
    window.addEventListener("focus", hydrate);
    const interval = window.setInterval(hydrate, 10_000);
    return () => { window.removeEventListener("storage", hydrate); window.removeEventListener("focus", hydrate); window.clearInterval(interval); };
  }, []);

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
    const deals = dealsData.filter((deal) => matchesCommon(deal.owner, deal.company) && (filters.stage === "All stages" || deal.stage === filters.stage));
    const closedDeals = deals.filter((deal) => deal.stage === "closed-won" && inBounds(deal.closeDate, bounds));
    const priorClosedDeals = previous ? deals.filter((deal) => deal.stage === "closed-won" && inBounds(deal.closeDate, previous)) : [];
    const openDeals = deals.filter((deal) => deal.stage !== "closed-won");
    const converted = leads.filter((lead) => lead.status === "converted");
    const revenue = closedDeals.reduce((sum, deal) => sum + deal.value, 0);
    const priorRevenue = priorClosedDeals.reduce((sum, deal) => sum + deal.value, 0);
    const winRate = deals.length ? closedDeals.length / deals.length * 100 : 0;
    const sourceData = group(leads, (lead) => lead.source);
    const leadStatus = group(leads, (lead) => lead.status[0].toUpperCase() + lead.status.slice(1));
    const dealStages = dealStageOrder.map((stage) => ({ label: dealStageMeta[stage].label, value: deals.filter((deal) => deal.stage === stage).length, id: stage }));
    const leadTrend = group(leads, (lead) => new Date(lead.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })).sort((a, b) => Date.parse(`${a.label}, ${new Date().getFullYear()}`) - Date.parse(`${b.label}, ${new Date().getFullYear()}`));
    const revenueTrend = group(closedDeals, (deal) => new Date(deal.closeDate).toLocaleDateString("en-US", { month: "short", day: "numeric" }), (deal) => deal.value).sort((a, b) => a.label.localeCompare(b.label));
    const owners = [...new Set([...leads.map((lead) => lead.owner), ...deals.map((deal) => deal.owner)])];
    const team = owners.map((owner) => { const ownerLeads = leads.filter((lead) => lead.owner === owner); const ownerDeals = deals.filter((deal) => deal.owner === owner); const won = ownerDeals.filter((deal) => deal.stage === "closed-won"); const ownerRevenue = won.reduce((sum, deal) => sum + deal.value, 0); return { owner, leads: ownerLeads.length, converted: ownerLeads.filter((lead) => lead.status === "converted").length, deals: ownerDeals.length, won: won.length, revenue: ownerRevenue, winRate: ownerDeals.length ? won.length / ownerDeals.length * 100 : 0 }; }).sort((a, b) => b[teamSort] - a[teamSort]);
    const activities = [
      { label: "Calls", value: initialCalendarEvents.filter((event) => event.kind === "call").length },
      { label: "Meetings", value: initialCalendarEvents.filter((event) => event.kind === "meeting").length },
      { label: "Tasks completed", value: workspaceTasks.filter((task) => task.status === "completed").length },
      { label: "Notes", value: companies.reduce((sum, company) => sum + company.notes.length, 0) },
    ];
    const campaigns = sourceData.map((source) => { const sourceLeads = leads.filter((lead) => lead.source === source.label); const sourceCompanies = new Set(sourceLeads.map((lead) => lead.company)); const sourceDeals = closedDeals.filter((deal) => sourceCompanies.has(deal.company)); return { name: source.label, leads: sourceLeads.length, converted: sourceLeads.filter((lead) => lead.status === "converted").length, revenue: sourceDeals.reduce((sum, deal) => sum + deal.value, 0), rate: sourceLeads.length ? sourceLeads.filter((lead) => lead.status === "converted").length / sourceLeads.length * 100 : 0 }; });
    return { bounds, previous, leads, priorLeads, deals, closedDeals, priorClosedDeals, openDeals, converted, revenue, priorRevenue, winRate, sourceData, leadStatus, dealStages, leadTrend, revenueTrend, team, activities, campaigns, pipeline: openDeals.reduce((sum, deal) => sum + deal.value, 0), weightedPipeline: openDeals.reduce((sum, deal) => sum + deal.value * dealStageMeta[deal.stage].probability, 0), avgDeal: closedDeals.length ? revenue / closedDeals.length : 0 };
  }, [companies, comparison, dealsData, filters, leadsData, range, teamSort]);

  const kpis = useMemo(() => {
    const previousLeadCount = analytics.priorLeads.length;
    const priorWon = analytics.priorClosedDeals.length;
    const entries = [
      { label: "Total Leads", value: String(analytics.leads.length), previous: previousLeadCount, current: analytics.leads.length, icon: UsersRound, color: "#8c72ef", href: "/leads" },
      { label: "Converted Leads", value: String(analytics.converted.length), previous: analytics.priorLeads.filter((lead) => lead.status === "converted").length, current: analytics.converted.length, icon: CheckCircle2, color: "#bf6220", href: "/leads?status=converted" },
      { label: "Open Deals", value: String(analytics.openDeals.length), previous: analytics.openDeals.length, current: analytics.openDeals.length, icon: Target, color: "#2f86e8", href: "/deals" },
      { label: "Won Deals", value: String(analytics.closedDeals.length), previous: priorWon, current: analytics.closedDeals.length, icon: Trophy, color: "#bf6220", href: "/deals?stage=closed-won" },
      { label: "Revenue", value: money(analytics.revenue, true), previous: analytics.priorRevenue, current: analytics.revenue, icon: CircleDollarSign, color: "#f0a51b", href: "/deals?stage=closed-won" },
      { label: "Avg. Deal Value", value: money(analytics.avgDeal, true), previous: 0, current: analytics.avgDeal, icon: BarChart3, color: "#ed6577", href: "/deals?stage=closed-won" },
      { label: "Win Rate", value: `${analytics.winRate.toFixed(1)}%`, previous: 0, current: analytics.winRate, icon: TrendingUp, color: "#2f86e8", href: "/deals" },
      { label: "Sales Cycle", value: "—", previous: 0, current: 0, icon: Clock3, color: "#8c72ef", href: "/deals" },
    ];
    return entries.map((entry) => ({ ...entry, change: comparison === "No comparison" ? null : percentChange(entry.current, entry.previous) }));
  }, [analytics, comparison]);

  const insights = useMemo(() => {
    const items: string[] = [];
    const leadDelta = percentChange(analytics.leads.length, analytics.priorLeads.length);
    const revenueDelta = percentChange(analytics.revenue, analytics.priorRevenue);
    if (comparison !== "No comparison") items.push(`Lead volume is ${Math.abs(leadDelta).toFixed(1)}% ${leadDelta >= 0 ? "higher" : "lower"} than the comparison period.`);
    if (analytics.revenue || analytics.priorRevenue) items.push(`Revenue is ${Math.abs(revenueDelta).toFixed(1)}% ${revenueDelta >= 0 ? "higher" : "lower"} than the comparison period.`);
    const bestSource = analytics.campaigns.toSorted((a, b) => b.rate - a.rate)[0];
    if (bestSource) items.push(`${bestSource.name} currently has the highest lead conversion rate at ${bestSource.rate.toFixed(1)}%.`);
    const leader = analytics.team[0];
    if (leader) items.push(`${leader.owner} leads revenue contribution with ${money(leader.revenue)} in won business.`);
    if (!items.length) items.push("There is not enough comparison data to generate a trend insight for these filters.");
    return items;
  }, [analytics, comparison]);

  const activeFilterCount = Object.entries(filters).filter(([key, value]) => value !== defaultFilters[key as keyof FilterState]).length;
  const applyView = (view: SavedView) => { setTab(view.tab); setRange(view.range); setComparison(view.comparison); setFilters(view.filters); toast.success(`${view.name} opened`); };
  const saveViews = (next: SavedView[]) => { setSavedViews(next); localStorage.setItem("orion-analytics-views", JSON.stringify(next)); };
  const saveGoals = (next: Goal[]) => { setGoals(next); localStorage.setItem("orion-analytics-goals", JSON.stringify(next)); };
  const drillLead = (point: Point) => router.push(`/leads?source=${encodeURIComponent(point.label)}`);
  const drillDeal = (point: Point) => router.push(`/deals?stage=${point.id ?? "all"}`);
  const exportCsv = () => { const rows = [["Metric", "Value"], ...kpis.map((item) => [item.label, item.value]), [], ["Owner", "Leads", "Deals", "Won", "Revenue"], ...analytics.team.map((item) => [item.owner, item.leads, item.deals, item.won, item.revenue])]; const csv = rows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(",")).join("\n"); const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); link.download = `orion-analytics-${new Date().toISOString().slice(0, 10)}.csv`; link.click(); URL.revokeObjectURL(link.href); toast.success("Filtered analytics exported"); setExportOpen(false); };
  const askNova = (event: FormEvent) => { event.preventDefault(); const question = novaQuestion.toLowerCase(); let answer = `Across the active filters, ORION has ${analytics.leads.length} leads, ${analytics.openDeals.length} open deals, and ${money(analytics.revenue)} in won revenue.`; if (question.includes("source")) { const best = analytics.campaigns.toSorted((a, b) => b.rate - a.rate)[0]; answer = best ? `${best.name} is the strongest source, converting ${best.rate.toFixed(1)}% of ${best.leads} attributed leads.` : "There is no source data for the active filters."; } else if (question.includes("rep") || question.includes("team") || question.includes("perform")) { const best = analytics.team[0]; answer = best ? `${best.owner} ranks first by revenue with ${money(best.revenue)}, ${best.won} won deals, and a ${best.winRate.toFixed(1)}% win rate.` : "There is no team performance data for the active filters."; } else if (question.includes("forecast")) answer = `Based on the current won-deal average, the directional next-period estimate is ${money(analytics.revenue + analytics.weightedPipeline * .25)}. This is a forecast, not confirmed revenue.`; else if (question.includes("risk")) answer = `${analytics.openDeals.filter((deal) => Date.parse(deal.closeDate) < Date.now()).length} open deals have passed their expected close date and should be reviewed.`; setNovaAnswer(answer); };

  const renderPrimary = () => {
    if (tab === "Leads") return <><Panel title="Leads over time" subtitle={`${analytics.leads.length} records match the current filters`} className="xl:col-span-2"><LinePlot data={analytics.leadTrend} onPoint={() => router.push("/leads")} /></Panel><Panel title="Leads by source"><Donut data={analytics.sourceData} onPoint={drillLead} /></Panel><Panel title="Lead lifecycle distribution" subtitle="Status volume and progression across the filtered lead pipeline" className="xl:col-span-3"><LeadLifecycle data={analytics.leadStatus} onPoint={(point) => router.push(`/leads?status=${point.label.toLowerCase()}`)} /></Panel></>;
    if (tab === "Deals" || tab === "Pipeline") return <><Panel title={tab === "Pipeline" ? "Pipeline by stage" : "Deals by stage"} subtitle={`${money(analytics.pipeline)} open pipeline`} className="xl:col-span-2"><Bars data={analytics.dealStages} onPoint={drillDeal} /></Panel><Panel title="Pipeline health"><div className="grid grid-cols-2 gap-3 p-5">{[["Pipeline value", money(analytics.pipeline)], ["Weighted", money(analytics.weightedPipeline)], ["Average deal", money(analytics.deals.length ? analytics.deals.reduce((sum, deal) => sum + deal.value, 0) / analytics.deals.length : 0)], ["Past close date", String(analytics.openDeals.filter((deal) => Date.parse(deal.closeDate) < Date.now()).length)]].map(([label, value]) => <button key={label} onClick={() => router.push("/deals")} className="rounded-xl border border-border p-4 text-left hover:border-primary/30"><b className="block text-lg">{value}</b><span className="text-[9px] text-muted-foreground">{label}</span></button>)}</div></Panel><Funnel deals={analytics.deals} leadCount={analytics.leads.length} onDrill={drillDeal} /></>;
    if (tab === "Revenue") return <><Panel title="Revenue over time" subtitle="Won deal value in the selected period" className="xl:col-span-2"><Bars data={analytics.revenueTrend} format={(value) => money(value, true)} onPoint={() => router.push("/deals?stage=closed-won")} /></Panel><Panel title="Revenue by owner"><Bars data={analytics.team.map((item) => ({ label: item.owner.split(" ")[0], value: item.revenue }))} format={(value) => money(value, true)} /></Panel><Panel title="Forecast" subtitle="Directional estimate based on weighted open pipeline"><div className="p-5"><div className="rounded-xl border border-primary/20 bg-primary/5 p-4"><span className="text-[9px] uppercase tracking-wider text-primary">Forecast · not confirmed</span><b className="mt-2 block text-3xl">{money(analytics.revenue + analytics.weightedPipeline * .25)}</b><p className="mt-2 text-[10px] text-muted-foreground">Current revenue plus 25% of weighted pipeline. Confidence improves as deal data is completed.</p></div></div></Panel></>;
    if (tab === "Activities") return <><Panel title="Activity overview" className="xl:col-span-2"><Bars data={analytics.activities} onPoint={(point) => point.label.includes("Tasks") ? router.push("/tasks") : router.push("/calendar")} /></Panel><Panel title="Activity and revenue"><div className="space-y-3 p-5">{analytics.activities.map((item) => <div key={item.label} className="flex items-center gap-3"><span className="grid h-8 w-8 place-items-center rounded-lg bg-primary/10 text-primary"><Activity className="h-4 w-4" /></span><span className="flex-1 text-[10px]">{item.label}</span><b>{item.value}</b></div>)}<p className="border-t border-border pt-3 text-[9px] text-muted-foreground">Revenue correlation requires historical activity attribution; current CRM records do not contain it.</p></div></Panel></>;
    if (tab === "Conversion") return <ConversionPanel leadCount={analytics.leads.length} qualified={analytics.leads.filter((lead) => ["qualified", "converted"].includes(lead.status)).length} proposal={analytics.deals.filter((deal) => ["proposal", "negotiation", "closed-won"].includes(deal.stage)).length} negotiation={analytics.deals.filter((deal) => ["negotiation", "closed-won"].includes(deal.stage)).length} won={analytics.closedDeals.length} />;
    if (tab === "Team") return <TeamTable rows={analytics.team} sort={teamSort} onSort={setTeamSort} onOwner={(owner) => { setFilters((current) => ({ ...current, owner })); setTab("Overview"); }} />;
    if (tab === "Campaigns") return <CampaignTable rows={analytics.campaigns} onOpen={(source) => router.push(`/leads?source=${encodeURIComponent(source)}`)} />;
    if (tab === "Custom Analytics") return <CustomBuilder onCreate={(dataset, metric, visualization) => { const view: SavedView = { id: crypto.randomUUID(), name: `${dataset} · ${metric} · ${visualization}`, tab: "Custom Analytics", range, comparison, filters }; saveViews([view, ...savedViews]); toast.success("Custom analytics view saved"); }} />;
    return <>{widgets.trends ? <Panel title="Leads over time" subtitle="Click a point to open the underlying records" className="xl:col-span-2"><LinePlot data={analytics.leadTrend} onPoint={() => router.push("/leads")} /></Panel> : null}{widgets.sources ? <Panel title="Leads by source" action={<button onClick={() => setTab("Leads")} className="text-[9px] text-primary">View report</button>}><Donut data={analytics.sourceData} onPoint={drillLead} /></Panel> : null}{widgets.funnel ? <Funnel deals={analytics.deals} leadCount={analytics.leads.length} onDrill={drillDeal} /> : null}<Panel title="Revenue over time" className="xl:col-span-2"><Bars data={analytics.revenueTrend} format={(value) => money(value, true)} onPoint={() => router.push("/deals?stage=closed-won")} /></Panel><Panel title="Deals by stage"><Bars data={analytics.dealStages} onPoint={drillDeal} /></Panel></>;
  };

  return <div className="space-y-3 pb-5">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><h1 className="text-lg font-semibold tracking-tight">Analytics</h1><p className="mt-0.5 text-[10px] text-muted-foreground">Track key metrics and gain detailed insights to grow your business.</p></div><div className="flex flex-wrap items-center gap-2"><label className="orion-glass-control flex h-9 items-center gap-2 rounded-lg px-3"><CalendarDays className="h-3.5 w-3.5 text-muted-foreground" /><select value={range} onChange={(event) => setRange(event.target.value as DateRange)} className="bg-transparent text-[10px] outline-none" aria-label="Date range">{dateRanges.map((item) => <option key={item}>{item}</option>)}</select></label><div className="relative"><button onClick={() => setFilterOpen(!filterOpen)} className="orion-glass-control flex h-9 items-center gap-2 rounded-lg px-3 text-[10px]"><Filter className="h-3.5 w-3.5" />Filters{activeFilterCount ? <span className="rounded-full bg-primary px-1.5 text-primary-foreground">{activeFilterCount}</span> : null}<ChevronDown className="h-3 w-3" /></button>{filterOpen ? <FilterMenu filters={filters} companies={companies} leads={leadsData} deals={dealsData} comparison={comparison} onComparison={setComparison} onChange={setFilters} onClose={() => setFilterOpen(false)} /> : null}</div><div className="relative ml-1"><button onClick={() => setExportOpen(!exportOpen)} className="orion-glass-control flex h-9 items-center gap-2 rounded-lg px-4 text-[10px]"><Download className="h-3.5 w-3.5" />Export<ChevronDown className="h-3 w-3" /></button>{exportOpen ? <div className="absolute right-0 top-11 z-40 w-44 rounded-xl border border-border bg-popover p-1.5 shadow-2xl"><button onClick={exportCsv} className="w-full rounded-lg px-3 py-2 text-left text-[10px] hover:bg-foreground/5">Export CSV</button><button onClick={() => { window.print(); setExportOpen(false); }} className="w-full rounded-lg px-3 py-2 text-left text-[10px] hover:bg-foreground/5">Print / PDF</button><div className="my-1 h-px bg-border" /><button onClick={() => { setExportOpen(false); setDialog("save"); }} className="w-full rounded-lg px-3 py-2 text-left text-[10px] hover:bg-foreground/5">Save current view</button><button onClick={() => { setExportOpen(false); setDialog("schedule"); }} className="w-full rounded-lg px-3 py-2 text-left text-[10px] hover:bg-foreground/5">Schedule report</button><button onClick={() => { setExportOpen(false); setDialog("customize"); }} className="w-full rounded-lg px-3 py-2 text-left text-[10px] hover:bg-foreground/5">Customize dashboard</button></div> : null}</div></div></header>

    {activeFilterCount ? <div className="flex flex-wrap items-center gap-2">{Object.entries(filters).filter(([key, value]) => value !== defaultFilters[key as keyof FilterState]).map(([key, value]) => <button key={key} onClick={() => setFilters((current) => ({ ...current, [key]: defaultFilters[key as keyof FilterState] }))} className="flex items-center gap-1 rounded-full border border-primary/20 bg-primary/5 px-2.5 py-1 text-[9px] text-primary">{key}: {value}<X className="h-3 w-3" /></button>)}<button onClick={() => setFilters(defaultFilters)} className="text-[9px] text-muted-foreground hover:text-foreground">Clear all</button></div> : null}

    <nav className="flex overflow-x-auto border-b border-border" aria-label="Analytics sections">{visibleTabs.map((item) => <button key={item.value} onClick={() => setTab(item.value)} className={cn("shrink-0 border-b-2 px-3 py-2.5 text-[10px] transition", tab === item.value ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>{item.label}</button>)}</nav>

    <section className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-6">{kpis.filter((item) => ["Total Leads", "Converted Leads", "Won Deals", "Revenue", "Avg. Deal Value", "Win Rate"].includes(item.label)).map((item, index) => { const Icon = item.icon; return <button key={item.label} onClick={() => router.push(item.href)} className="orion-panel orion-panel-hover min-w-0 p-3 text-left"><div className="flex items-center justify-between"><span className="grid h-7 w-7 place-items-center rounded-lg" style={{ backgroundColor: `${item.color}18`, color: item.color }}><Icon className="h-3.5 w-3.5" /></span>{item.change !== null ? <span className={cn("flex items-center text-[8px]", item.change >= 0 ? "text-success" : "text-destructive")}>{item.change >= 0 ? <ArrowUp className="h-2.5 w-2.5" /> : <ArrowDown className="h-2.5 w-2.5" />}{Math.abs(item.change).toFixed(1)}%</span> : null}</div><div className="mt-2 flex items-end justify-between gap-2"><span className="min-w-0"><span className="block truncate text-[8px] text-muted-foreground">{item.label}</span><b className="mt-1 block truncate text-lg">{item.value}</b><small className="mt-1 block truncate text-[7px] text-muted-foreground">vs {comparison.toLowerCase()}</small></span><Sparkline values={[0, index + 1, Math.max(item.current / 2, 1), item.current]} color={item.color} /></div></button>; })}</section>

    {tab === "Overview" ? <AnalyticsOverview analytics={analytics} insights={insights} onLead={drillLead} onDeal={drillDeal} onAllLeads={() => router.push("/leads")} onWonDeals={() => router.push("/deals?stage=closed-won")} onOwner={(owner) => { setFilters((current) => ({ ...current, owner })); setTab("Team"); }} onActivities={() => setTab("Activities")} onCampaign={(source) => router.push(`/leads?source=${encodeURIComponent(source)}`)} /> : <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_270px]"><main className="grid min-w-0 auto-rows-max gap-3 md:grid-cols-2 xl:grid-cols-3">{renderPrimary()}</main><aside className="space-y-3">{widgets.insights ? <Panel title="Real-time insights" action={<Sparkles className="h-4 w-4 text-primary" />}><div className="space-y-2 p-3">{insights.map((insight, index) => <div key={insight} className="flex gap-2 rounded-lg border border-border/60 p-2.5"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-primary/10 text-[9px] text-primary">{index + 1}</span><p className="text-[9px] leading-relaxed text-muted-foreground">{insight}</p></div>)}</div></Panel> : null}<Panel title="Top team performance" action={<button onClick={() => setTab("Team")} className="text-[9px] text-primary">View all</button>}><div className="space-y-1 p-3">{analytics.team.slice(0, 5).map((item, index) => <button key={item.owner} onClick={() => { setFilters((current) => ({ ...current, owner: item.owner })); setTab("Team"); }} className="flex w-full items-center gap-2 rounded-lg p-2 text-left hover:bg-foreground/[.035]"><span className="grid h-6 w-6 place-items-center rounded-full bg-primary/10 text-[8px] text-primary">{index + 1}</span><span className="min-w-0 flex-1"><b className="block truncate text-[9px]">{item.owner}</b><span className="text-[8px] text-muted-foreground">{item.won} won · {item.winRate.toFixed(1)}%</span></span><b className="text-[9px] text-success">{money(item.revenue, true)}</b></button>)}</div></Panel>{widgets.goals ? <Panel title="Goals & targets" action={<button onClick={() => setDialog("goal")} aria-label="Create goal" className="text-primary"><Plus className="h-4 w-4" /></button>}><div className="space-y-3 p-3">{goals.map((goal) => { const current = goal.metric === "Revenue" ? analytics.revenue : goal.metric === "Leads" ? analytics.leads.length : goal.metric === "Won deals" ? analytics.closedDeals.length : analytics.activities.reduce((sum, item) => sum + item.value, 0); const progress = Math.min(current / goal.target * 100, 100); return <div key={goal.id} className="rounded-lg border border-border p-3"><div className="flex items-center justify-between"><span><b className="block text-[9px]">{goal.name}</b><span className="text-[8px] text-muted-foreground">{goal.metric}: {goal.metric === "Revenue" ? money(current) : current} / {goal.metric === "Revenue" ? money(goal.target) : goal.target}</span></span><button onClick={() => saveGoals(goals.filter((item) => item.id !== goal.id))} className="text-muted-foreground hover:text-destructive"><X className="h-3 w-3" /></button></div><div className="mt-2 h-1.5 rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: `${progress}%` }} /></div></div>; })}</div></Panel> : null}<Panel title="Analytics controls"><div className="grid grid-cols-2 gap-2 p-3"><button onClick={() => setDialog("nova")} className="orion-glass-control flex h-9 items-center justify-center gap-2 rounded-lg text-[9px]"><BrainCircuit className="h-3.5 w-3.5 text-primary" />Ask Nova</button><button onClick={() => setDialog("schedule")} className="orion-glass-control flex h-9 items-center justify-center gap-2 rounded-lg text-[9px]"><CalendarDays className="h-3.5 w-3.5 text-warning" />Schedule</button></div><div className="border-t border-border px-3 py-2 text-[8px] text-muted-foreground"><span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-success" />Data updated {updatedAt ? updatedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "loading…"}</span></div></Panel>{savedViews.length ? <Panel title="Saved views"><div className="space-y-1 p-2">{savedViews.slice(0, 4).map((view) => <div key={view.id} className="flex items-center gap-1"><button onClick={() => applyView(view)} className="min-w-0 flex-1 truncate rounded-lg px-2 py-2 text-left text-[9px] hover:bg-foreground/5"><Eye className="mr-2 inline h-3 w-3 text-primary" />{view.name}</button><button onClick={() => saveViews(savedViews.filter((item) => item.id !== view.id))} className="p-2 text-muted-foreground hover:text-destructive"><X className="h-3 w-3" /></button></div>)}</div></Panel> : null}</aside></div>}

    <footer className="orion-panel flex flex-wrap items-center justify-between gap-3 p-3"><span className="flex items-center gap-2 text-[9px] text-muted-foreground"><RefreshCw className="h-3.5 w-3.5 text-primary" />Metrics recalculate from {leadsData.length} leads, {dealsData.length} deals, {companies.length} companies, {workspaceTasks.length} tasks, and {initialCalendarEvents.length} calendar activities.</span><div className="flex gap-2"><button onClick={() => setDialog("nova")} className="orion-glass-control flex h-8 items-center gap-2 rounded-lg px-3 text-[9px]"><BrainCircuit className="h-3.5 w-3.5" />Ask Nova</button><button onClick={() => setDialog("customize")} className="orion-add-widget flex h-8 items-center gap-2 rounded-lg px-3 text-[9px] font-semibold"><Plus className="h-3.5 w-3.5" />Customize</button></div></footer>

    {dialog === "save" ? <SaveViewModal onClose={() => setDialog(null)} onSave={(name) => { saveViews([{ id: crypto.randomUUID(), name, tab, range, comparison, filters }, ...savedViews]); setDialog(null); toast.success("Analytics view saved"); }} /> : null}
    {dialog === "schedule" ? <ScheduleModal onClose={() => setDialog(null)} onSave={(summary) => { localStorage.setItem("orion-analytics-schedule", JSON.stringify({ summary, createdAt: new Date().toISOString(), filters, range })); setDialog(null); toast.success("Analytics delivery scheduled"); }} /> : null}
    {dialog === "goal" ? <GoalModal onClose={() => setDialog(null)} onSave={(goal) => { saveGoals([goal, ...goals]); setDialog(null); toast.success("Goal created"); }} /> : null}
    {dialog === "customize" ? <Modal title="Customize analytics" description="Choose which widgets appear in the overview." onClose={() => setDialog(null)}><div className="mt-5 grid grid-cols-2 gap-2">{Object.entries(widgets).map(([key, enabled]) => <button key={key} onClick={() => setWidgets((current) => ({ ...current, [key]: !enabled }))} className={cn("flex items-center justify-between rounded-xl border p-3 text-[10px] capitalize", enabled ? "border-primary/30 bg-primary/5 text-primary" : "border-border text-muted-foreground")}>{key}<span className={cn("h-2 w-2 rounded-full", enabled ? "bg-primary" : "bg-muted")} /></button>)}</div><button onClick={() => { localStorage.setItem("orion-analytics-widgets", JSON.stringify(widgets)); setDialog(null); toast.success("Dashboard layout saved"); }} className="orion-add-widget mt-5 h-9 w-full rounded-lg text-[10px] font-semibold">Save layout</button></Modal> : null}
    {dialog === "nova" ? <Modal title="Ask Nova" description="Nova answers from the current filtered CRM dataset." onClose={() => setDialog(null)}><form onSubmit={askNova} className="mt-5"><label className="orion-glass-control flex h-11 items-center rounded-xl px-3"><input autoFocus value={novaQuestion} onChange={(event) => setNovaQuestion(event.target.value)} placeholder="Which lead source converts best?" className="min-w-0 flex-1 bg-transparent text-xs outline-none" /><button className="text-primary" aria-label="Analyze"><Send className="h-4 w-4" /></button></label>{novaAnswer ? <div className="mt-3 rounded-xl border border-primary/20 bg-primary/5 p-4"><div className="flex items-center gap-2 text-[10px] font-semibold text-primary"><Sparkles className="h-4 w-4" />Nova analysis</div><p className="mt-2 text-[11px] leading-relaxed text-muted-foreground">{novaAnswer}</p></div> : null}</form></Modal> : null}
  </div>;
}

type OverviewAnalytics = {
  leadTrend: Point[];
  sourceData: Point[];
  revenueTrend: Point[];
  dealStages: Point[];
  deals: Deal[];
  leads: Lead[];
  team: TeamRow[];
  activities: Point[];
  campaigns: Array<{ name: string; leads: number; converted: number; revenue: number; rate: number }>;
};

function AnalyticsOverview({ analytics, insights, onLead, onDeal, onAllLeads, onWonDeals, onOwner, onActivities, onCampaign }: {
  analytics: OverviewAnalytics;
  insights: string[];
  onLead: (point: Point) => void;
  onDeal: (point: Point) => void;
  onAllLeads: () => void;
  onWonDeals: () => void;
  onOwner: (owner: string) => void;
  onActivities: () => void;
  onCampaign: (source: string) => void;
}) {
  const totalDealValue = analytics.deals.reduce((sum, deal) => sum + deal.value, 0);
  const wonCount = analytics.deals.filter((deal) => deal.stage === "closed-won").length;
  return <div className="grid min-w-0 items-stretch gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1.15fr)_minmax(0,1.15fr)_minmax(300px,.9fr)]">
    <LeadTrendPanel data={analytics.leadTrend} onOpen={onAllLeads} />
    <Panel title="Leads by Source" action={<button onClick={onAllLeads} className="text-[9px] text-primary">View full report</button>}><Donut data={analytics.sourceData} onPoint={onLead} /></Panel>
    <Funnel deals={analytics.deals} leadCount={analytics.leads.length} onDrill={onDeal} />

    <Panel title="Revenue Over Time" action={<button onClick={onWonDeals} className="text-[9px] text-primary">Monthly</button>}><Bars data={analytics.revenueTrend} format={(value) => money(value, true)} onPoint={onWonDeals} color="#6650d8" /></Panel>
    <Panel title="Deals by Stage" action={<button onClick={() => onDeal({ label: "All", value: analytics.deals.length, id: "all" })} className="text-[9px] text-primary">View full report</button>}><div className="p-3"><div className="grid grid-cols-[1fr_42px_70px_55px] gap-2 border-b border-border pb-2 text-[7px] text-muted-foreground"><span>Stage</span><span>Deals</span><span>Value</span><span>Conversion</span></div>{analytics.dealStages.map((stage, index) => { const value = analytics.deals.filter((deal) => deal.stage === stage.id).reduce((sum, deal) => sum + deal.value, 0); return <button key={stage.label} onClick={() => onDeal(stage)} className="grid w-full grid-cols-[1fr_42px_70px_55px] gap-2 border-b border-border/50 py-2 text-left text-[8px] hover:bg-foreground/[.025]"><span className="flex min-w-0 items-center gap-2"><i className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: palette[index % palette.length] }} /><span className="truncate">{stage.label}</span></span><span>{stage.value}</span><span>{money(value, true)}</span><span>{totalDealValue ? (value / totalDealValue * 100).toFixed(1) : "0.0"}%</span></button>; })}<div className="mt-2 flex justify-between text-[8px] text-muted-foreground"><span>{analytics.deals.length} total deals</span><span>{wonCount} won</span></div></div></Panel>
    <Panel title="Leads by Owner" action={<button onClick={onAllLeads} className="text-[9px] text-primary">View full report</button>}><div className="flex min-h-60 flex-col p-3"><div className="grid grid-cols-[1fr_38px_38px_66px] gap-2 border-b border-border pb-2 text-[7px] text-muted-foreground"><span>Owner</span><span>Leads</span><span>Won</span><span>Conversion</span></div>{analytics.team.slice(0, 5).map((item) => <button key={item.owner} onClick={() => onOwner(item.owner)} className="grid w-full grid-cols-[1fr_38px_38px_66px] items-center gap-2 border-b border-border/50 py-2.5 text-left text-[8px] hover:bg-foreground/[.025]"><span className="flex min-w-0 items-center gap-2"><i className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/10 not-italic text-[7px] text-primary">{item.owner.split(" ").map((part) => part[0]).join("")}</i><b className="truncate">{item.owner}</b></span><span>{item.leads}</span><span>{item.won}</span><span className="flex items-center gap-1"><b>{item.winRate.toFixed(1)}%</b><i className="h-1 flex-1 rounded-full bg-muted"><span className="block h-full rounded-full bg-[#8c72ef]" style={{ width: `${item.winRate}%` }} /></i></span></button>)}<div className="mt-auto flex items-center justify-between border-t border-border pt-3 text-[8px] text-muted-foreground"><span>{analytics.team.length} active owners</span><b className="text-foreground">{analytics.leads.length} assigned leads</b></div></div></Panel>

    <Panel title="Insights" className="md:col-span-2 xl:col-span-2"><div className="grid gap-3 p-4 md:grid-cols-3">{insights.slice(0, 3).map((insight, index) => <div key={insight} className="flex items-center gap-3 border-border md:border-r md:pr-4 md:last:border-0"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"><Sparkles className="h-4 w-4" /></span><p className="text-[8px] leading-relaxed text-muted-foreground">{insight}<button onClick={index === 0 ? onAllLeads : onWonDeals} className="ml-1 text-primary">View</button></p></div>)}</div></Panel>
    <Panel title="Activity Overview" action={<button onClick={onActivities} className="text-[9px] text-primary">View full report</button>}><div className="grid grid-cols-2 gap-2 p-3">{analytics.activities.map((item, index) => <button key={item.label} onClick={onActivities} className="flex min-w-0 items-center gap-2 rounded-lg border border-border/60 p-2 text-left hover:border-primary/25"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg" style={{ color: palette[index % palette.length], backgroundColor: `${palette[index % palette.length]}16` }}><Activity className="h-3.5 w-3.5" /></span><span className="min-w-0"><b className="block text-[11px]">{item.value}</b><small className="block truncate text-[7px] text-muted-foreground">{item.label}</small></span></button>)}</div></Panel>

    <Panel title="Top Campaign Performance" className="md:col-span-2 xl:col-span-3" action={<button onClick={() => analytics.campaigns[0] && onCampaign(analytics.campaigns[0].name)} className="text-[9px] text-primary">View full report</button>}>{analytics.campaigns.length ? <div className="grid gap-2 p-3 md:grid-cols-3">{analytics.campaigns.slice(0, 3).map((campaign, index) => <button key={campaign.name} onClick={() => onCampaign(campaign.name)} className="rounded-xl border border-border/70 p-3 text-left hover:border-primary/25 hover:bg-foreground/[.02]"><div className="flex items-center justify-between gap-2"><span className="flex min-w-0 items-center gap-2"><i className="grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-primary/10 not-italic text-[8px] text-primary">{index + 1}</i><b className="truncate text-[9px]">{campaign.name} acquisition</b></span><span className="rounded-full bg-success/10 px-2 py-1 text-[7px] text-success">Active</span></div><div className="mt-3 grid grid-cols-4 divide-x divide-border text-center"><span><small className="block text-[7px] text-muted-foreground">Leads</small><b className="text-[9px]">{campaign.leads}</b></span><span><small className="block text-[7px] text-muted-foreground">Converted</small><b className="text-[9px]">{campaign.converted}</b></span><span><small className="block text-[7px] text-muted-foreground">Revenue</small><b className="text-[9px]">{money(campaign.revenue, true)}</b></span><span><small className="block text-[7px] text-muted-foreground">Conversion</small><b className="text-[9px]">{campaign.rate.toFixed(1)}%</b></span></div></button>)}</div> : <Empty message="No attributed campaign data." />}</Panel>
  </div>;
}

function Funnel({ deals, leadCount, onDrill }: { deals: Deal[]; leadCount: number; onDrill: (point: Point) => void }) {
  const rows = [{ label: "Leads", value: leadCount, id: "all" }, { label: "Qualified", value: deals.filter((deal) => ["qualification", "proposal", "negotiation", "closed-won"].includes(deal.stage)).length, id: "qualification" }, { label: "Proposal", value: deals.filter((deal) => ["proposal", "negotiation", "closed-won"].includes(deal.stage)).length, id: "proposal" }, { label: "Negotiation", value: deals.filter((deal) => ["negotiation", "closed-won"].includes(deal.stage)).length, id: "negotiation" }, { label: "Won", value: deals.filter((deal) => deal.stage === "closed-won").length, id: "closed-won" }];
  const funnelColors = ["#6546dc", "#2583df", "#aa5416", "#f0a51b", "#ef4d55"];
  const maximum = Math.max(rows[0].value, ...rows.map((row) => row.value), 1);
  const visualWidth = (value: number) => 30 + (value / maximum) * 70;

  return <Panel title="Sales Funnel" action={<button onClick={() => onDrill(rows[0])} className="text-[9px] text-primary">View full report</button>}><div className="space-y-1.5 p-4">{rows.map((row, index) => {
    const currentWidth = visualWidth(row.value);
    const nextWidth = index < rows.length - 1 ? visualWidth(rows[index + 1].value) : Math.max(currentWidth * .68, 20);
    const totalRate = leadCount ? row.value / leadCount * 100 : 0;
    const previousValue = index ? rows[index - 1].value : row.value;
    const stageRate = previousValue ? row.value / previousValue * 100 : 0;
    return <button key={row.label} onClick={() => onDrill(row)} title={`${row.label}: ${row.value} · ${Math.round(totalRate)}% of total leads`} aria-label={`Open ${row.label} records`} className="group grid w-full grid-cols-[minmax(150px,1.25fr)_minmax(125px,.9fr)] items-center gap-4 text-left"><span className="relative block h-9"><span className="absolute inset-0 rounded-sm transition-opacity group-hover:opacity-80" style={{ backgroundColor: funnelColors[index], clipPath: `polygon(${(100 - currentWidth) / 2}% 0, ${100 - (100 - currentWidth) / 2}% 0, ${100 - (100 - nextWidth) / 2}% 100%, ${(100 - nextWidth) / 2}% 100%)` }} /></span><span className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-[8px]"><span className="truncate text-muted-foreground">{index === 0 ? "Total Leads" : row.label}</span><span className="whitespace-nowrap"><b className="tabular-nums">{row.value}</b><small className="ml-1 tabular-nums text-muted-foreground">({Math.round(totalRate)}%)</small></span></span><span className="sr-only">{index ? `${Math.round(stageRate)}% advanced from the previous stage` : "All filtered leads"}</span></button>;
  })}<div className="grid grid-cols-[minmax(150px,1.25fr)_minmax(125px,.9fr)] gap-4 pt-1"><span className="text-center text-[7px] text-muted-foreground">Segment width reflects record volume</span><span className="text-right text-[7px] text-muted-foreground">% of total leads</span></div></div></Panel>;
}

function ConversionPanel({ leadCount, qualified, proposal, negotiation, won }: { leadCount: number; qualified: number; proposal: number; negotiation: number; won: number }) {
  const steps = [{ label: "Lead → Qualified", from: leadCount, to: qualified }, { label: "Qualified → Proposal", from: qualified, to: proposal }, { label: "Proposal → Negotiation", from: proposal, to: negotiation }, { label: "Negotiation → Won", from: negotiation, to: won }];
  return <Panel title="Conversion journey" subtitle="Stage progression calculated from current records" className="md:col-span-2 xl:col-span-3"><div className="grid gap-3 p-5 sm:grid-cols-2 xl:grid-cols-4">{steps.map((step) => { const conversion = step.from ? step.to / step.from * 100 : 0; return <div key={step.label} className="rounded-xl border border-border p-4"><span className="text-[9px] text-muted-foreground">{step.label}</span><b className="mt-3 block text-2xl">{conversion.toFixed(1)}%</b><div className="mt-3 h-1.5 rounded-full bg-muted"><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(conversion, 100)}%` }} /></div><span className="mt-2 block text-[8px] text-muted-foreground">{step.to} converted · {(100 - Math.min(conversion, 100)).toFixed(1)}% drop-off</span></div>; })}</div></Panel>;
}

type TeamRow = { owner: string; leads: number; converted: number; deals: number; won: number; revenue: number; winRate: number };
function TeamTable({ rows, sort, onSort, onOwner }: { rows: TeamRow[]; sort: "revenue" | "leads" | "won" | "winRate"; onSort: (sort: "revenue" | "leads" | "won" | "winRate") => void; onOwner: (owner: string) => void }) {
  return <Panel title="Team performance" subtitle="Select a member to filter the complete dashboard" className="md:col-span-2 xl:col-span-3"><div className="overflow-x-auto"><table className="w-full min-w-[680px] text-left text-[10px]"><thead><tr className="border-b border-border text-[9px] text-muted-foreground"><th className="px-4 py-3">Owner</th>{(["leads", "won", "revenue", "winRate"] as const).map((key) => <th key={key}><button onClick={() => onSort(key)} className={cn("capitalize", sort === key && "text-primary")}>{key === "winRate" ? "Win rate" : key}</button></th>)}<th>Deals</th><th>Converted</th></tr></thead><tbody>{rows.map((row) => <tr key={row.owner} className="border-b border-border/60 hover:bg-foreground/[.025]"><td className="px-4 py-3"><button onClick={() => onOwner(row.owner)} className="flex items-center gap-2"><span className="grid h-7 w-7 place-items-center rounded-full bg-primary/10 text-[8px] text-primary">{row.owner.split(" ").map((part) => part[0]).join("")}</span><b>{row.owner}</b></button></td><td>{row.leads}</td><td>{row.won}</td><td className="text-success">{money(row.revenue)}</td><td>{row.winRate.toFixed(1)}%</td><td>{row.deals}</td><td>{row.converted}</td></tr>)}</tbody></table></div></Panel>;
}

function CampaignTable({ rows, onOpen }: { rows: Array<{ name: string; leads: number; converted: number; revenue: number; rate: number }>; onOpen: (name: string) => void }) {
  return <Panel title="Campaign & source attribution" subtitle="Revenue is matched through lead company attribution; campaign cost is not available" className="md:col-span-2 xl:col-span-3">{rows.length ? <div className="overflow-x-auto"><table className="w-full min-w-[650px] text-left text-[10px]"><thead><tr className="border-b border-border text-muted-foreground"><th className="px-4 py-3">Source / campaign</th><th>Leads</th><th>Converted</th><th>Revenue</th><th>Conversion rate</th><th>Cost / ROI</th></tr></thead><tbody>{rows.map((row) => <tr key={row.name} className="border-b border-border/60"><td className="px-4 py-3"><button onClick={() => onOpen(row.name)} className="font-medium text-primary hover:underline">{row.name}</button></td><td>{row.leads}</td><td>{row.converted}</td><td>{money(row.revenue)}</td><td>{row.rate.toFixed(1)}%</td><td className="text-muted-foreground">Not tracked</td></tr>)}</tbody></table></div> : <Empty message="No campaign attribution exists for this period." />}</Panel>;
}

function CustomBuilder({ onCreate }: { onCreate: (dataset: string, metric: string, visualization: string) => void }) {
  const [dataset, setDataset] = useState("Leads"); const [metric, setMetric] = useState("Count"); const [visualization, setVisualization] = useState("Bar");
  return <Panel title="Custom analytics builder" subtitle="Create a reusable visualization from CRM datasets" className="md:col-span-2 xl:col-span-3"><div className="grid gap-4 p-5 sm:grid-cols-3">{[["Dataset", dataset, setDataset, ["Leads", "Deals", "Contacts", "Activities", "Revenue"]], ["Metric", metric, setMetric, ["Count", "Value", "Conversion rate", "Average"]], ["Visualization", visualization, setVisualization, ["Line", "Bar", "Area", "Donut", "Funnel", "Table", "KPI"]]].map(([label, value, setter, options]) => <label key={label as string} className="text-[10px] text-muted-foreground">{label as string}<select value={value as string} onChange={(event) => (setter as (value: string) => void)(event.target.value)} className="orion-glass-control mt-2 h-10 w-full rounded-lg px-3 text-xs">{(options as string[]).map((option) => <option key={option}>{option}</option>)}</select></label>)}</div><div className="border-t border-border p-5"><button onClick={() => onCreate(dataset, metric, visualization)} className="orion-add-widget h-9 rounded-lg px-4 text-[10px] font-semibold">Create visualization</button></div></Panel>;
}

function FilterMenu({ filters, companies, leads, deals, comparison, onComparison, onChange, onClose }: { filters: FilterState; companies: CompanyRecord[]; leads: Lead[]; deals: Deal[]; comparison: Comparison; onComparison: (comparison: Comparison) => void; onChange: (filters: FilterState) => void; onClose: () => void }) {
  const owners = [...new Set([...leads.map((lead) => lead.owner), ...deals.map((deal) => deal.owner)])]; const industries = [...new Set(companies.map((company) => company.industry))];
  return <div className="absolute right-0 top-11 z-50 w-72 rounded-xl border border-border bg-popover p-3 shadow-2xl"><div className="grid grid-cols-2 gap-3">{[["Owner", "owner", ["All owners", ...owners]], ["Lead source", "source", ["All sources", ...new Set(leads.map((lead) => lead.source))]], ["Deal stage", "stage", ["All stages", ...dealStageOrder]], ["Industry", "industry", ["All industries", ...industries]]].map(([label, key, options]) => <label key={key as string} className="text-[9px] text-muted-foreground">{label as string}<select value={filters[key as keyof FilterState]} onChange={(event) => onChange({ ...filters, [key as string]: event.target.value })} className="orion-glass-control mt-1 h-9 w-full rounded-lg px-2 text-[9px]">{(options as string[]).map((option) => <option key={option} value={option}>{option === "closed-won" ? "Closed Won" : option}</option>)}</select></label>)}</div><label className="mt-3 block text-[9px] text-muted-foreground">Comparison<select value={comparison} onChange={(event) => onComparison(event.target.value as Comparison)} className="orion-glass-control mt-1 h-9 w-full rounded-lg px-2 text-[9px]">{comparisons.map((item) => <option key={item}>{item}</option>)}</select></label><div className="mt-3 flex justify-between border-t border-border pt-3"><button onClick={() => { onChange(defaultFilters); onComparison("Previous period"); }} className="text-[9px] text-muted-foreground">Reset</button><button onClick={onClose} className="text-[9px] font-medium text-primary">Apply filters</button></div></div>;
}

function SaveViewModal({ onClose, onSave }: { onClose: () => void; onSave: (name: string) => void }) { const [name, setName] = useState("Sales manager overview"); return <Modal title="Save analytics view" description="Preserve the current filters, period, comparison, and active tab." onClose={onClose}><form onSubmit={(event) => { event.preventDefault(); if (name.trim()) onSave(name.trim()); }} className="mt-5"><label className="text-[10px] text-muted-foreground">View name<input autoFocus value={name} onChange={(event) => setName(event.target.value)} className="orion-glass-control mt-2 h-10 w-full rounded-lg px-3 text-xs outline-none" /></label><button className="orion-add-widget mt-4 h-9 w-full rounded-lg text-[10px] font-semibold">Save view</button></form></Modal>; }
function ScheduleModal({ onClose, onSave }: { onClose: () => void; onSave: (summary: string) => void }) { const [frequency, setFrequency] = useState("Weekly · Monday 9:00 AM"); const [email, setEmail] = useState("sales@orion.co"); return <Modal title="Schedule analytics" description="Send the filtered dashboard to selected recipients." onClose={onClose}><div className="mt-5 space-y-3"><label className="block text-[10px] text-muted-foreground">Frequency<select value={frequency} onChange={(event) => setFrequency(event.target.value)} className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-xs"><option>Daily · 9:00 AM</option><option>Weekly · Monday 9:00 AM</option><option>Monthly · First business day</option><option>Quarterly · First business day</option></select></label><label className="block text-[10px] text-muted-foreground">Recipients<input value={email} onChange={(event) => setEmail(event.target.value)} type="email" className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-xs outline-none" /></label><button onClick={() => onSave(`${frequency} · ${email}`)} className="orion-add-widget h-9 w-full rounded-lg text-[10px] font-semibold">Schedule delivery</button></div></Modal>; }
function GoalModal({ onClose, onSave }: { onClose: () => void; onSave: (goal: Goal) => void }) { const [name, setName] = useState("Monthly revenue target"); const [metric, setMetric] = useState<Goal["metric"]>("Revenue"); const [target, setTarget] = useState(50000); return <Modal title="Create goal" description="Track progress using live analytics metrics." onClose={onClose}><div className="mt-5 space-y-3"><input value={name} onChange={(event) => setName(event.target.value)} className="orion-glass-control h-10 w-full rounded-lg px-3 text-xs outline-none" /><select value={metric} onChange={(event) => setMetric(event.target.value as Goal["metric"])} className="orion-glass-control h-10 w-full rounded-lg px-3 text-xs"><option>Revenue</option><option>Leads</option><option>Won deals</option><option>Activities</option></select><input type="number" min="1" value={target} onChange={(event) => setTarget(Number(event.target.value))} className="orion-glass-control h-10 w-full rounded-lg px-3 text-xs outline-none" /><button onClick={() => onSave({ id: crypto.randomUUID(), name, metric, target })} className="orion-add-widget h-9 w-full rounded-lg text-[10px] font-semibold">Create goal</button></div></Modal>; }
