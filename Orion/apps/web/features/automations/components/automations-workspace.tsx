"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Activity, AlertTriangle, BarChart3, BookOpen, CheckCircle2, ChevronDown,
  Clock3, Copy, FileClock, Filter, FlaskConical, MoreHorizontal, Pause, Play,
  Plus, Search, Sparkles, Trash2, Workflow,
} from "lucide-react";
import { toast } from "sonner";
import { fetchAutomations, removeAutomation, testAutomation, updateAutomation } from "../api";
import type { Automation, AutomationStatus } from "../types";
import { type BarPoint, Gauge, InsightCard, PillBars, PillTabs, StatCard, TargetBar } from "@/shared/components/insights";
import { readScoped, writeScoped } from "@/shared/lib/session-scope";
import { cn } from "@/shared/lib/utils";
import { useDebouncedValue } from "@/shared/hooks/use-debounced-value";
import { useConfirm } from "@/shared/components/ui/confirm-dialog";
import { EmptyState } from "@/shared/components/ui/empty-state";

type FilterStatus = "All" | AutomationStatus;
const STATUS_TABS: Array<{ label: string; value: FilterStatus }> = [
  { label: "All Automations", value: "All" },
  { label: "Active", value: "Active" },
  { label: "Paused", value: "Paused" },
  { label: "Draft", value: "Draft" },
  { label: "Error", value: "Error" },
];
const STAT_INFO: Record<string, string> = {"Active Automations": "Automations that are switched on. Click to show only these.", "Runs": "Every time an automation ran, across all of them.", "Tasks Created": "Tasks made by automations, without a person doing it.", "Success Rate": "Runs that finished without an error, out of all runs.", "Failed Runs": "Runs that stopped on an error. Click to show the automations in error."};
const countRuns = (n: number) => `${n.toLocaleString()} ${n === 1 ? "run" : "runs"}`;
const plainNumber = (n: number) => n.toLocaleString();

const statusStyle: Record<AutomationStatus, string> = {
  Active: "border-success/20 bg-success/12 text-success",
  Paused: "border-warning/20 bg-warning/12 text-warning",
  Draft: "border-primary/20 bg-primary/10 text-primary",
  Error: "border-destructive/20 bg-destructive/12 text-destructive",
};

