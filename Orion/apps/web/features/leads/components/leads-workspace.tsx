"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import {
  CheckCircle2,
  CircleUserRound,
  EllipsisVertical,
  Phone,
  Plus,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";
import { CompanyBrand } from "@/shared/components/company-brand";
import { KpiCard, thisMonthNote, weeklyCounts } from "@/shared/components/ui/kpi-card";
import { cn, formatDate, getInitials } from "@/shared/lib/utils";
import {
  type ApiLead,
  fullName,
  leadStatusToApi,
  leadStatusToUi,
  splitName,
  useLeadMutations,
  useLeads,
} from "@/features/crm/api";
import type {
  Lead,
  LeadColumn,
  LeadDraft,
  LeadSource,
  LeadStatus,
} from "../types";
import { useAuthStore } from "@/store/auth-store";
import { usePeople } from "@/features/team/api";
import { BulkButton, BulkSelect, DataTable, type DataTableColumn } from "@/shared/components/data-table";
import { useUndoDelete } from "@/shared/components/data-table/use-undo-delete";
import { AutosaveIndicator } from "@/shared/components/ui/autosave-indicator";
import { FieldError } from "@/shared/components/ui/field-error";
import { useAutosave } from "@/shared/hooks/use-autosave";
import { useFormValidation } from "@/shared/hooks/use-form-validation";
import { email, maxLength, required, rules } from "@/shared/lib/validators";

const PAGE_SIZE = 8;

const statusMeta: Record<LeadStatus, { label: string; className: string }> = {
  new: { label: "New", className: "border-primary/25 bg-primary/10 text-primary" },
  contacted: { label: "Contacted", className: "border-info/25 bg-info/10 text-info" },
  qualified: { label: "Qualified", className: "border-warning/25 bg-warning/10 text-warning" },
  converted: { label: "Converted", className: "border-[#9b7cff]/25 bg-[#9b7cff]/10 text-[#b9a7ff]" },
  lost: { label: "Lost", className: "border-destructive/25 bg-destructive/10 text-destructive" },
};

const statusTabs: Array<{ id: LeadStatus | "all"; label: string }> = [
  { id: "all", label: "All Leads" },
  { id: "new", label: "New" },
  { id: "contacted", label: "Contacted" },
  { id: "qualified", label: "Qualified" },
  { id: "converted", label: "Converted" },
  { id: "lost", label: "Lost" },
];

const DEFAULT_SOURCES: LeadSource[] = ["AakaarIO", "Website", "LinkedIn", "Referral", "Cold Call", "Event"];

/** The usual sources plus any your leads already have (imports, AakaarIO, automations). */
function sourcesOf(leads: Lead[]): LeadSource[] {
  const seen = new Set<string>(DEFAULT_SOURCES);
  for (const lead of leads) if (lead.source) seen.add(lead.source);
  return [...seen];
}

type Owner = { id: string; name: string };

const columnLabels: Record<LeadColumn, string> = {
  company: "Company",
  status: "Status",
  score: "Lead Score",
  source: "Source",
  owner: "Owner",
  createdAt: "Created At",
};

const stats: Array<{
  id: LeadStatus | "all";
  label: string;
  icon: typeof CircleUserRound;
  tone: string;
}> = [
  { id: "all", label: "Total Leads", icon: CircleUserRound, tone: "text-primary border-primary/25 bg-primary/10" },
  { id: "new", label: "New Leads", icon: UserPlus, tone: "text-success border-success/25 bg-success/10" },
  { id: "contacted", label: "Contacted", icon: Phone, tone: "text-info border-info/25 bg-info/10" },
  { id: "qualified", label: "Qualified", icon: SlidersHorizontal, tone: "text-warning border-warning/25 bg-warning/10" },
  { id: "converted", label: "Converted", icon: CheckCircle2, tone: "text-[#b9a7ff] border-[#9b7cff]/25 bg-[#9b7cff]/10" },
];

function scoreMeta(score: number) {
  if (score >= 75) return { label: "High", className: "bg-success/10 text-success" };
  if (score >= 45) return { label: "Medium", className: "bg-warning/10 text-warning" };
  return { label: "Low", className: "bg-destructive/10 text-destructive" };
}

