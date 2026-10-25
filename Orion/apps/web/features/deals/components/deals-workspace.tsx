"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  BarChart3,
  Building2,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Clock3,
  EllipsisVertical,
  Filter,
  Info,
  LayoutList,
  Plus,
  Search,
  Trash2,
  TrendingUp,
  Trophy,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";
import { CompanyBrand } from "@/shared/components/company-brand";
import { KpiCard, thisMonthNote, weeklyCounts } from "@/shared/components/ui/kpi-card";
import { cn, formatDate, getInitials } from "@/shared/lib/utils";
import { UNKNOWN_STAGE, useDealMutations, useDealStages, useDeals } from "@/features/crm/api";
import type { Deal, DealDraft, DealSortKey, DealStage } from "../types";

const owners = ["Me", "Unassigned"] as const;
const pageSizeOptions = [5, 8, 10];

function formatCurrency(value: number, compact = false) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
    notation: compact ? "compact" : "standard",
  }).format(value);
}

function SortButton({ label, column, sort, onSort }: { label: string; column: DealSortKey; sort: { key: DealSortKey; direction: "asc" | "desc" }; onSort: (key: DealSortKey) => void }) {
  const Icon = sort.key === column ? (sort.direction === "asc" ? ArrowUp : ArrowDown) : null;
  return <button type="button" onClick={() => onSort(column)} className="flex items-center gap-1 transition hover:text-foreground">{label}{Icon ? <Icon className="h-3 w-3 text-primary" /> : null}</button>;
}

function DealDialog({ deal, onClose, onSave }: { deal: Deal | null; onClose: () => void; onSave: (draft: DealDraft) => void }) {
  const { dealStageOrder, dealStageMeta } = useDealStages();
  const [draft, setDraft] = useState<DealDraft>(() => ({
    name: deal?.name ?? "",
    description: deal?.description ?? "",
    company: deal?.company ?? "",
    stage: deal?.stage ?? dealStageOrder[0] ?? "",
    value: deal?.value ?? 5000,
    closeDate: deal?.closeDate ?? new Date().toISOString().slice(0, 10),
    owner: deal?.owner ?? "Me",
  }));

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.name.trim() || !draft.company.trim()) {
      toast.error("Deal name and company are required");
      return;
    }
    if (draft.value <= 0) {
      toast.error("Deal value must be greater than zero");
      return;
    }
    onSave({ ...draft, name: draft.name.trim(), company: draft.company.trim(), description: draft.description.trim() || "New opportunity" });
  }

  return <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby="deal-dialog-title">
    <button type="button" aria-label="Close deal dialog" className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
    <form onSubmit={submit} className="neon-panel relative z-10 w-full max-w-2xl rounded-2xl p-5 shadow-floating">
      <header className="flex items-start justify-between gap-4"><div><h2 id="deal-dialog-title" className="text-base font-semibold text-foreground">{deal ? "Edit deal" : "Create new deal"}</h2><p className="mt-1 text-xs text-muted-foreground">Capture the commercial details your team needs to forecast accurately.</p></div><button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground"><X className="h-4 w-4" /></button></header>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="text-[11px] font-medium text-muted-foreground">Deal name<input autoFocus value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} placeholder="Enterprise expansion" className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus:border-primary/50" /></label>
        <label className="text-[11px] font-medium text-muted-foreground">Company<input value={draft.company} onChange={(event) => setDraft((current) => ({ ...current, company: event.target.value }))} placeholder="Apple" className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus:border-primary/50" /></label>
        <label className="text-[11px] font-medium text-muted-foreground sm:col-span-2">Description<input value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} placeholder="What is included in this opportunity?" className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus:border-primary/50" /></label>
        <label className="text-[11px] font-medium text-muted-foreground">Stage<select value={draft.stage} onChange={(event) => setDraft((current) => ({ ...current, stage: event.target.value as DealStage }))} className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none">{dealStageOrder.map((stage) => <option key={stage} value={stage}>{dealStageMeta[stage].label}</option>)}</select></label>
        <label className="text-[11px] font-medium text-muted-foreground">Deal value<input type="number" min="100" step="100" value={draft.value} onChange={(event) => setDraft((current) => ({ ...current, value: Number(event.target.value) }))} className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none" /></label>
        <label className="text-[11px] font-medium text-muted-foreground">Expected close date<input type="date" value={draft.closeDate} onChange={(event) => setDraft((current) => ({ ...current, closeDate: event.target.value }))} className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none" /></label>
        <label className="text-[11px] font-medium text-muted-foreground">Owner<select value={draft.owner} onChange={(event) => setDraft((current) => ({ ...current, owner: event.target.value }))} className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none">{owners.map((owner) => <option key={owner}>{owner}</option>)}</select></label>
      </div>
      <footer className="mt-6 flex justify-end gap-2"><button type="button" onClick={onClose} className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground">Cancel</button><button type="submit" className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold text-primary-foreground">{deal ? "Save changes" : "Create deal"}</button></footer>
    </form>
  </div>;
}

