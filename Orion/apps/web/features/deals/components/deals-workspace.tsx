"use client";

import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import {
  BarChart3,
  CircleDollarSign,
  Clock3,
  EllipsisVertical,
  Info,
  LayoutList,
  Plus,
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
import { UNKNOWN_STAGE, useCompanies, useContacts, useDealMutations, useDealStages, useDeals, type ApiCompany, type DealFields } from "@/features/crm/api";
import { usePeople } from "@/features/team/api";
import { crmApi } from "@/shared/lib/api-client";
import { useAuthStore } from "@/store/auth-store";
import type { Deal, DealDraft, DealStage } from "../types";
import { BulkButton, BulkSelect, DataTable, type DataTableColumn } from "@/shared/components/data-table";
import { useUndoDelete } from "@/shared/components/data-table/use-undo-delete";
import { AutosaveIndicator } from "@/shared/components/ui/autosave-indicator";
import { FieldError } from "@/shared/components/ui/field-error";
import { useAutosave } from "@/shared/hooks/use-autosave";
import { useFormValidation } from "@/shared/hooks/use-form-validation";
import { maxLength, required, rules } from "@/shared/lib/validators";
import { formatMoney } from "@/shared/lib/money";
import { useDiscardGuard } from "@/shared/hooks/use-discard-guard";

interface Owner { id: string; name: string }

const formatCurrency = (value: number, compact = false) => formatMoney(value, compact);

const DEAL_RULES = {
  name: rules(required("a name for the deal"), maxLength(160, "The deal name")),
  company: rules(maxLength(120, "The company name")),
  value: (value: number) => (!value || value <= 0 ? "Enter a deal value above zero." : value > 1e12 ? "That value looks too large. Check the number of zeros." : null),
};

const trimDeal = (draft: DealDraft): DealDraft => ({ ...draft, name: draft.name.trim(), company: draft.company.trim(), description: draft.description.trim() });

/** The existing company with this name (any case), if there is one. */
function findCompany(companies: ApiCompany[], name: string) {
  const want = name.trim().toLowerCase();
  return want ? companies.find((company) => company.name.trim().toLowerCase() === want) ?? null : null;
}

/** What a deal form sends, given the company it resolved to (undefined: leave the company as it is). */
function dealFields(draft: DealDraft, companyId: string | null | undefined): DealFields {
  return {
    name: draft.name,
    amount: draft.value,
    ...(companyId !== undefined && { company_id: companyId }),
    contact_id: draft.contactId,
    owner_id: draft.ownerId,
    expected_close_date: draft.closeDate || null,
    description: draft.description || null,
  };
}

function DealDialog({ deal, owners, myId, onClose, onSave, onAutosave }: {
  deal: Deal | null; owners: Owner[]; myId: string | null;
  onClose: () => void;
  /** New deal: create it. Editing: the final save when the dialog closes (adds a new company if one was typed). */
  onSave: (draft: DealDraft) => void;
  /** Editing an existing deal: changes save by themselves. */
  onAutosave?: (draft: DealDraft) => Promise<unknown>;
}) {
  const { dealStageOrder, dealStageMeta } = useDealStages();
  const companies = useCompanies().data ?? [];
  const contacts = useContacts().data ?? [];
  const companyListId = useId();
  const [draft, setDraft] = useState<DealDraft>(() => ({
    name: deal?.name ?? "",
    description: deal?.description ?? "",
    company: deal?.company ?? "",
    contactId: deal?.contactId ?? null,
    stage: deal?.stage ?? dealStageOrder[0] ?? "",
    value: deal?.value ?? 0,
    closeDate: deal?.closeDate ?? "",
    ownerId: deal ? deal.ownerId : myId,
  }));
  const pickedCompany = findCompany(companies, draft.company);
  const contactOptions = pickedCompany ? contacts.filter((contact) => contact.company_id === pickedCompany.id || contact.id === draft.contactId) : contacts;
  const isNewCompany = Boolean(draft.company.trim()) && !pickedCompany;
  const requestClose = useDiscardGuard(draft, onClose, { saves: Boolean(onAutosave) });

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") void requestClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [requestClose]);

  const v = useFormValidation(draft, DEAL_RULES, "deal");
  const autosave = useAutosave({
    value: draft,
    enabled: Boolean(onAutosave) && v.isValid,
    save: (value) => onAutosave?.(trimDeal(value)) ?? Promise.resolve(),
    toastOnError: false,
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!v.validateAll()) return;
    onSave(trimDeal(draft));
  }

  return <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby="deal-dialog-title">
    <button type="button" aria-label="Close deal dialog" className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => void requestClose()} />
    <form onSubmit={submit} noValidate className="neon-panel relative z-10 w-full max-w-2xl rounded-2xl p-5 shadow-floating">
      <header className="flex items-start justify-between gap-4"><div><h2 id="deal-dialog-title" className="text-base font-semibold text-foreground">{deal ? "Edit deal" : "Create new deal"}</h2><p className="mt-1 text-xs text-muted-foreground">Capture the commercial details your team needs to forecast accurately.</p></div><button type="button" onClick={() => void requestClose()} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground"><X className="h-4 w-4" /></button></header>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="text-xs font-medium text-muted-foreground">Deal name<input autoFocus value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} {...v.field("name")} placeholder="Enterprise expansion" className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus:border-primary/50 aria-[invalid]:border-destructive/60" /><FieldError id={v.errorId("name")} message={v.error("name")} /></label>
        <label className="text-xs font-medium text-muted-foreground">Company<input list={companyListId} value={draft.company} onChange={(event) => setDraft((current) => ({ ...current, company: event.target.value }))} {...v.field("company")} placeholder="Search or add a company" autoComplete="off" className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus:border-primary/50 aria-[invalid]:border-destructive/60" /><datalist id={companyListId}>{companies.map((company) => <option key={company.id} value={company.name} />)}</datalist>{isNewCompany ? <span className="mt-1 block text-xs text-primary">“{draft.company.trim()}” will be added as a new company.</span> : null}<FieldError id={v.errorId("company")} message={v.error("company")} /></label>
        <label className="text-xs font-medium text-muted-foreground">Contact<select value={draft.contactId ?? ""} onChange={(event) => setDraft((current) => ({ ...current, contactId: event.target.value || null }))} className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none"><option value="">No contact</option>{contactOptions.map((contact) => <option key={contact.id} value={contact.id}>{`${contact.first_name} ${contact.last_name}`.trim() || contact.email || "Unnamed contact"}</option>)}</select></label>
        <label className="text-xs font-medium text-muted-foreground">Description<input value={draft.description} onChange={(event) => setDraft((current) => ({ ...current, description: event.target.value }))} placeholder="What is included in this opportunity?" className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus:border-primary/50" /></label>
        <label className="text-xs font-medium text-muted-foreground">Stage<select value={draft.stage} onChange={(event) => setDraft((current) => ({ ...current, stage: event.target.value as DealStage }))} className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none">{dealStageOrder.map((stage) => <option key={stage} value={stage}>{dealStageMeta[stage].label}</option>)}</select></label>
        <label className="text-xs font-medium text-muted-foreground">Deal value<input type="number" inputMode="decimal" min="1" step="any" value={draft.value || ""} placeholder="e.g. 50000" onChange={(event) => setDraft((current) => ({ ...current, value: Number(event.target.value) }))} {...v.field("value")} className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none aria-[invalid]:border-destructive/60" /><FieldError id={v.errorId("value")} message={v.error("value")} /></label>
        <label className="text-xs font-medium text-muted-foreground">Expected close date<input type="date" value={draft.closeDate} onChange={(event) => setDraft((current) => ({ ...current, closeDate: event.target.value }))} className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none" /></label>
        <label className="text-xs font-medium text-muted-foreground">Owner<select value={draft.ownerId ?? ""} onChange={(event) => setDraft((current) => ({ ...current, ownerId: event.target.value || null }))} className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none"><option value="">Unassigned</option>{owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}</select></label>
      </div>
      {onAutosave ? <footer className="mt-6 flex items-center justify-between gap-2"><AutosaveIndicator status={v.isValid ? autosave.status : "idle"} /><button type="submit" className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold text-primary-foreground">Done</button></footer> : <footer className="mt-6 flex justify-end gap-2"><button type="button" onClick={() => void requestClose()} className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground">Cancel</button><button type="submit" className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold text-primary-foreground">Create deal</button></footer>}
    </form>
  </div>;
}

function DealDetails({ deal, canWin, onClose, onEdit, onWon }: { deal: Deal; canWin: boolean; onClose: () => void; onEdit: () => void; onWon: () => void }) {
  const { dealStageMeta } = useDealStages();
  const stage = dealStageMeta[deal.stage] ?? UNKNOWN_STAGE;
  const facts: Array<[string, string]> = [
    ["Company", deal.company || "—"],
    ["Expected close", deal.closeDate ? formatDate(deal.closeDate) : "Not set"],
    ...(deal.closedAt ? [[stage.isLost ? "Lost on" : "Won on", formatDate(deal.closedAt.slice(0, 10))] as [string, string]] : []),
    ["Owner", deal.owner],
    ["Probability", `${Math.round(stage.probability * 100)}%`],
    ["Weighted value", formatCurrency(deal.value * stage.probability)],
    ["Last activity", deal.lastActivity],
  ];
  return <div className="fixed inset-0 z-50"><button type="button" aria-label="Close deal details" className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} /><aside className="neon-panel absolute bottom-3 right-3 top-3 flex w-[420px] max-w-[calc(100vw-24px)] flex-col rounded-2xl p-5 shadow-floating" aria-label={`${deal.name} details`}>
    <header className="flex items-center justify-between"><span className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Deal overview</span><button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground"><X className="h-4 w-4" /></button></header>
    <div className="mt-6"><span className={cn("rounded border px-2 py-1 text-xs", stage.className)}>{stage.label}</span><h2 className="mt-3 text-xl font-semibold text-foreground">{deal.name}</h2>{deal.description ? <p className="mt-1 whitespace-pre-line text-xs text-muted-foreground">{deal.description}</p> : null}<p className="mt-4 text-3xl font-semibold tracking-tight text-foreground">{formatCurrency(deal.value)}</p></div>
    <dl className="mt-6 grid grid-cols-2 gap-3">{facts.map(([label, value]) => <div key={label} className="orion-glass-control rounded-xl p-3"><dt className="text-xs uppercase tracking-wider text-muted-foreground">{label}</dt><dd className="mt-1 text-xs font-medium text-foreground">{value}</dd></div>)}</dl>
    <div className="mt-auto grid grid-cols-2 gap-2 pt-6"><button type="button" onClick={onEdit} className="rounded-lg border border-border px-3 py-2 text-xs text-foreground hover:bg-foreground/[0.06]">Edit deal</button><button type="button" disabled={stage.isWon || !canWin} title={canWin ? undefined : "This pipeline has no Won stage yet"} onClick={onWon} className="orion-add-widget rounded-lg px-3 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">{stage.isWon ? "Won" : "Mark won"}</button></div>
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
  const wonStageId = dealStageOrder.find((id) => stageMetaById[id]?.isWon) ?? null;
  const initialStage = requestedStage && dealStageOrder.includes(requestedStage) ? requestedStage : "all";
  const requestedOwner = searchParams.get("owner");
  // Real deals from the CRM API (AakaarIO customers: one lifecycle deal each).
  const dealsQuery = useDeals();
  const mutations = useDealMutations();
  const queryClient = useQueryClient();
  const companiesQuery = useCompanies();
  const companies = useMemo(() => companiesQuery.data ?? [], [companiesQuery.data]);
  const companyName = useMemo(() => new Map(companies.map((company) => [company.id, company.name])), [companies]);
  // Teammates for the Owner picker, the same list the Lead form uses.
  const peopleQuery = usePeople();
  const myId = useAuthStore((state) => state.user?.id ?? null);
  const myName = useAuthStore((state) => state.user?.fullName ?? "Me");
  const owners = useMemo<Owner[]>(() => {
    const list = (peopleQuery.data ?? []).map((person) => ({ id: person.id, name: person.id === myId ? `${person.name} (me)` : person.name }));
    if (myId && !list.some((owner) => owner.id === myId)) list.unshift({ id: myId, name: `${myName} (me)` });
    return list;
  }, [peopleQuery.data, myId, myName]);
  const ownerName = useMemo(() => new Map(owners.map((owner) => [owner.id, owner.name])), [owners]);
  const deals = useMemo<Deal[]>(
    () =>
      (dealsQuery.data ?? []).map((row) => ({
        id: row.id,
        name: row.name,
        description: row.description ?? "",
        companyId: row.company_id,
        company: row.company_id ? companyName.get(row.company_id) ?? "" : "",
        contactId: row.contact_id,
        stage: row.stage_id,
        value: Number(row.amount),
        closeDate: row.expected_close_date ?? "",
        closedAt: row.closed_at,
        ownerId: row.owner_id,
        owner: row.owner_id ? ownerName.get(row.owner_id) ?? "Teammate" : "Unassigned",
        lastActivity: `Updated ${formatDate(row.updated_at.slice(0, 10))}`,
        createdAt: row.created_at,
      })),
    [dealsQuery.data, companyName, ownerName],
  );
  const [view, setView] = useState<"pipeline" | "list">("pipeline");
  const [stageFilter, setStageFilter] = useState<DealStage | "all">(initialStage);
  const initialOwner = requestedOwner === "Me" ? ownerName.get(myId ?? "") ?? null : requestedOwner || null;
  const [minimumValue, setMinimumValue] = useState(0);
  const { hidden, remove } = useUndoDelete();
  const [rowMenuId, setRowMenuId] = useState<string | null>(null);
  const [editingDeal, setEditingDeal] = useState<Deal | null | undefined>(undefined);
  const [detailDeal, setDetailDeal] = useState<Deal | null>(null);
  // a link (or a search result) can open one deal: /deals?deal=<id>
  const requestedDeal = searchParams.get("deal");
  const [linkOpened, setLinkOpened] = useState<string | null>(null);
  if (requestedDeal && linkOpened !== requestedDeal) {
    // React's "adjust state when a prop changes" pattern: once the deal has loaded
    const found = deals.find((deal) => deal.id === requestedDeal);
    if (found) { setLinkOpened(requestedDeal); setDetailDeal(found); }
  }

  const pipelineValue = useMemo(() => deals.reduce((sum, deal) => sum + deal.value, 0), [deals]);
  const weightedValue = useMemo(() => deals.reduce((sum, deal) => sum + deal.value * dealStageMeta[deal.stage].probability, 0), [deals, dealStageMeta]);
  const wonCount = deals.filter((deal) => dealStageMeta[deal.stage].isWon).length;
  const created = deals.map((deal) => deal.createdAt);
  const closedWon = deals.filter((deal) => dealStageMeta[deal.stage].isWon && deal.createdAt && deal.closedAt);
  const cycleDays = closedWon.length
    ? Math.round(closedWon.reduce((sum, deal) => sum + Math.max(0, (new Date(deal.closedAt as string).getTime() - new Date(deal.createdAt as string).getTime()) / 86_400_000), 0) / closedWon.length)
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

  const tableRows = useMemo(
    () => deals
      .filter((deal) => !hidden.has(deal.id))
      .filter((deal) => stageFilter === "all" || deal.stage === stageFilter)
      .filter((deal) => deal.value >= minimumValue),
    [deals, hidden, minimumValue, stageFilter],
  );

  const columns = useMemo<Array<DataTableColumn<Deal>>>(() => [
    {
      id: "name", header: "Deal", headerClassName: "min-w-52",
      sortValue: (deal) => deal.name.toLowerCase(), searchValue: (deal) => `${deal.name} ${deal.description}`,
      cell: (deal) => <span><span className="block font-medium text-foreground">{deal.name}</span><span className="block text-xs text-muted-foreground">{deal.description}</span></span>,
    },
    {
      id: "company", header: "Company", headerClassName: "min-w-40",
      sortValue: (deal) => deal.company.toLowerCase(), searchValue: (deal) => deal.company,
      cell: (deal) => deal.company ? <CompanyBrand company={deal.company} className="text-foreground" /> : <span className="text-muted-foreground">—</span>,
    },
    {
      id: "stage", header: "Stage", sortValue: (deal) => dealStageOrder.indexOf(deal.stage),
      cell: (deal) => <span className={cn("rounded border px-2 py-1 text-xs", dealStageMeta[deal.stage].className)}>{dealStageMeta[deal.stage].label}</span>,
    },
    { id: "value", header: "Value", sortValue: (deal) => deal.value, cell: (deal) => <span className="font-medium tabular-nums text-foreground">{formatCurrency(deal.value)}</span> },
    { id: "closeDate", header: "Close date", sortValue: (deal) => deal.closeDate, cell: (deal) => <span className="text-muted-foreground">{deal.closeDate ? formatDate(deal.closeDate) : "—"}</span> },
    {
      id: "owner", header: "Owner", sortValue: (deal) => deal.owner, searchValue: (deal) => deal.owner,
      filter: { value: (deal) => deal.owner, options: ["Unassigned", ...owners.map((owner) => owner.name)].map((owner) => ({ value: owner, label: owner })) },
      cell: (deal) => <span className="flex items-center gap-2 text-muted-foreground"><Avatar className="h-6 w-6 ring-1 ring-border"><AvatarFallback className="text-xs">{getInitials(deal.owner)}</AvatarFallback></Avatar>{deal.owner}</span>,
    },
    { id: "activity", header: "Last activity", headerClassName: "min-w-44", cell: (deal) => <span className="text-muted-foreground">{deal.lastActivity}</span> },
  ], [dealStageMeta, dealStageOrder, owners]);

  function setStage(stage: DealStage | "all") {
    setStageFilter(stage);
    const params = new URLSearchParams(window.location.search);
    if (stage === "all") params.delete("stage"); else params.set("stage", stage);
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`);
  }

  /** The company id for a typed name: an existing company, a new one (only when `create`), null for none,
   *  or undefined to leave the deal's company as it is. */
  async function companyFor(name: string, create: boolean): Promise<string | null | undefined> {
    if (!name.trim()) return null;
    const found = findCompany(companies, name);
    if (found) return found.id;
    if (!create) return undefined; // still typing a new name: don't add a company on every keystroke
    try {
      const made = await crmApi<ApiCompany>("/api/v1/companies", { method: "POST", body: { name: name.trim(), status: "prospect" } });
      void queryClient.invalidateQueries({ queryKey: ["crm", "companies"] });
      return made.id;
    } catch {
      toast.error(`Couldn't add the company “${name.trim()}”. The deal was saved without it.`);
      return undefined;
    }
  }

  // the stage each open deal was last saved with, so autosave only moves it once
  const savedStage = useRef<Record<string, string>>({});
  async function moveStage(deal: Deal, stage: string) {
    const from = savedStage.current[deal.id] ?? deal.stage;
    if (stage && stage !== from) {
      await mutations.transition.mutateAsync({ id: deal.id, stage_id: stage, lost_reason: dealStageMeta[stage].isLost ? "Marked lost" : undefined });
      savedStage.current[deal.id] = stage;
    }
  }
  /** Quiet save from the edit dialog; failures roll back with the mutation's own toast. */
  async function autosaveDeal(deal: Deal, draft: DealDraft) {
    await mutations.update.mutateAsync({ id: deal.id, ...dealFields(draft, await companyFor(draft.company, false)) });
    await moveStage(deal, draft.stage);
  }

  async function saveDeal(draft: DealDraft) {
    const editing = editingDeal;
    setEditingDeal(undefined);
    if (editing) {
      // the final save: every field, plus a new company if one was typed
      try {
        await mutations.update.mutateAsync({ id: editing.id, ...dealFields(draft, await companyFor(draft.company, true)) });
        await moveStage(editing, draft.stage);
        toast.success("Deal saved");
      } catch { /* the mutation's own toast says what failed */ }
      return;
    }
    const companyId = await companyFor(draft.company, true);
    mutations.create.mutate(
      { ...dealFields(draft, companyId), name: draft.name, amount: draft.value, stage_id: draft.stage || dealStageOrder[0] },
      { onSuccess: () => toast.success("Deal created") },
    );
  }

  function deleteDeals(ids: string[]) {
    setRowMenuId(null);
    setDetailDeal(null);
    // rows hide at once; the delete is sent when the Undo toast closes
    remove(ids, {
      noun: ["deal", "deals"],
      commit: (list) => Promise.allSettled(list.map((id) => mutations.remove.mutateAsync(id))),
    });
  }
  async function changeStage(ids: string[], stage: DealStage) {
    const results = await Promise.allSettled(ids.map((id) => mutations.transition.mutateAsync({ id, stage_id: stage, lost_reason: dealStageMeta[stage].isLost ? "Marked lost" : undefined })));
    const ok = results.every((r) => r.status === "fulfilled");
    if (ok) toast.success(`${ids.length} deal${ids.length === 1 ? "" : "s"} moved to ${dealStageMeta[stage].label}`);
    return ok;
  }
  async function markWon(deal: Deal) {
    if (!wonStageId) return;
    setDetailDeal({ ...deal, stage: wonStageId, closedAt: new Date().toISOString() });
    // the panel goes back to how it was if the server refuses
    if (!(await changeStage([deal.id], wonStageId))) setDetailDeal((current) => (current?.id === deal.id ? deal : current));
  }
  function moveNext(deal: Deal) { const index = dealStageOrder.indexOf(deal.stage); const next = dealStageOrder[Math.min(index + 1, dealStageOrder.length - 1)]; void changeStage([deal.id], next); setRowMenuId(null); }

  return <div className="space-y-3">
    <header className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2"><h1 className="text-xl font-semibold tracking-tight text-foreground">Deals</h1><Info className="h-3.5 w-3.5 text-muted-foreground" /></div><p className="mt-0.5 text-xs text-muted-foreground">Track and manage your deals across every stage of the sales pipeline.</p></div><div className="flex items-center gap-2"><div className="orion-glass-control flex rounded-lg p-0.5"><button type="button" onClick={() => setView("pipeline")} aria-pressed={view === "pipeline"} className={cn("flex h-7 items-center gap-1.5 rounded-md px-3 text-xs text-muted-foreground", view === "pipeline" && "bg-primary/12 text-primary")}><BarChart3 className="h-3.5 w-3.5" />Pipeline</button><button type="button" onClick={() => setView("list")} aria-pressed={view === "list"} className={cn("flex h-7 items-center gap-1.5 rounded-md px-3 text-xs text-muted-foreground", view === "list" && "bg-primary/12 text-primary")}><LayoutList className="h-3.5 w-3.5" />List</button></div><button type="button" onClick={() => setEditingDeal(null)} className="orion-add-widget flex h-8 items-center gap-2 rounded-lg px-3.5 text-xs font-semibold text-primary-foreground"><Plus className="h-3.5 w-3.5" />New Deal</button></div></header>

    <section className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6" aria-label="Deal metrics">{metrics.map((metric) => <KpiCard key={metric.id} label={metric.label} value={metric.value} note={metric.note} spark={metric.spark} icon={metric.icon} tone={metric.tone} />)}</section>

    <section className="orion-panel overflow-visible">
      {view === "pipeline" ? <div className="grid grid-cols-2 border-b border-border md:grid-cols-3 xl:grid-flow-col xl:auto-cols-fr xl:grid-cols-none">{stageSummaries.map((summary) => { const meta = dealStageMeta[summary.stage]; return <button key={summary.stage} type="button" onClick={() => setStage(stageFilter === summary.stage ? "all" : summary.stage)} aria-pressed={stageFilter === summary.stage} className={cn("relative border-r border-border px-4 py-3 text-left last:border-r-0 hover:bg-foreground/[0.025]", stageFilter === summary.stage && "bg-foreground/[0.035]")}><span className="flex items-center gap-2 text-xs font-medium text-foreground"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: meta.color }} />{meta.label}</span><div className="mt-2 flex items-center justify-between text-xs text-muted-foreground"><span>{summary.count} deals</span><span>{formatCurrency(summary.value, true)}</span></div><span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full opacity-70" style={{ backgroundColor: meta.color }} /></button>; })}</div> : null}

      <DataTable
          urlState="deals"
        label="Deals"
        rows={tableRows}
        columns={columns}
        getRowId={(deal) => deal.id}
        getRowLabel={(deal) => deal.name}
        loading={dealsQuery.isLoading}
        error={dealsQuery.error}
        onRetry={() => void dealsQuery.refetch()}
        onOpen={setDetailDeal}
        resetKey={stageFilter}
        initialSort={{ id: "closeDate", direction: "asc" }}
        initialFilters={initialOwner ? { owner: initialOwner } : undefined}
        pageSize={8}
        pageSizeOptions={[8, 20, 50]}
        minWidth={980}
        searchPlaceholder="Search deals, companies, owners…"
        toolbar={<>
          <label className="contents"><span className="sr-only">Stage</span>
            <select value={stageFilter} onChange={(event) => setStage(event.target.value as DealStage | "all")} className={cn("orion-glass-control h-9 rounded-lg px-3 text-sm text-foreground", stageFilter !== "all" && "border-primary/40 text-primary")}>
              <option value="all">All stages</option>{dealStageOrder.map((stage) => <option key={stage} value={stage}>{dealStageMeta[stage].label}</option>)}
            </select>
          </label>
          <label className="contents"><span className="sr-only">Minimum value</span>
            <select value={minimumValue} onChange={(event) => setMinimumValue(Number(event.target.value))} className={cn("orion-glass-control h-9 rounded-lg px-3 text-sm text-foreground", minimumValue > 0 && "border-primary/40 text-primary")}>
              {[0, 10000, 50000, 100000, 500000, 1000000].map((value) => <option key={value} value={value}>{value ? `${formatCurrency(value, true)}+` : "Any value"}</option>)}
            </select>
          </label>
        </>}
        empty={{
          title: "No deals yet",
          body: "Create your first deal to start tracking your pipeline.",
          action: <button type="button" onClick={() => setEditingDeal(null)} className="orion-add-widget flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-primary-foreground active:scale-[0.98]"><Plus className="h-4 w-4" />New deal</button>,
        }}
        bulkActions={(selected, clear) => {
          const ids = selected.map((deal) => deal.id);
          return <>
            <BulkSelect label="Move to stage" options={dealStageOrder.map((stage) => ({ value: stage, label: dealStageMeta[stage].label }))} onChange={(stage) => { clear(); void changeStage(ids, stage); }} />
            <BulkButton tone="danger" onClick={() => { clear(); deleteDeals(ids); }}><Trash2 className="h-4 w-4" />Delete</BulkButton>
          </>;
        }}
        rowActions={(deal) => <>
          <button type="button" aria-label={`Actions for ${deal.name}`} aria-expanded={rowMenuId === deal.id} onClick={() => setRowMenuId((current) => current === deal.id ? null : deal.id)} className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground"><EllipsisVertical className="h-4 w-4" /></button>
          {rowMenuId === deal.id ? <div className="absolute right-12 top-2 z-30 w-48 rounded-lg border border-border bg-popover p-1 text-left shadow-floating">
            <button type="button" onClick={() => { setDetailDeal(deal); setRowMenuId(null); }} className="block w-full rounded-md px-3 py-2 text-sm text-foreground hover:bg-foreground/[0.06]">View details</button>
            <button type="button" onClick={() => { setEditingDeal(deal); setRowMenuId(null); }} className="block w-full rounded-md px-3 py-2 text-sm text-foreground hover:bg-foreground/[0.06]">Edit deal</button>
            <button type="button" disabled={dealStageMeta[deal.stage].isWon || dealStageMeta[deal.stage].isLost} onClick={() => moveNext(deal)} className="block w-full rounded-md px-3 py-2 text-sm text-foreground hover:bg-foreground/[0.06] disabled:opacity-40">Move to next stage</button>
            <button type="button" onClick={() => deleteDeals([deal.id])} className="block w-full rounded-md px-3 py-2 text-sm text-destructive hover:bg-destructive/10">Delete</button>
          </div> : null}
        </>}
      />
    </section>

    {editingDeal !== undefined ? <DealDialog deal={editingDeal} owners={owners} myId={myId} onClose={() => setEditingDeal(undefined)} onSave={(draft) => void saveDeal(draft)} onAutosave={editingDeal ? (draft) => autosaveDeal(editingDeal, draft) : undefined} /> : null}
    {detailDeal ? <DealDetails deal={detailDeal} canWin={Boolean(wonStageId)} onClose={() => setDetailDeal(null)} onEdit={() => { setEditingDeal(detailDeal); setDetailDeal(null); }} onWon={() => void markWon(detailDeal)} /> : null}
  </div>;
}