const LEAD_RULES = {
  name: rules(required("the lead's name"), maxLength(120, "The name")),
  email: rules(required("an email address"), email),
  company: rules(required("the company name"), maxLength(120, "The company name")),
};

const trimLead = (draft: LeadDraft): LeadDraft => ({ ...draft, name: draft.name.trim(), email: draft.email.trim(), company: draft.company.trim() });

function LeadDialog({ lead, sources, owners, onClose, onSave, onAutosave }: {
  lead: Lead | null; sources: LeadSource[]; owners: Owner[]; onClose: () => void; onSave: (draft: LeadDraft) => void;
  /** Editing an existing lead: changes save by themselves. */
  onAutosave?: (draft: LeadDraft) => Promise<unknown>;
}) {
  const [draft, setDraft] = useState<LeadDraft>(() => ({
    name: lead?.name ?? "",
    email: lead?.email ?? "",
    company: lead?.company ?? "",
    status: lead?.status ?? "new",
    score: lead?.score ?? 50,
    source: lead?.source ?? "Website",
    ownerId: lead?.ownerId ?? null,
  }));

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [onClose]);

  const v = useFormValidation(draft, LEAD_RULES, "lead");
  const autosave = useAutosave({
    value: draft,
    enabled: Boolean(onAutosave) && v.isValid,
    save: (value) => onAutosave?.(trimLead(value)) ?? Promise.resolve(),
    toastOnError: false,
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!v.validateAll()) return;
    if (onAutosave) onClose();
    else onSave(trimLead(draft));
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby="lead-dialog-title">
      <button type="button" aria-label="Close lead dialog" className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <form onSubmit={submit} noValidate className="neon-panel relative z-10 w-full max-w-xl rounded-2xl p-5 shadow-floating">
        <header className="flex items-start justify-between gap-4">
          <div>
            <h2 id="lead-dialog-title" className="text-base font-semibold text-foreground">{lead ? "Edit lead" : "Add new lead"}</h2>
            <p className="mt-1 text-xs text-muted-foreground">Keep contact and qualification details accurate for your sales team.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground transition hover:bg-foreground/[0.07] hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="text-xs font-medium text-muted-foreground">Full name
            <input autoFocus value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} {...v.field("name")} className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus:border-primary/50 aria-[invalid]:border-destructive/60" placeholder="Jane Smith" />
            <FieldError id={v.errorId("name")} message={v.error("name")} />
          </label>
          <label className="text-xs font-medium text-muted-foreground">Work email
            <input type="email" value={draft.email} onChange={(event) => setDraft((current) => ({ ...current, email: event.target.value }))} {...v.field("email")} className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus:border-primary/50 aria-[invalid]:border-destructive/60" placeholder="jane@company.com" />
            <FieldError id={v.errorId("email")} message={v.error("email")} />
          </label>
          <label className="text-xs font-medium text-muted-foreground">Company
            <input value={draft.company} onChange={(event) => setDraft((current) => ({ ...current, company: event.target.value }))} {...v.field("company")} className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus:border-primary/50 aria-[invalid]:border-destructive/60" placeholder="Apple" />
            <FieldError id={v.errorId("company")} message={v.error("company")} />
          </label>
          <label className="text-xs font-medium text-muted-foreground">Source
            <select value={draft.source} onChange={(event) => setDraft((current) => ({ ...current, source: event.target.value as LeadSource }))} className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus:border-primary/50">
              {sources.map((source) => <option key={source} value={source}>{source}</option>)}
            </select>
          </label>
          <label className="text-xs font-medium text-muted-foreground">Status
            <select value={draft.status} onChange={(event) => setDraft((current) => ({ ...current, status: event.target.value as LeadStatus }))} className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus:border-primary/50">
              {Object.entries(statusMeta).map(([id, meta]) => <option key={id} value={id}>{meta.label}</option>)}
            </select>
          </label>
          <label className="text-xs font-medium text-muted-foreground">Owner
            <select value={draft.ownerId ?? ""} onChange={(event) => setDraft((current) => ({ ...current, ownerId: event.target.value || null }))} className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus:border-primary/50">
              <option value="">Unassigned</option>
              {owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}
            </select>
          </label>
          <label className="text-xs font-medium text-muted-foreground">Lead score: {draft.score}
            <input type="range" min="0" max="100" value={draft.score} onChange={(event) => setDraft((current) => ({ ...current, score: Number(event.target.value) }))} className="mt-3 w-full accent-primary" />
          </label>
        </div>

        {onAutosave ? (
          <footer className="mt-6 flex items-center justify-between gap-2">
            <AutosaveIndicator status={v.isValid ? autosave.status : "idle"} />
            <button type="submit" className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold text-primary-foreground transition hover:brightness-110">Done</button>
          </footer>
        ) : (
          <footer className="mt-6 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground transition hover:bg-foreground/[0.05] hover:text-foreground">Cancel</button>
            <button type="submit" className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold text-primary-foreground transition hover:brightness-110">Create lead</button>
          </footer>
        )}
      </form>
    </div>
  );
}