function DealDetails({ deal, onClose, onEdit, onWon }: { deal: Deal; onClose: () => void; onEdit: () => void; onWon: () => void }) {
  const { dealStageMeta } = useDealStages();
  const stage = dealStageMeta[deal.stage] ?? UNKNOWN_STAGE;
  return <div className="fixed inset-0 z-50"><button type="button" aria-label="Close deal details" className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} /><aside className="neon-panel absolute bottom-3 right-3 top-3 flex w-[420px] max-w-[calc(100vw-24px)] flex-col rounded-2xl p-5 shadow-floating" aria-label={`${deal.name} details`}>
    <header className="flex items-center justify-between"><span className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Deal overview</span><button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground"><X className="h-4 w-4" /></button></header>
    <div className="mt-6"><span className={cn("rounded border px-2 py-1 text-[10px]", stage.className)}>{stage.label}</span><h2 className="mt-3 text-xl font-semibold text-foreground">{deal.name}</h2><p className="mt-1 text-xs text-muted-foreground">{deal.description}</p><p className="mt-4 text-3xl font-semibold tracking-tight text-foreground">{formatCurrency(deal.value)}</p></div>
    <dl className="mt-6 grid grid-cols-2 gap-3">{[["Company", deal.company], ["Close date", formatDate(deal.closeDate)], ["Owner", deal.owner], ["Probability", `${Math.round(stage.probability * 100)}%`], ["Weighted value", formatCurrency(deal.value * stage.probability)], ["Last activity", deal.lastActivity]].map(([label, value]) => <div key={label} className="orion-glass-control rounded-xl p-3"><dt className="text-[10px] uppercase tracking-wider text-muted-foreground">{label}</dt><dd className="mt-1 text-xs font-medium text-foreground">{value}</dd></div>)}</dl>
    <div className="mt-auto grid grid-cols-2 gap-2 pt-6"><button type="button" onClick={onEdit} className="rounded-lg border border-border px-3 py-2 text-xs text-foreground hover:bg-foreground/[0.06]">Edit deal</button><button type="button" disabled={stage.isWon} onClick={onWon} className="orion-add-widget rounded-lg px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">Mark won</button></div>
  </aside></div>;
}