function formatRelative(value: string | null) {
  if (!value) return "Never run";
  const minutes = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 60_000));
  if (minutes < 2) return "Just now";
  if (minutes < 60) return `${minutes} mins ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

function AutomationOverview({
  automations,
  onStatusChange,
}: {
  automations: Automation[];
  onStatusChange: (status: FilterStatus) => void;
}) {
  const total = automations.length;
  const safeTotal = Math.max(total, 1);
  const segments = ([
    ["Active", "#20c997", "bg-success"],
    ["Paused", "#f0ad3d", "bg-warning"],
    ["Draft", "#7161df", "bg-[#7161df]"],
    ["Error", "#ef4f57", "bg-destructive"],
  ] as const).map(([label, color, dot]) => {
    const matching = automations.filter((item) => item.status === label);
    return {
      label,
      color,
      dot,
      count: matching.length,
      runs: matching.reduce((sum, item) => sum + item.totalRuns, 0),
      failures: matching.reduce((sum, item) => sum + item.failedRuns, 0),
    };
  });
  let segmentOffset = 0;
  const chartSegments = segments.map((segment) => {
    const ratio = segment.count / safeTotal;
    const chartSegment = { ...segment, ratio, offset: segmentOffset };
    segmentOffset += ratio;
    return chartSegment;
  });
  const [hovered, setHovered] = useState<(typeof chartSegments)[number] | null>(null);
  const radius = 36;
  const circumference = 2 * Math.PI * radius;
  return (
    <section className="orion-panel flex min-h-[150px] flex-col p-4 md:row-span-2">
      <div className="flex items-center justify-between"><h2 className="text-xs font-semibold">Automation Overview</h2><button onClick={() => onStatusChange("All")} className="text-primary" aria-label="Show all automations"><Activity className="h-4 w-4" /></button></div>
      <div className="mt-3 flex flex-1 items-center justify-center gap-5 md:gap-8 xl:gap-5">
        <div className="relative h-24 w-24 shrink-0 md:h-36 md:w-36 xl:h-24 xl:w-24" onMouseLeave={() => setHovered(null)}>
          <svg viewBox="0 0 96 96" className="h-full w-full -rotate-90" role="img" aria-label={`${total} automations: ${chartSegments.map((segment) => `${segment.count} ${segment.label.toLowerCase()}`).join(", ")}`}>
            <circle cx="48" cy="48" r={radius} fill="none" className="stroke-foreground/[0.08]" strokeWidth="16" />
            {chartSegments.filter((segment) => segment.count > 0).map((segment) => (
              <circle
                key={segment.label}
                cx="48"
                cy="48"
                r={radius}
                fill="none"
                stroke={segment.color}
                strokeWidth={hovered?.label === segment.label ? 19 : 16}
                strokeDasharray={`${segment.ratio * circumference} ${circumference}`}
                strokeDashoffset={-segment.offset * circumference}
                className="cursor-pointer transition-[stroke-width,opacity] duration-150 focus:outline-none"
                opacity={hovered && hovered.label !== segment.label ? 0.48 : 1}
                tabIndex={0}
                role="button"
                aria-label={`${segment.label}: ${segment.count} automations, ${Math.round(segment.ratio * 100)} percent, ${segment.runs} runs`}
                onMouseEnter={() => setHovered(segment)}
                onFocus={() => setHovered(segment)}
                onBlur={() => setHovered(null)}
                onClick={() => onStatusChange(segment.label)}
              >
                <title>{`${segment.label}: ${segment.count} automations (${Math.round(segment.ratio * 100)}%), ${segment.runs} runs, ${segment.failures} failed runs`}</title>
              </circle>
            ))}
          </svg>
          <div className="pointer-events-none absolute inset-0 grid place-items-center text-center text-xs text-muted-foreground"><span><b className="block text-xl text-foreground">{hovered ? hovered.count : total}</b>{hovered ? hovered.label : "Total"}{hovered ? <small className="block text-xs text-primary">{Math.round(hovered.ratio * 100)}%</small> : null}</span></div>
          {hovered ? <div className="pointer-events-none absolute left-1/2 top-0 z-50 w-40 -translate-x-1/2 rounded-lg border border-border bg-popover/98 p-2.5 text-xs shadow-2xl backdrop-blur-xl"><div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: hovered.color }} /><b className="text-xs">{hovered.label}</b><span className="ml-auto text-muted-foreground">{Math.round(hovered.ratio * 100)}%</span></div><div className="mt-2 grid grid-cols-2 gap-1 text-muted-foreground"><span>Automations</span><b className="text-right text-foreground">{hovered.count}</b><span>Total runs</span><b className="text-right text-foreground">{hovered.runs.toLocaleString()}</b><span>Failed runs</span><b className="text-right text-foreground">{hovered.failures}</b></div></div> : null}
        </div>
        <div className="min-w-28 space-y-2 text-xs">
          {chartSegments.map((segment) => <button key={segment.label} onMouseEnter={() => setHovered(segment)} onMouseLeave={() => setHovered(null)} onFocus={() => setHovered(segment)} onBlur={() => setHovered(null)} onClick={() => onStatusChange(segment.label)} className={cn("flex w-full items-center gap-2 rounded-md px-1 py-0.5 text-left hover:bg-foreground/[.035]", hovered?.label === segment.label && "bg-foreground/[.045]")}><span className={cn("h-2 w-2 rounded-full", segment.dot)} /><span className="flex-1 text-muted-foreground">{segment.label}</span><span className="text-xs text-muted-foreground">{Math.round(segment.ratio * 100)}%</span><b className="w-4 text-right">{segment.count}</b></button>)}
        </div>
      </div>
    </section>
  );
}

function AutomationOperationsFill({
  automations,
  onShowErrors,
  onOpenRuns,
}: {
  automations: Automation[];
  onShowErrors: () => void;
  onOpenRuns: (id: string) => void;
}) {
  const errors = automations
    .filter((item) => item.status === "Error")
    .sort((left, right) => right.failedRuns - left.failedRuns);
  const scheduled = automations
    .filter((item) => item.schedule || item.trigger === "Scheduled Trigger")
    .sort((left, right) => {
      const statusOrder = { Active: 0, Error: 1, Paused: 2, Draft: 3 };
      return statusOrder[left.status] - statusOrder[right.status] || left.name.localeCompare(right.name);
    });
  const failedRuns = errors.reduce((sum, item) => sum + item.failedRuns, 0);
  const integrationMap = new Map<string, {
    name: string;
    workflows: number;
    active: number;
    paused: number;
    errors: number;
    runs: number;
    failedRuns: number;
    diagnosticId: string;
  }>();
  for (const automation of automations) {
    const inferredIntegration = automation.nodes.find((node) => node.config.integration)?.config.integration
      ?? (automation.nodes.some((node) => node.type === "Send Slack Notification") ? "Slack" : undefined)
      ?? (automation.nodes.some((node) => node.type === "Send WhatsApp") ? "WhatsApp" : undefined)
      ?? (automation.nodes.some((node) => node.type === "Send Email") ? "Gmail" : undefined)
      ?? (automation.nodes.some((node) => ["Webhook", "HTTP Request"].includes(node.type)) ? "Webhook" : undefined);
    const name = automation.integration ?? inferredIntegration;
    if (!name) continue;
    const current = integrationMap.get(name) ?? {
      name,
      workflows: 0,
      active: 0,
      paused: 0,
      errors: 0,
      runs: 0,
      failedRuns: 0,
      diagnosticId: automation.id,
    };
    current.workflows += 1;
    current.active += automation.status === "Active" ? 1 : 0;
    current.paused += automation.status === "Paused" ? 1 : 0;
    current.errors += automation.status === "Error" ? 1 : 0;
    current.runs += automation.totalRuns;
    current.failedRuns += automation.failedRuns;
    if (automation.status === "Error") current.diagnosticId = automation.id;
    integrationMap.set(name, current);
  }
  const integrations = [...integrationMap.values()].sort((left, right) =>
    right.errors - left.errors || right.workflows - left.workflows || left.name.localeCompare(right.name));
  const displayedErrors = errors.slice(0, 5);
  const displayedSchedules = scheduled.slice(0, 5);
  const displayedIntegrations = integrations.slice(0, 5);
  return (
    <section className="hidden min-h-[300px] flex-1 grid-cols-3 gap-3 border-t border-border p-3 lg:grid">
      <article className="flex flex-col rounded-xl border border-destructive/15 bg-destructive/[.025] p-4">
        <div className="flex items-center justify-between"><span className="grid h-8 w-8 place-items-center rounded-lg bg-destructive/10 text-destructive"><AlertTriangle className="h-4 w-4" /></span><span className="rounded-full bg-destructive/10 px-2 py-1 text-xs text-destructive">Needs attention</span></div>
        <div className="mt-3 flex items-end justify-between"><span><b className="block text-2xl">{errors.length}</b><span className="text-xs text-muted-foreground">Workflows requiring review</span></span><span className="text-right"><b className="block text-sm text-destructive">{failedRuns.toLocaleString()}</b><span className="text-xs text-muted-foreground">failed runs</span></span></div>
        <div className="mt-3 space-y-1.5">{displayedErrors.map((item) => <button key={item.id} onClick={() => onOpenRuns(item.id)} className="flex w-full items-center gap-2 rounded-lg border border-destructive/10 px-2.5 py-2 text-left transition-colors hover:bg-destructive/5"><span className="h-1.5 w-1.5 shrink-0 rounded-full bg-destructive" /><span className="min-w-0 flex-1 truncate text-xs">{item.name}</span><b className="text-xs text-destructive">{item.failedRuns}</b></button>)}</div>
        {errors.length > displayedErrors.length ? <span className="mt-2 text-center text-xs text-muted-foreground">+{errors.length - displayedErrors.length} more workflows</span> : null}
        <button onClick={onShowErrors} className="mt-auto flex h-8 items-center justify-center rounded-lg border border-destructive/20 text-xs text-destructive hover:bg-destructive/10">Review error queue</button>
      </article>
      <article className="flex flex-col rounded-xl border border-border bg-foreground/[.018] p-4">
        <div className="flex items-center justify-between"><span><h3 className="text-xs font-semibold">Scheduled workflows</h3><span className="text-xs text-muted-foreground">{scheduled.length} configured</span></span><Clock3 className="h-4 w-4 text-warning" /></div>
        <div className="mt-3 space-y-2">{displayedSchedules.map((item, index) => <button key={item.id} onClick={() => onOpenRuns(item.id)} className="flex w-full items-center gap-2 rounded-lg border border-border/60 p-2 text-left transition-colors hover:bg-foreground/[.025]"><span className="grid h-6 w-6 place-items-center rounded-md bg-warning/10 text-xs text-warning">{index + 1}</span><span className="min-w-0 flex-1"><b className="block truncate text-xs">{item.name}</b><span className="block truncate text-xs text-muted-foreground">{item.schedule ?? item.nodes.find((node) => node.type === "Scheduled Trigger")?.config.schedule ?? "Schedule awaiting configuration"}</span></span><span className={cn("h-1.5 w-1.5 rounded-full", item.status === "Active" ? "bg-success" : item.status === "Error" ? "bg-destructive" : "bg-warning")} /></button>)}</div>
        {scheduled.length === 0 ? <div className="grid flex-1 place-items-center text-center text-xs text-muted-foreground">No scheduled workflows yet.</div> : null}
        <span className="mt-auto pt-2 text-xs text-muted-foreground">Times use the Orion Solutions workspace timezone.</span>
      </article>
      <article className="flex flex-col rounded-xl border border-border bg-foreground/[.018] p-4">
        <div className="flex items-center justify-between"><span><h3 className="text-xs font-semibold">Integration health</h3><span className="text-xs text-muted-foreground">{integrations.length} providers in use</span></span><Activity className="h-4 w-4 text-primary" /></div>
        <div className="mt-3 space-y-2">{displayedIntegrations.map((integration) => {
          const successRate = integration.runs ? Math.round(((integration.runs - integration.failedRuns) / integration.runs) * 100) : 100;
          const status = integration.errors ? "Needs attention" : integration.paused === integration.workflows ? "Paused" : "Connected";
          return <button key={integration.name} onClick={() => onOpenRuns(integration.diagnosticId)} className="flex w-full items-center gap-2 rounded-lg border border-border/60 p-2.5 text-left transition-colors hover:bg-foreground/[.025]"><span className={cn("h-2 w-2 shrink-0 rounded-full", status === "Connected" ? "bg-success" : status === "Needs attention" ? "bg-destructive" : "bg-warning")} /><span className="min-w-0 flex-1"><b className="block truncate text-xs">{integration.name}</b><span className="text-xs text-muted-foreground">{integration.workflows} workflow{integration.workflows === 1 ? "" : "s"} · {integration.runs.toLocaleString()} runs</span></span><span className="text-right"><b className={cn("block text-xs", status === "Connected" ? "text-success" : status === "Needs attention" ? "text-destructive" : "text-warning")}>{status}</b><span className="text-xs text-muted-foreground">{successRate}%</span></span></button>;
        })}</div>
        {integrations.length === 0 ? <div className="grid flex-1 place-items-center text-center text-xs text-muted-foreground">No integrations configured.</div> : null}
        <button onClick={() => onOpenRuns(integrations[0]?.diagnosticId ?? errors[0]?.id ?? automations[0]?.id)} disabled={!automations.length} className="mt-auto flex h-8 items-center justify-center rounded-lg border border-primary/20 text-xs text-primary hover:bg-primary/5 disabled:opacity-50">Open execution diagnostics</button>
      </article>
    </section>
  );
}

function RowMenu({ automation, onRefresh }: { automation: Automation; onRefresh: () => Promise<void> }) {
  const confirm = useConfirm();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [place, setPlace] = useState<{ top: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  // The table clips anything that spills out of it, so the menu is drawn on
  // the page itself, pinned to the button, and opens upward near the bottom.
  const placeMenu = () => {
    const button = buttonRef.current;
    if (!button) return;
    const zoom = Number.parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
    const rect = button.getBoundingClientRect();
    const width = 176;
    const height = menuRef.current?.offsetHeight ?? 290;
    const viewH = window.innerHeight / zoom;
    const bottom = rect.bottom / zoom;
    const top = bottom + 4 + height > viewH - 8 ? Math.max(8, rect.top / zoom - 4 - height) : bottom + 4;
    setPlace({ top, left: Math.max(8, rect.right / zoom - width) });
  };
  useEffect(() => {
    if (!open) return;
    placeMenu();
    const close = (event: Event) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    const onMove = () => setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open]);
  const perform = async (action: "duplicate" | "toggle" | "test" | "delete") => {
    setOpen(false);
    try {
      if (action === "duplicate") {
        await updateAutomation(automation.id, { operation: "duplicate" });
        toast.success("Draft copy created");
      } else if (action === "toggle") {
        const nextStatus = automation.status === "Active" ? "Paused" : "Active";
        await updateAutomation(automation.id, { status: nextStatus });
        toast.success(`Automation ${nextStatus.toLowerCase()}`);
      } else if (action === "test") {
        const run = await testAutomation(automation.id);
        toast.success(`Test ${run.status.toLowerCase()} in ${run.durationMs} ms`);
      } else if (await confirm({ title: `Delete “${automation.name}”?`, description: "Its run history goes with it. This can't be undone.", confirmLabel: "Delete automation" })) {
        await removeAutomation(automation.id);
        toast.success("Automation deleted");
      }
      await onRefresh();
    } catch (error) { toast.error(error instanceof Error ? error.message : "Action failed"); }
  };
  const actions = [
    [Play, "Open", () => router.push(`/automations/${automation.id}`)],
    [Workflow, "Edit workflow", () => router.push(`/automations/${automation.id}`)],
    [Copy, "Duplicate", () => void perform("duplicate")],
    [automation.status === "Active" ? Pause : Play, automation.status === "Active" ? "Pause" : "Activate", () => void perform("toggle")],
    [FlaskConical, "Test workflow", () => void perform("test")],
    [FileClock, "View runs", () => router.push(`/automations/${automation.id}/runs`)],
  ] as const;
  return (
    <div>
      <button ref={buttonRef} onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-haspopup="menu" className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/5 hover:text-foreground" aria-label={`Open actions for ${automation.name}`}><MoreHorizontal className="h-4 w-4" /></button>
      {open ? createPortal(<div ref={menuRef} role="menu" style={{ top: place?.top ?? -9999, left: place?.left ?? -9999 }} className="fixed z-[60] w-44 rounded-xl border border-border bg-popover p-1.5 shadow-2xl">
        {actions.map(([Icon, label, action]) => <button key={label} role="menuitem" onClick={() => { setOpen(false); action(); }} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-foreground/5"><Icon className="h-3.5 w-3.5 text-muted-foreground" />{label}</button>)}
        <div className="my-1 h-px bg-border" /><button onClick={() => void perform("delete")} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-destructive hover:bg-destructive/10"><Trash2 className="h-3.5 w-3.5" />Delete</button>
      </div>, document.body) : null}
    </div>
  );
}

export function AutomationsWorkspace() {
  const router = useRouter();
  const [automations, setAutomations] = useState<Automation[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<FilterStatus>("All");
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query);
  const [category, setCategory] = useState("All");
  const [filtersOpen, setFiltersOpen] = useState(false);

  const refresh = async () => {
    try { setAutomations((await fetchAutomations()).automations); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not load automations"); }
    finally { setLoading(false); }
  };
  useEffect(() => {
    let active = true;
    let initial = true;
    const sync = () => {
      void fetchAutomations()
        .then((result) => { if (active) setAutomations(result.automations); })
        .catch((error) => {
          if (active && initial) {
            toast.error(error instanceof Error ? error.message : "Could not load automations");
          }
        })
        .finally(() => {
          if (active) setLoading(false);
          initial = false;
        });
    };
    sync();
    const interval = window.setInterval(sync, 10_000);
    window.addEventListener("focus", sync);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", sync);
    };
  }, []);

  const visible = useMemo(() => automations.filter((item) =>
    (status === "All" || item.status === status) && (category === "All" || item.category === category) &&
    `${item.name} ${item.trigger} ${item.createdBy}`.toLowerCase().includes(debouncedQuery.toLowerCase())), [automations, status, category, debouncedQuery]);

  const stats = useMemo(() => {
    const runs = automations.reduce((sum, item) => sum + item.totalRuns, 0);
    const failed = automations.reduce((sum, item) => sum + item.failedRuns, 0);
    return [
      { label: "Active Automations", value: automations.filter((item) => item.status === "Active").length, note: `${automations.length.toLocaleString()} in total`, icon: Workflow, tone: "text-primary bg-primary/10", filter: "Active" as FilterStatus },
      { label: "Runs", value: runs.toLocaleString(), note: "Across all workflows", icon: Activity, tone: "text-[#57a5ff] bg-[#267bd8]/10", filter: "All" as FilterStatus },
      { label: "Tasks Created", value: automations.reduce((sum, item) => sum + item.tasksAutomated, 0).toLocaleString(), note: "Done without a person", icon: CheckCircle2, tone: "text-success bg-success/10", filter: "All" as FilterStatus },
      { label: "Success Rate", value: runs ? `${(((runs - failed) / runs) * 100).toFixed(1)}%` : "—", note: "Across all workflows", icon: BarChart3, tone: "text-[#a983ff] bg-[#7d5ae8]/10", filter: "All" as FilterStatus },
      { label: "Failed Runs", value: failed, note: failed ? "Requires review" : "No failures", icon: AlertTriangle, tone: "text-destructive bg-destructive/10", filter: "Error" as FilterStatus },
    ];
  }, [automations]);

  const totalRuns = automations.reduce((sum, item) => sum + item.totalRuns, 0);
  const totalFailed = automations.reduce((sum, item) => sum + item.failedRuns, 0);
  const activeCount = automations.filter((item) => item.status === "Active").length;
  const ran = automations.filter((item) => item.totalRuns > 0);
  const busiest = ran.toSorted((a, b) => b.totalRuns - a.totalRuns).slice(0, 10);
  // Comparing runs needs at least two automations that have run.
  const chartable = ran.length >= 2;
  // The charts can be put away: this is a working list first.
  const [showInsights, setShowInsights] = useState(() => readScoped("automations-insights", true));
  function toggleInsights() {
    setShowInsights((shown) => {
      writeScoped("automations-insights", !shown);
      return !shown;
    });
  }

  return (
    <div className="space-y-4 pb-20 xl:pb-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-semibold tracking-tight text-foreground">Automations</h1><p className="mt-1 text-sm text-muted-foreground">Automate repetitive work and keep your CRM moving.</p></div>
        <div className="flex flex-wrap items-center gap-2">{chartable ? <button type="button" onClick={toggleInsights} aria-pressed={showInsights} title={showInsights ? "Hide the charts" : "Show the charts"} className="orion-glass-control flex h-10 items-center gap-2 rounded-xl px-3.5 text-sm font-medium text-foreground"><BarChart3 className="h-4 w-4 text-muted-foreground" />{showInsights ? "Hide insights" : "Show insights"}</button> : null}<Link href="/automations/templates" className="orion-glass-control flex h-10 items-center gap-2 rounded-xl px-3.5 text-sm font-medium text-foreground"><Sparkles className="h-4 w-4 text-primary" />Templates</Link><button onClick={() => router.push("/automations/new")} className="orion-add-widget flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-primary-foreground transition hover:brightness-110 active:scale-[0.98]"><Plus className="h-4 w-4" />Create Automation</button></div>
      </header>

      <section className="fill-row" aria-label="Automation numbers">
        {stats.map(({ label, value, note, icon, filter }) => <StatCard key={label} icon={icon} label={label} value={String(value)} caption={note} info={STAT_INFO[label]} active={status === filter && filter !== "All"} onClick={() => setStatus(filter)} />)}
      </section>

      {chartable && showInsights ? (
        <section className="grid gap-4 xl:grid-cols-[minmax(0,2.2fr)_minmax(300px,1fr)]" aria-label="Automation insights">
          <InsightCard title="Runs by automation" subtitle={ran.length > busiest.length ? `The ${busiest.length} that ran most, of ${ran.length}` : "How many times each one has run"}>
            <PillBars
              data={busiest.map<BarPoint>((item) => ({ label: item.name, title: item.name, value: item.totalRuns, note: item.failedRuns ? `${item.failedRuns.toLocaleString()} failed` : "No failures" }))}
              format={countRuns}
              tickFormat={plainNumber}
              height={236}
              ariaLabel="Runs of each automation"
              onSelect={(_, index) => router.push(`/automations/${busiest[index].id}/runs`)}
            />
          </InsightCard>
          <InsightCard title="Reliability" subtitle="All runs" bodyClassName="flex flex-col justify-between gap-5 px-5 pb-5 pt-2">
            <Gauge share={totalRuns ? (totalRuns - totalFailed) / totalRuns : null} value={totalRuns ? `${(((totalRuns - totalFailed) / totalRuns) * 100).toFixed(1)}%` : "—"} label={totalRuns ? "Runs that succeeded" : "Nothing has run yet"} />
            <TargetBar label="Switched on" value={activeCount.toLocaleString()} targetLabel="All automations" target={automations.length.toLocaleString()} share={automations.length ? activeCount / automations.length : null} />
          </InsightCard>
        </section>
      ) : null}

      <div className="grid min-h-[460px] items-stretch gap-4 xl:grid-cols-[minmax(0,1fr)_286px]">
        <main className="orion-panel flex h-full min-w-0 flex-col self-stretch overflow-visible">
          <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
            <div className="mr-auto min-w-0"><PillTabs tabs={STATUS_TABS} value={status} onChange={setStatus} label="Automation status filters" /></div>
            <div className="relative"><button onClick={() => setFiltersOpen((value) => !value)} className="orion-glass-control flex h-8 items-center gap-2 rounded-lg px-3 text-xs"><Filter className="h-3.5 w-3.5" />Filters<ChevronDown className="h-3 w-3" /></button>{filtersOpen ? <div className="absolute right-0 top-10 z-30 w-52 rounded-xl border border-border bg-popover p-3 shadow-2xl"><label className="text-xs text-muted-foreground">Category</label><select value={category} onChange={(event) => setCategory(event.target.value)} className="orion-glass-control mt-1 h-9 w-full rounded-lg px-2 text-xs"><option>All</option>{[...new Set(automations.map((item) => item.category))].map((item) => <option key={item}>{item}</option>)}</select><button onClick={() => { setCategory("All"); setStatus("All"); setFiltersOpen(false); }} className="mt-3 text-xs text-primary">Reset filters</button></div> : null}</div>
            <label className="orion-glass-control flex h-8 w-52 items-center gap-2 rounded-lg px-3"><Search className="h-3.5 w-3.5 text-muted-foreground" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search automations..." className="min-w-0 flex-1 bg-transparent text-xs outline-none" /></label>
          </div>

          {loading ? <div className="space-y-2 p-4">{Array.from({ length: 7 }, (_, index) => <div key={index} className="h-12 animate-pulse rounded-lg bg-foreground/[0.035]" />)}</div> : visible.length ? <>
            <div className="hidden overflow-hidden lg:block"><table className="w-full table-fixed text-left text-xs"><colgroup><col className="w-[29%]" /><col className="w-[14%]" /><col className="w-[8%]" /><col className="w-[9%]" /><col className="w-[13%]" /><col className="w-[12%]" /><col className="w-[11%]" /><col className="w-[4%]" /></colgroup><thead><tr className="border-b border-border text-xs text-muted-foreground"><th className="px-4 py-3">Automation</th><th>Trigger</th><th>Actions</th><th>Status</th><th>Last Run</th><th>Success Rate</th><th>Created By</th><th><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>{visible.map((automation) => <tr key={automation.id} className="border-b border-border/60 hover:bg-foreground/[.025]"><td className="px-4 py-3"><button onClick={() => router.push(`/automations/${automation.id}`)} className="flex w-full min-w-0 items-center gap-2 text-left"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary"><Workflow className="h-3.5 w-3.5" /></span><span className="min-w-0"><b className="block truncate font-medium">{automation.name}</b><span className="block truncate text-xs text-muted-foreground">{automation.description}</span></span></button></td><td className="truncate pr-2 text-muted-foreground">{automation.trigger}</td><td>{automation.nodes.filter((node) => node.category === "action").length}</td><td><span className={cn("inline-flex rounded-md border px-2 py-1 text-xs", statusStyle[automation.status])}>{automation.status}</span></td><td className="text-muted-foreground"><span className="block truncate">{formatRelative(automation.lastRun)}</span><span className="text-xs">{automation.lastRun ? "Completed" : "—"}</span></td><td><div className="flex items-center gap-2 pr-2"><span className="shrink-0">{automation.successRate}%</span><span className="h-1 flex-1 rounded-full bg-muted"><i className={cn("block h-full rounded-full", automation.successRate < 90 ? "bg-destructive" : "bg-success")} style={{ width: `${automation.successRate}%` }} /></span></div></td><td className="overflow-hidden pr-2"><span className="flex min-w-0 items-center gap-2"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-primary/20 bg-primary/10 text-xs font-semibold text-primary">{automation.createdBy.split(" ").map((part) => part[0]).join("")}</span><span className="truncate text-xs text-muted-foreground">{automation.createdBy}</span></span></td><td><RowMenu automation={automation} onRefresh={refresh} /></td></tr>)}</tbody>
            </table></div>
            <div className="space-y-2 p-3 lg:hidden">{visible.map((automation) => <article key={automation.id} className="rounded-xl border border-border bg-foreground/[.02] p-3"><div className="flex items-start gap-2"><span className="grid h-8 w-8 place-items-center rounded-lg bg-primary/10 text-primary"><Workflow className="h-4 w-4" /></span><button onClick={() => router.push(`/automations/${automation.id}`)} className="min-w-0 flex-1 text-left"><b className="block truncate text-xs">{automation.name}</b><span className="text-xs text-muted-foreground">{automation.trigger}</span></button><RowMenu automation={automation} onRefresh={refresh} /></div><div className="mt-3 flex items-center justify-between"><span className={cn("rounded-md border px-2 py-1 text-xs", statusStyle[automation.status])}>{automation.status}</span><span className="text-xs text-muted-foreground">{automation.successRate}% success</span></div></article>)}</div>
          </> : automations.length === 0
            ? <EmptyState variant="inline" icon={Workflow} title="No automations yet" description="Automations do routine work for you, like following up on a new lead. Start from scratch or from a template."
                action={{ label: "Create automation", href: "/automations/new" }} secondary={{ label: "Browse templates", href: "/automations/templates" }} />
            : <EmptyState variant="inline" icon={Workflow} title="No automations match these filters" description="Try another search or status, or reset the filters."
                action={{ label: "Reset filters", onClick: () => { setQuery(""); setStatus("All"); setCategory("All"); } }} />}
          {!loading && visible.length > 0 && visible.length < 10 ? (
            <AutomationOperationsFill
              automations={automations}
              onShowErrors={() => setStatus("Error")}
              onOpenRuns={(id) => router.push(`/automations/${id}/runs`)}
            />
          ) : null}
        </main>

        <aside className="grid content-start gap-3 md:grid-cols-2 xl:flex xl:flex-col"><AutomationOverview automations={automations} onStatusChange={setStatus} />
          <section className="orion-panel p-3"><div className="flex items-center justify-between"><h2 className="text-xs font-semibold">Top Performing</h2><button onClick={() => setStatus("All")} className="text-xs text-primary">View all</button></div><ol className="mt-3 space-y-2.5">{automations.toSorted((a, b) => b.successRate - a.successRate).slice(0, 5).map((item, index) => <li key={item.id} className="flex items-center gap-2 text-xs"><span className="text-primary">{index + 1}</span><button onClick={() => router.push(`/automations/${item.id}`)} className="min-w-0 flex-1 truncate text-left hover:text-primary">{item.name}</button><b className="text-success">{item.successRate}%</b></li>)}</ol></section>
          <section className="orion-panel p-3"><h2 className="text-xs font-semibold">Automation Categories</h2><div className="mt-3 space-y-2">{[...new Set(automations.map((item) => item.category))].map((item) => <button key={item} onClick={() => setCategory(item)} className="flex w-full items-center gap-2 text-xs"><span className="grid h-6 w-6 place-items-center rounded-md bg-primary/10 text-primary"><Workflow className="h-3 w-3" /></span><span className="flex-1 text-left text-muted-foreground">{item}</span><b>{automations.filter((automation) => automation.category === item).length}</b></button>)}</div></section>
          <section className="orion-panel p-3 md:col-span-2"><h2 className="text-xs font-semibold">Getting Started</h2><div className="mt-3 grid gap-2 md:grid-cols-2 xl:grid-cols-1"><button onClick={() => router.push("/automations/new")} className="orion-glass-control flex w-full items-center gap-2 rounded-lg p-2 text-left text-xs"><Play className="h-4 w-4 text-primary" /><span className="flex-1">Create your first workflow<span className="block text-xs text-primary">Open builder</span></span></button><Link href="/automations/templates" className="orion-glass-control flex items-center gap-2 rounded-lg p-2 text-xs"><BookOpen className="h-4 w-4 text-[#8270ef]" /><span>Automation best practices<span className="block text-xs text-primary">Use a template</span></span></Link></div></section>
        </aside>
      </div>
    </div>
  );
}