function LeadDetails({ lead, onClose, onEdit }: { lead: Lead; onClose: () => void; onEdit: () => void }) {
  const score = scoreMeta(lead.score);
  return (
    <div className="fixed inset-0 z-50">
      <button type="button" aria-label="Close lead details" className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <aside className="neon-panel absolute bottom-3 right-3 top-3 flex w-[400px] max-w-[calc(100vw-24px)] flex-col rounded-2xl p-5 shadow-floating" aria-label={`${lead.name} details`}>
        <header className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Lead profile</span>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground"><X className="h-4 w-4" /></button>
        </header>
        <div className="mt-6 flex items-center gap-3">
          <Avatar className="h-12 w-12 ring-1 ring-primary/30"><AvatarFallback>{getInitials(lead.name)}</AvatarFallback></Avatar>
          <div className="min-w-0"><h2 className="truncate text-lg font-semibold text-foreground">{lead.name}</h2><p className="truncate text-xs text-muted-foreground">{lead.email}</p></div>
        </div>
        <dl className="mt-6 grid grid-cols-2 gap-3">
          {[
            ["Company", lead.company], ["Status", statusMeta[lead.status].label], ["Lead score", `${lead.score} · ${score.label}`],
            ["Source", lead.source], ["Owner", lead.owner], ["Created", formatDate(lead.createdAt)],
          ].map(([label, value]) => <div key={label} className="orion-glass-control rounded-xl p-3"><dt className="text-xs uppercase tracking-wider text-muted-foreground">{label}</dt><dd className="mt-1 text-sm font-medium text-foreground">{value}</dd></div>)}
        </dl>
        <div className="mt-auto grid grid-cols-2 gap-2 pt-6">
          {lead.email ? (
            <a href={`mailto:${encodeURIComponent(lead.email)}`} className="rounded-lg border border-border px-3 py-2 text-center text-xs text-foreground transition hover:bg-foreground/[0.06]">Send email</a>
          ) : (
            <button type="button" disabled title="This lead has no email address" className="rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground opacity-60">Send email</button>
          )}
          <button type="button" onClick={onEdit} className="orion-add-widget rounded-lg px-3 py-2 text-xs font-semibold text-primary-foreground">Edit lead</button>
        </div>
      </aside>
    </div>
  );
}