export function DealsWorkspace() {
  const searchParams = useSearchParams();
  const requestedStage = searchParams.get("stage") ?? "";
  const { dealStageOrder, dealStageMeta: stageMetaById } = useDealStages();
  const dealStageMeta = useMemo(
    () => new Proxy(stageMetaById, { get: (target, key: string) => target[key] ?? UNKNOWN_STAGE }),
    [stageMetaById],
  );
  const wonStageId = dealStageOrder.find((id) => stageMetaById[id]?.isWon) ?? "";
  const initialStage = requestedStage && dealStageOrder.includes(requestedStage) ? requestedStage : "all";
  const requestedOwner = searchParams.get("owner");
  // Real deals from the CRM API (AakaarIO customers: one lifecycle deal each).
  const dealsQuery = useDeals();
  const mutations = useDealMutations();
  const deals = useMemo<Deal[]>(
    () =>
      (dealsQuery.data ?? []).map((row) => ({
        id: row.id,
        name: row.name,
        description: row.status === "OPEN" ? "Open opportunity" : row.status === "WON" ? "Closed won" : "Closed lost",
        company: row.name.split(" · ")[0],
        stage: row.stage_id,
        value: Number(row.amount),
        closeDate: (row.closed_at ?? row.updated_at).slice(0, 10),
        owner: "Unassigned",
        lastActivity: `Updated ${row.updated_at.slice(0, 10)}`,
        createdAt: row.created_at,
      })),
    [dealsQuery.data],
  );
  const [view, setView] = useState<"pipeline" | "list">("pipeline");
  const [stageFilter, setStageFilter] = useState<DealStage | "all">(initialStage);
  const [ownerFilter, setOwnerFilter] = useState<string | "all">(requestedOwner && owners.includes(requestedOwner as (typeof owners)[number]) ? requestedOwner : "all");
  const [minimumValue, setMinimumValue] = useState(0);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: DealSortKey; direction: "asc" | "desc" }>({ key: "closeDate", direction: "asc" });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(8);
  const [filterOpen, setFilterOpen] = useState(false);
  const [rowMenuId, setRowMenuId] = useState<string | null>(null);
  const [editingDeal, setEditingDeal] = useState<Deal | null | undefined>(undefined);
  const [detailDeal, setDetailDeal] = useState<Deal | null>(null);


  const pipelineValue = useMemo(() => deals.reduce((sum, deal) => sum + deal.value, 0), [deals]);
  const weightedValue = useMemo(() => deals.reduce((sum, deal) => sum + deal.value * dealStageMeta[deal.stage].probability, 0), [deals, dealStageMeta]);
  const wonCount = deals.filter((deal) => dealStageMeta[deal.stage].isWon).length;
  const created = deals.map((deal) => deal.createdAt);
  const closedWon = deals.filter((deal) => dealStageMeta[deal.stage].isWon && deal.createdAt);
  const cycleDays = closedWon.length
    ? Math.round(closedWon.reduce((sum, deal) => sum + Math.max(0, (new Date(deal.closeDate).getTime() - new Date(deal.createdAt ?? deal.closeDate).getTime()) / 86_400_000), 0) / closedWon.length)
    : null;
  const metrics = [
    { id: "pipeline", label: "Total Pipeline", value: formatCurrency(pipelineValue), note: thisMonthNote(created, "No deals yet"), icon: CircleDollarSign, tone: "text-[#2ee6c5] border-[#2ee6c5]/25 bg-[#2ee6c5]/10", spark: weeklyCounts(created) },
    { id: "deals", label: "Total Deals", value: deals.length.toLocaleString(), note: `${(deals.length - wonCount).toLocaleString()} open`, icon: BarChart3, tone: "text-[#38bdf8] border-[#38bdf8]/25 bg-[#38bdf8]/10", spark: weeklyCounts(created) },
    { id: "weighted", label: "Weighted Value", value: formatCurrency(weightedValue), note: "Value × stage probability", icon: TrendingUp, tone: "text-[#9b7cff] border-[#9b7cff]/25 bg-[#9b7cff]/10" },
    { id: "average", label: "Avg. Deal Size", value: formatCurrency(pipelineValue / Math.max(deals.length, 1)), note: "Across all deals", icon: CircleDollarSign, tone: "text-[#f59e0b] border-[#f59e0b]/25 bg-[#f59e0b]/10" },
    { id: "win", label: "Win Rate", value: `${((wonCount / Math.max(deals.length, 1)) * 100).toFixed(1)}%`, note: `${wonCount.toLocaleString()} won`, icon: Trophy, tone: "text-[#22c55e] border-[#22c55e]/25 bg-[#22c55e]/10" },
    { id: "cycle", label: "Avg. Sales Cycle", value: cycleDays === null ? "—" : `${cycleDays} days`, note: cycleDays === null ? "Needs a won deal" : "Created → won", icon: Clock3, tone: "text-[#94a3b8] border-[#94a3b8]/25 bg-[#94a3b8]/10" },
  ];

  const stageSummaries = dealStageOrder.map((stage) => ({
    stage,
    count: deals.filter((deal) => deal.stage === stage).length,
    value: deals.filter((deal) => deal.stage === stage).reduce((sum, deal) => sum + deal.value, 0),
  }));

  const filteredDeals = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return deals
      .filter((deal) => stageFilter === "all" || deal.stage === stageFilter)
      .filter((deal) => ownerFilter === "all" || deal.owner === ownerFilter)
      .filter((deal) => deal.value >= minimumValue)
      .filter((deal) => !normalized || [deal.name, deal.company, deal.description, deal.owner].some((value) => value.toLowerCase().includes(normalized)))
      .toSorted((a, b) => {
        const left = sort.key === "name" ? a.name : a[sort.key];
        const right = sort.key === "name" ? b.name : b[sort.key];
        const result = typeof left === "number" && typeof right === "number" ? left - right : String(left).localeCompare(String(right));
        return sort.direction === "asc" ? result : -result;
      });
  }, [deals, minimumValue, ownerFilter, query, sort, stageFilter]);

  const pageCount = Math.max(1, Math.ceil(filteredDeals.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pageDeals = filteredDeals.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const allPageSelected = pageDeals.length > 0 && pageDeals.every((deal) => selectedIds.has(deal.id));
  const activeFilterCount = Number(stageFilter !== "all") + Number(ownerFilter !== "all") + Number(minimumValue > 0);

  function setStage(stage: DealStage | "all") { setStageFilter(stage); setPage(1); setSelectedIds(new Set()); }
  function toggleSort(key: DealSortKey) { setSort((current) => current.key === key ? { key, direction: current.direction === "asc" ? "desc" : "asc" } : { key, direction: "asc" }); }
  function toggleSelected(id: string) { setSelectedIds((current) => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next; }); }
  function togglePageSelection() { setSelectedIds((current) => { const next = new Set(current); pageDeals.forEach((deal) => allPageSelected ? next.delete(deal.id) : next.add(deal.id)); return next; }); }

  async function saveDeal(draft: DealDraft) {
    try {
      if (editingDeal) {
        await mutations.update.mutateAsync({ id: editingDeal.id, name: draft.name, amount: draft.value });
        if (draft.stage && draft.stage !== editingDeal.stage) {
          await mutations.transition.mutateAsync({ id: editingDeal.id, stage_id: draft.stage, lost_reason: dealStageMeta[draft.stage].isLost ? "Marked lost" : undefined });
        }
        toast.success("Deal updated");
      } else {
        await mutations.create.mutateAsync({ name: draft.company ? `${draft.company} · ${draft.name}` : draft.name, amount: draft.value, stage_id: draft.stage || dealStageOrder[0] });
        toast.success("Deal created");
      }
      setEditingDeal(undefined);
      setPage(1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the deal");
    }
  }

  async function deleteDeals(ids: Set<string>) {
    await Promise.allSettled([...ids].map((id) => mutations.remove.mutateAsync(id)));
    setSelectedIds(new Set());
    setRowMenuId(null);
    toast.success(`${ids.size} deal${ids.size === 1 ? "" : "s"} deleted`);
  }
  async function changeStage(ids: Set<string>, stage: DealStage) {
    const results = await Promise.allSettled([...ids].map((id) => mutations.transition.mutateAsync({ id, stage_id: stage, lost_reason: dealStageMeta[stage].isLost ? "Marked lost" : undefined })));
    setSelectedIds(new Set());
    const failed = results.filter((r) => r.status === "rejected").length;
    if (failed) toast.error(`${failed} deal${failed === 1 ? "" : "s"} could not move`);
    else toast.success(`${ids.size} deal${ids.size === 1 ? "" : "s"} moved to ${dealStageMeta[stage].label}`);
  }
  function moveNext(deal: Deal) { const index = dealStageOrder.indexOf(deal.stage); const next = dealStageOrder[Math.min(index + 1, dealStageOrder.length - 1)]; changeStage(new Set([deal.id]), next); setRowMenuId(null); }

  return <div className="space-y-3">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2"><h1 className="text-xl font-semibold tracking-tight text-foreground">Deals</h1><Info className="h-3.5 w-3.5 text-muted-foreground" /></div><p className="mt-0.5 text-[11px] text-muted-foreground">Track and manage your deals across every stage of the sales pipeline.</p></div><div className="flex items-center gap-2"><div className="orion-glass-control flex rounded-lg p-0.5"><button type="button" onClick={() => setView("pipeline")} aria-pressed={view === "pipeline"} className={cn("flex h-7 items-center gap-1.5 rounded-md px-3 text-[10px] text-muted-foreground", view === "pipeline" && "bg-primary/12 text-primary")}><BarChart3 className="h-3.5 w-3.5" />Pipeline</button><button type="button" onClick={() => setView("list")} aria-pressed={view === "list"} className={cn("flex h-7 items-center gap-1.5 rounded-md px-3 text-[10px] text-muted-foreground", view === "list" && "bg-primary/12 text-primary")}><LayoutList className="h-3.5 w-3.5" />List</button></div><div className="relative"><button type="button" onClick={() => setFilterOpen((open) => !open)} aria-expanded={filterOpen} className="orion-glass-control flex h-8 items-center gap-2 rounded-lg px-3 text-[10px] text-foreground"><Filter className="h-3.5 w-3.5" />Filters{activeFilterCount ? <span className="rounded-full bg-primary px-1.5 text-[9px] text-primary-foreground">{activeFilterCount}</span> : null}</button>{filterOpen ? <div className="absolute right-0 top-full z-30 mt-2 w-72 rounded-xl border border-border bg-popover/95 p-3 shadow-floating backdrop-blur-xl"><label className="text-[10px] font-medium text-muted-foreground">Search<input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Deal, company, owner..." className="orion-glass-control mt-1.5 h-9 w-full rounded-lg px-3 text-xs text-foreground outline-none" /></label><label className="mt-3 block text-[10px] font-medium text-muted-foreground">Stage<select value={stageFilter} onChange={(event) => setStage(event.target.value as DealStage | "all")} className="orion-glass-control mt-1.5 h-9 w-full rounded-lg px-2 text-xs text-foreground"><option value="all">All stages</option>{dealStageOrder.map((stage) => <option key={stage} value={stage}>{dealStageMeta[stage].label}</option>)}</select></label><label className="mt-3 block text-[10px] font-medium text-muted-foreground">Owner<select value={ownerFilter} onChange={(event) => { setOwnerFilter(event.target.value); setPage(1); }} className="orion-glass-control mt-1.5 h-9 w-full rounded-lg px-2 text-xs text-foreground"><option value="all">All owners</option>{owners.map((owner) => <option key={owner}>{owner}</option>)}</select></label><label className="mt-3 block text-[10px] font-medium text-muted-foreground">Minimum value: {formatCurrency(minimumValue)}<input type="range" min="0" max="2500000" step="10000" value={minimumValue} onChange={(event) => { setMinimumValue(Number(event.target.value)); setPage(1); }} className="mt-2 w-full accent-primary" /></label><button type="button" onClick={() => { setStageFilter("all"); setOwnerFilter("all"); setMinimumValue(0); setQuery(""); setPage(1); }} className="mt-3 text-[10px] font-medium text-primary">Reset filters</button></div> : null}</div><button type="button" onClick={() => setEditingDeal(null)} className="orion-add-widget flex h-8 items-center gap-2 rounded-lg px-3.5 text-[10px] font-semibold text-primary-foreground"><Plus className="h-3.5 w-3.5" />New Deal</button></div></header>

    <section className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6" aria-label="Deal metrics">{metrics.map((metric) => <KpiCard key={metric.id} label={metric.label} value={metric.value} note={metric.note} spark={metric.spark} icon={metric.icon} tone={metric.tone} />)}</section>

    <section className="orion-panel overflow-visible">
      {view === "pipeline" ? <div className="grid grid-cols-2 border-b border-border md:grid-cols-3 xl:grid-flow-col xl:auto-cols-fr xl:grid-cols-none">{stageSummaries.map((summary) => { const meta = dealStageMeta[summary.stage]; return <button key={summary.stage} type="button" onClick={() => setStage(stageFilter === summary.stage ? "all" : summary.stage)} aria-pressed={stageFilter === summary.stage} className={cn("relative border-r border-border px-4 py-3 text-left last:border-r-0 hover:bg-foreground/[0.025]", stageFilter === summary.stage && "bg-foreground/[0.035]")}><span className="flex items-center gap-2 text-[10px] font-medium text-foreground"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: meta.color }} />{meta.label}</span><div className="mt-2 flex items-center justify-between text-[9px] text-muted-foreground"><span>{summary.count} deals</span><span>{formatCurrency(summary.value, true)}</span></div><span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full opacity-70" style={{ backgroundColor: meta.color }} /></button>; })}</div> : <div className="flex items-center gap-2 border-b border-border px-4 py-3"><Search className="h-3.5 w-3.5 text-muted-foreground" /><input value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} placeholder="Search deals, companies, or owners..." className="min-w-0 flex-1 bg-transparent text-[11px] text-foreground outline-none placeholder:text-muted-foreground" /></div>}

      {selectedIds.size ? <div className="flex flex-wrap items-center gap-2 border-b border-primary/15 bg-primary/[0.04] px-4 py-2"><span className="mr-auto text-[10px] font-medium text-primary">{selectedIds.size} selected</span><select aria-label="Move selected deals" defaultValue="" onChange={(event) => { if (event.target.value) changeStage(selectedIds, event.target.value as DealStage); event.target.value = ""; }} className="rounded-lg border border-primary/25 bg-primary/10 px-2 py-1.5 text-[10px] text-primary"><option value="" disabled>Move to stage</option>{dealStageOrder.map((stage) => <option key={stage} value={stage}>{dealStageMeta[stage].label}</option>)}</select><button type="button" onClick={() => deleteDeals(selectedIds)} className="flex items-center gap-1 rounded-lg border border-destructive/25 bg-destructive/10 px-3 py-1.5 text-[10px] text-destructive"><Trash2 className="h-3 w-3" />Delete</button></div> : null}

      <div className="overflow-x-auto"><table className="w-full min-w-[980px] border-collapse text-left"><thead><tr className="border-b border-border bg-foreground/[0.025] text-[10px] text-muted-foreground"><th className="w-10 px-4 py-3"><input type="checkbox" aria-label="Select all visible deals" checked={allPageSelected} onChange={togglePageSelection} className="accent-primary" /></th><th className="min-w-52 py-3 pr-4"><SortButton label="Deal Name" column="name" sort={sort} onSort={toggleSort} /></th><th className="min-w-40 py-3 pr-4"><SortButton label="Company" column="company" sort={sort} onSort={toggleSort} /></th><th className="min-w-28 py-3 pr-4"><SortButton label="Stage" column="stage" sort={sort} onSort={toggleSort} /></th><th className="min-w-24 py-3 pr-4"><SortButton label="Deal Value" column="value" sort={sort} onSort={toggleSort} /></th><th className="min-w-28 py-3 pr-4"><SortButton label="Close Date" column="closeDate" sort={sort} onSort={toggleSort} /></th><th className="min-w-24 py-3 pr-4"><SortButton label="Owner" column="owner" sort={sort} onSort={toggleSort} /></th><th className="min-w-44 py-3 pr-4">Last Activity</th><th className="w-16 px-4 py-3 text-right">Actions</th></tr></thead><tbody>{pageDeals.map((deal) => { const stage = dealStageMeta[deal.stage]; return <tr key={deal.id} className={cn("border-b border-border/70 text-[11px] transition hover:bg-foreground/[0.025]", selectedIds.has(deal.id) && "bg-primary/[0.035]")}><td className="px-4 py-2.5"><input type="checkbox" aria-label={`Select ${deal.name}`} checked={selectedIds.has(deal.id)} onChange={() => toggleSelected(deal.id)} className="accent-primary" /></td><td className="py-2.5 pr-4"><button type="button" onClick={() => setDetailDeal(deal)} className="text-left"><span className="block font-medium text-foreground">{deal.name}</span><span className="block text-[9px] text-muted-foreground">{deal.description}</span></button></td><td className="py-2.5 pr-4"><CompanyBrand company={deal.company} className="text-foreground" /></td><td className="py-2.5 pr-4"><span className={cn("rounded border px-2 py-1 text-[9px]", stage.className)}>{stage.label}</span></td><td className="py-2.5 pr-4 font-medium text-foreground">{formatCurrency(deal.value)}</td><td className="py-2.5 pr-4 text-muted-foreground">{formatDate(deal.closeDate)}</td><td className="py-2.5 pr-4"><Avatar className="h-6 w-6 ring-1 ring-border" title={deal.owner}><AvatarFallback className="text-[8px]">{getInitials(deal.owner)}</AvatarFallback></Avatar></td><td className="py-2.5 pr-4 text-[9px] text-muted-foreground">{deal.lastActivity}</td><td className="relative px-4 py-2.5 text-right"><button type="button" aria-label={`Actions for ${deal.name}`} onClick={() => setRowMenuId((current) => current === deal.id ? null : deal.id)} className="grid h-7 w-7 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground"><EllipsisVertical className="h-4 w-4" /></button>{rowMenuId === deal.id ? <div className="absolute right-9 top-7 z-30 w-40 rounded-lg border border-border bg-popover/95 p-1 text-left shadow-floating backdrop-blur-xl"><button type="button" onClick={() => { setDetailDeal(deal); setRowMenuId(null); }} className="block w-full rounded-md px-2.5 py-2 text-[10px] text-foreground hover:bg-foreground/[0.06]">View details</button><button type="button" onClick={() => { setEditingDeal(deal); setRowMenuId(null); }} className="block w-full rounded-md px-2.5 py-2 text-[10px] text-foreground hover:bg-foreground/[0.06]">Edit deal</button><button type="button" disabled={dealStageMeta[deal.stage].isWon || dealStageMeta[deal.stage].isLost} onClick={() => moveNext(deal)} className="block w-full rounded-md px-2.5 py-2 text-[10px] text-foreground hover:bg-foreground/[0.06] disabled:opacity-40">Move to next stage</button><button type="button" onClick={() => deleteDeals(new Set([deal.id]))} className="block w-full rounded-md px-2.5 py-2 text-[10px] text-destructive hover:bg-destructive/10">Delete</button></div> : null}</td></tr>; })}</tbody></table>{pageDeals.length === 0 ? <div className="grid min-h-52 place-items-center p-8 text-center"><div><Search className="mx-auto h-7 w-7 text-muted-foreground" /><p className="mt-3 text-sm font-medium text-foreground">No deals found</p><p className="mt-1 text-xs text-muted-foreground">Adjust your filters or create a new opportunity.</p></div></div> : null}</div>

      <footer className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[10px] text-muted-foreground"><p>Showing {filteredDeals.length ? (currentPage - 1) * pageSize + 1 : 0} to {Math.min(currentPage * pageSize, filteredDeals.length)} of {filteredDeals.length} deals</p><div className="flex items-center gap-1"><button type="button" aria-label="Previous page" disabled={currentPage === 1} onClick={() => setPage((current) => Math.max(1, current - 1))} className="grid h-7 w-7 place-items-center rounded-lg border border-border disabled:opacity-40"><ChevronLeft className="h-3.5 w-3.5" /></button>{Array.from({ length: pageCount }, (_, index) => index + 1).map((number) => <button key={number} type="button" onClick={() => setPage(number)} aria-current={number === currentPage ? "page" : undefined} className={cn("h-7 min-w-7 rounded-lg border px-2", number === currentPage ? "border-primary/35 bg-primary/10 text-primary" : "border-transparent hover:border-border hover:text-foreground")}>{number}</button>)}<button type="button" aria-label="Next page" disabled={currentPage === pageCount} onClick={() => setPage((current) => Math.min(pageCount, current + 1))} className="grid h-7 w-7 place-items-center rounded-lg border border-border disabled:opacity-40"><ChevronRight className="h-3.5 w-3.5" /></button><label className="ml-2 flex items-center gap-2">Rows per page<select value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }} className="rounded-lg border border-border bg-transparent px-2 py-1 text-foreground">{pageSizeOptions.map((size) => <option key={size}>{size}</option>)}</select></label></div></footer>
    </section>

    {editingDeal !== undefined ? <DealDialog deal={editingDeal} onClose={() => setEditingDeal(undefined)} onSave={saveDeal} /> : null}
    {detailDeal ? <DealDetails deal={detailDeal} onClose={() => setDetailDeal(null)} onEdit={() => { setEditingDeal(detailDeal); setDetailDeal(null); }} onWon={() => { changeStage(new Set([detailDeal.id]), wonStageId); setDetailDeal((current) => current ? { ...current, stage: wonStageId } : null); }} /> : null}
  </div>;
}