export function LeadsWorkspace() {
  const searchParams = useSearchParams();
  const requestedStatus = searchParams.get("status");
  const requestedSource = searchParams.get("source");
  const myId = useAuthStore((state) => state.user?.id ?? null);
  // Real CRM data (AakaarIO customers arrive here through the ingest pipeline).
  const leadsQuery = useLeads();
  const mutations = useLeadMutations();
  // Teammates' names for the Owner column; without permission to list the team,
  // you still see yourself by name and others as "Teammate".
  const peopleQuery = usePeople();
  const myName = useAuthStore((state) => state.user?.fullName ?? "Me");
  const owners = useMemo<Owner[]>(() => {
    const list = (peopleQuery.data ?? []).map((person) => ({ id: person.id, name: person.id === myId ? `${person.name} (me)` : person.name }));
    if (myId && !list.some((owner) => owner.id === myId)) list.unshift({ id: myId, name: `${myName} (me)` });
    return list;
  }, [peopleQuery.data, myId, myName]);
  const ownerName = useMemo(() => new Map(owners.map((owner) => [owner.id, owner.name])), [owners]);
  const { hidden, remove } = useUndoDelete();
  const leads = useMemo<Lead[]>(
    () =>
      (leadsQuery.data ?? []).map((row) => ({
        id: row.id,
        name: fullName(row.first_name, row.last_name),
        email: row.email ?? "",
        company: row.company_name ?? "",
        status: leadStatusToUi(row.status),
        score: row.score,
        source: (row.source === "aakaario" ? "AakaarIO" : row.source ?? "Website") as LeadSource,
        owner: row.owner_id ? ownerName.get(row.owner_id) ?? "Teammate" : "Unassigned",
        ownerId: row.owner_id ?? null,
        createdAt: row.created_at.slice(0, 10),
      })),
    [leadsQuery.data, ownerName],
  );
  const sources = useMemo(() => sourcesOf(leads), [leads]);
  const [activeStatus, setActiveStatus] = useState<LeadStatus | "all">(
    statusTabs.some((item) => item.id === requestedStatus) ? requestedStatus as LeadStatus : "all",
  );
  const [minimumScore, setMinimumScore] = useState(0);
  const [rowMenuId, setRowMenuId] = useState<string | null>(null);
  const [editingLead, setEditingLead] = useState<Lead | null | undefined>(undefined);
  const [detailLead, setDetailLead] = useState<Lead | null>(null);

  const tableRows = useMemo(
    () =>
      leads
        .filter((lead) => !hidden.has(lead.id))
        .filter((lead) => activeStatus === "all" || lead.status === activeStatus)
        .filter((lead) => lead.score >= minimumScore),
    [activeStatus, hidden, leads, minimumScore],
  );

  const columns = useMemo<Array<DataTableColumn<Lead>>>(() => [
    {
      id: "name", header: "Lead", hideable: false, headerClassName: "min-w-52",
      sortValue: (lead) => lead.name.toLowerCase(),
      searchValue: (lead) => `${lead.name} ${lead.email}`,
      cell: (lead) => <span className="flex items-center gap-2.5"><Avatar className="h-8 w-8 ring-1 ring-border"><AvatarFallback className="text-xs">{getInitials(lead.name)}</AvatarFallback></Avatar><span className="min-w-0"><span className="block truncate font-medium text-foreground">{lead.name}</span><span className="block truncate text-xs text-muted-foreground">{lead.email}</span></span></span>,
    },
    {
      id: "company", header: columnLabels.company, headerClassName: "min-w-40",
      sortValue: (lead) => lead.company.toLowerCase(), searchValue: (lead) => lead.company,
      cell: (lead) => <CompanyBrand company={lead.company} />,
    },
    {
      id: "status", header: columnLabels.status, sortValue: (lead) => lead.status,
      cell: (lead) => <span className={cn("rounded border px-2 py-1 text-xs", statusMeta[lead.status].className)}>{statusMeta[lead.status].label}</span>,
    },
    {
      id: "score", header: columnLabels.score, sortValue: (lead) => lead.score,
      cell: (lead) => { const score = scoreMeta(lead.score); return <span className="flex items-center gap-2 text-foreground"><span className="w-6 text-right tabular-nums">{lead.score}</span><span className={cn("rounded px-1.5 py-0.5 text-xs", score.className)}>{score.label}</span></span>; },
    },
    {
      id: "source", header: columnLabels.source, sortValue: (lead) => lead.source,
      filter: { value: (lead) => lead.source, options: sources.map((item) => ({ value: item, label: item })) },
      cell: (lead) => <span className="text-muted-foreground">{lead.source}</span>,
    },
    {
      id: "owner", header: columnLabels.owner, sortValue: (lead) => lead.owner, searchValue: (lead) => lead.owner,
      filter: { value: (lead) => lead.owner, options: [...new Set(leads.map((lead) => lead.owner))].sort().map((item) => ({ value: item, label: item })) },
      cell: (lead) => <span className="flex items-center gap-2 text-muted-foreground"><Avatar className="h-6 w-6 ring-1 ring-border"><AvatarFallback className="text-xs">{getInitials(lead.owner)}</AvatarFallback></Avatar>{lead.owner}</span>,
    },
    {
      id: "createdAt", header: columnLabels.createdAt, sortValue: (lead) => lead.createdAt,
      cell: (lead) => <span className="text-muted-foreground">{formatDate(lead.createdAt)}</span>,
    },
  ], [leads, sources]);

  function changeStatus(status: LeadStatus | "all") {
    setActiveStatus(status);
  }

  async function saveLead(draft: LeadDraft) {
    const body = {
      ...splitName(draft.name),
      email: draft.email || null,
      company_name: draft.company || null,
      score: draft.score,
      source: draft.source === "AakaarIO" ? "aakaario" : draft.source,
      owner_id: draft.ownerId,
    };
    // the list updates at once; a failed save rolls back with its own toast
    if (editingLead) {
      mutations.update.mutate(
        { id: editingLead.id, ...body, status: leadStatusToApi(draft.status) },
        { onSuccess: () => toast.success("Lead updated") },
      );
    } else {
      mutations.create.mutate(body, {
        onSuccess: (created) => {
          if (draft.status !== "new") mutations.update.mutate({ id: created.id, status: leadStatusToApi(draft.status) });
          toast.success("Lead created");
        },
      });
    }
    setEditingLead(undefined);
  }

  /** Quiet save from the edit dialog; a failure rolls back with the mutation's own toast. */
  function autosaveLead(id: string, draft: LeadDraft) {
    return mutations.update.mutateAsync({
      id,
      ...splitName(draft.name),
      email: draft.email || null,
      company_name: draft.company || null,
      score: draft.score,
      source: draft.source === "AakaarIO" ? "aakaario" : draft.source,
      owner_id: draft.ownerId,
      status: leadStatusToApi(draft.status),
    });
  }

  function deleteLeads(ids: string[]) {
    setRowMenuId(null);
    setDetailLead(null);
    // rows hide at once; the delete is sent when the Undo toast closes
    remove(ids, {
      noun: ["lead", "leads"],
      commit: (list) => Promise.allSettled(list.map((id) => mutations.remove.mutateAsync(id))),
    });
  }

  async function updateMany(ids: string[], patch: Partial<ApiLead>, done: string) {
    const results = await Promise.allSettled(ids.map((id) => mutations.update.mutateAsync({ id, ...patch })));
    if (results.every((r) => r.status === "fulfilled")) toast.success(`${ids.length} lead${ids.length === 1 ? "" : "s"} ${done}`);
  }

  return (
    <div className="space-y-3">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-xl font-semibold tracking-tight text-foreground">Leads</h1><p className="mt-0.5 text-sm text-muted-foreground">Capture, qualify, and convert your sales pipeline.</p></div>
        <button type="button" onClick={() => setEditingLead(null)} className="orion-add-widget flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-primary-foreground transition hover:brightness-110 active:scale-[0.98]"><Plus className="h-4 w-4" />Add lead</button>
      </header>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5" aria-label="Lead metrics">
        {stats.map((stat) => {
          const rows = stat.id === "all" ? leads : leads.filter((lead) => lead.status === stat.id);
          const dates = rows.map((lead) => lead.createdAt);
          return <KpiCard key={stat.id} label={stat.label} value={rows.length.toLocaleString()} note={thisMonthNote(dates)}
            spark={weeklyCounts(dates)} icon={stat.icon} tone={stat.tone} active={activeStatus === stat.id}
            onClick={() => changeStatus(stat.id)} className="last:col-span-2 md:last:col-span-1" />;
        })}
      </section>

      <section className="orion-panel overflow-visible">
        <div className="flex min-w-0 gap-6 overflow-x-auto border-b border-border px-4" role="tablist" aria-label="Lead status">
          {statusTabs.map((tab) => <button key={tab.id} type="button" role="tab" aria-selected={activeStatus === tab.id} onClick={() => changeStatus(tab.id)} className={cn("relative shrink-0 py-3 text-sm text-muted-foreground transition hover:text-foreground", activeStatus === tab.id && "text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-primary")}>{tab.label}</button>)}
        </div>

        <DataTable
          label="Leads"
          rows={tableRows}
          columns={columns}
          getRowId={(lead) => lead.id}
          getRowLabel={(lead) => lead.name}
          loading={leadsQuery.isLoading}
          error={leadsQuery.error}
          onRetry={() => void leadsQuery.refetch()}
          onOpen={setDetailLead}
          resetKey={activeStatus}
          initialSort={{ id: "createdAt", direction: "desc" }}
          initialFilters={sources.includes(requestedSource as LeadSource) ? { source: requestedSource as string } : undefined}
          pageSize={PAGE_SIZE}
          pageSizeOptions={[8, 20, 50]}
          enableColumnToggle
          minWidth={960}
          searchPlaceholder="Search name, email, company…"
          toolbar={
            <label className="contents">
              <span className="sr-only">Minimum lead score</span>
              <select value={minimumScore} onChange={(event) => setMinimumScore(Number(event.target.value))} className={cn("orion-glass-control h-9 rounded-lg px-3 text-sm text-foreground", minimumScore > 0 && "border-primary/40 text-primary")}>
                {[0, 25, 45, 60, 75].map((value) => <option key={value} value={value}>{value ? `Score ${value}+` : "Any score"}</option>)}
              </select>
            </label>
          }
          empty={{
            title: "No leads yet",
            body: "Add your first lead, or connect AakaarIO so new customers arrive here on their own.",
            action: <button type="button" onClick={() => setEditingLead(null)} className="orion-add-widget flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-primary-foreground active:scale-[0.98]"><Plus className="h-4 w-4" />Add lead</button>,
          }}
          bulkActions={(selected, clear) => {
            const ids = selected.map((lead) => lead.id);
            return <>
              <BulkSelect label="Change status" options={(Object.keys(statusMeta) as LeadStatus[]).map((id) => ({ value: id, label: statusMeta[id].label }))}
                onChange={(value) => { clear(); void updateMany(ids, { status: leadStatusToApi(value as LeadStatus) }, `marked ${statusMeta[value as LeadStatus].label.toLowerCase()}`); }} />
              <BulkSelect label="Assign owner" options={[...owners.map((owner) => ({ value: owner.id, label: owner.name })), { value: "none", label: "Unassign" }]}
                onChange={(value) => { clear(); void updateMany(ids, { owner_id: value === "none" ? null : value }, value === "none" ? "unassigned" : `assigned to ${ownerName.get(value) ?? "them"}`); }} />
              <BulkButton tone="danger" onClick={() => { clear(); deleteLeads(ids); }}><Trash2 className="h-4 w-4" />Delete</BulkButton>
            </>;
          }}
          rowActions={(lead) => <>
            <button type="button" aria-label={`Actions for ${lead.name}`} aria-expanded={rowMenuId === lead.id} onClick={() => setRowMenuId((current) => current === lead.id ? null : lead.id)} className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground transition hover:bg-foreground/[0.07] hover:text-foreground"><EllipsisVertical className="h-4 w-4" /></button>
            {rowMenuId === lead.id ? <div className="absolute right-12 top-2 z-30 w-40 rounded-lg border border-border bg-popover p-1 text-left shadow-floating">
              <button type="button" onClick={() => { setDetailLead(lead); setRowMenuId(null); }} className="block w-full rounded-md px-3 py-2 text-sm text-foreground hover:bg-foreground/[0.06]">View profile</button>
              <button type="button" onClick={() => { setEditingLead(lead); setRowMenuId(null); }} className="block w-full rounded-md px-3 py-2 text-sm text-foreground hover:bg-foreground/[0.06]">Edit lead</button>
              <button type="button" onClick={() => deleteLeads([lead.id])} className="block w-full rounded-md px-3 py-2 text-sm text-destructive hover:bg-destructive/10">Delete</button>
            </div> : null}
          </>}
        />
      </section>

      {editingLead !== undefined ? <LeadDialog lead={editingLead} sources={sources} owners={owners} onClose={() => setEditingLead(undefined)} onSave={saveLead} onAutosave={editingLead ? (draft) => autosaveLead(editingLead.id, draft) : undefined} /> : null}
      {detailLead ? <LeadDetails lead={detailLead} onClose={() => setDetailLead(null)} onEdit={() => { setEditingLead(detailLead); setDetailLead(null); }} /> : null}
    </div>
  );
}
