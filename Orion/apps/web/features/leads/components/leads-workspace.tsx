"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  BarChart3,
  CheckCircle2,
  CircleUserRound,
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
import { Gauge, InsightCard, monthOverMonth, PillTabs, StatCard, TargetBar, TrendCard } from "@/shared/components/insights";
import { readScoped, writeScoped } from "@/shared/lib/session-scope";
import { RowMenu, RowMenuItem } from "@/shared/components/ui/row-menu";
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
import { email, maxLength, required, rules, unusualName } from "@/shared/lib/validators";
import { duplicateOf, showDuplicate } from "@/shared/lib/duplicates";
import { friendlyError } from "@/shared/lib/friendly-error";
import { useDiscardGuard } from "@/shared/hooks/use-discard-guard";
import { useNotes } from "@/features/contacts/components/record-panels";

const PAGE_SIZE = 8;
const countLeads = (n: number) => `${n.toLocaleString()} ${n === 1 ? "lead" : "leads"}`;
const plainNumber = (n: number) => n.toLocaleString();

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
  /** What the card counts, shown on its ⓘ. */
  info: string;
}> = [
  { id: "all", label: "Total Leads", icon: CircleUserRound, info: "Every lead, whatever its status. The change compares leads added this month so far with the same days of last month." },
  { id: "new", label: "New Leads", icon: UserPlus, info: "Leads nobody has contacted yet." },
  { id: "contacted", label: "Contacted", icon: Phone, info: "Leads someone has reached out to." },
  { id: "qualified", label: "Qualified", icon: SlidersHorizontal, info: "Leads judged a real opportunity." },
  { id: "converted", label: "Converted", icon: CheckCircle2, info: "Leads turned into a contact and a deal." },
];
const STATUS_TABS = statusTabs.map((tab) => ({ label: tab.label, value: tab.id }));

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
  const requestClose = useDiscardGuard(draft, onClose, { saves: Boolean(onAutosave) });

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") void requestClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [requestClose]);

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
      <button type="button" aria-label="Close lead dialog" className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => void requestClose()} />
      <form onSubmit={submit} noValidate className="neon-panel relative z-10 w-full max-w-xl rounded-2xl p-5 shadow-floating">
        <header className="flex items-start justify-between gap-4">
          <div>
            <h2 id="lead-dialog-title" className="text-base font-semibold text-foreground">{lead ? "Edit lead" : "Add new lead"}</h2>
            <p className="mt-1 text-xs text-muted-foreground">Keep contact and qualification details accurate for your sales team.</p>
          </div>
          <button type="button" onClick={() => void requestClose()} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground transition hover:bg-foreground/[0.07] hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="text-xs font-medium text-muted-foreground">Full name
            <input autoFocus value={draft.name} onChange={(event) => setDraft((current) => ({ ...current, name: event.target.value }))} {...v.field("name")} className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus:border-primary/50 aria-[invalid]:border-destructive/60" placeholder="Jane Smith" />
            <FieldError id={v.errorId("name")} message={v.error("name")} />{unusualName(draft.name) ? <span className="mt-1 block text-xs text-warning">{unusualName(draft.name)}</span> : null}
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
            <button type="button" onClick={() => void requestClose()} className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground transition hover:bg-foreground/[0.05] hover:text-foreground">Cancel</button>
            <button type="submit" className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold text-primary-foreground transition hover:brightness-110">Create lead</button>
          </footer>
        )}
      </form>
    </div>
  );
}

function ConvertDialog({ lead, busy, onClose, onConvert }: {
  lead: Lead; busy: boolean; onClose: () => void;
  onConvert: (deal: { name: string; amount: number; expected_close_date: string | null } | null) => void;
}) {
  const [withDeal, setWithDeal] = useState(true);
  const [name, setName] = useState(`${lead.company || lead.name} deal`);
  const [amount, setAmount] = useState("");
  const [close, setClose] = useState("");
  const amountOk = Number(amount) > 0;
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby="convert-title">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <form
        noValidate
        onSubmit={(event) => { event.preventDefault(); if (withDeal && (!name.trim() || !amountOk)) return; onConvert(withDeal ? { name: name.trim(), amount: Number(amount), expected_close_date: close || null } : null); }}
        className="neon-panel relative z-10 w-full max-w-md rounded-2xl p-5 shadow-floating"
      >
        <h2 id="convert-title" className="text-base font-semibold text-foreground">Convert {lead.name}</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Adds them as a contact{lead.company ? `, with ${lead.company} as their company` : ""}. A contact with the same email, or a company with the same name, is linked instead of added twice.
        </p>
        <label className="mt-4 flex items-center gap-2 text-xs text-foreground"><input type="checkbox" checked={withDeal} onChange={(e) => setWithDeal(e.target.checked)} className="accent-primary" />Open a deal for them too</label>
        {withDeal ? (
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium text-muted-foreground sm:col-span-2">Deal name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none" /></label>
            <label className="text-xs font-medium text-muted-foreground">Deal value<input type="number" inputMode="decimal" min="1" step="any" value={amount} placeholder="e.g. 50000" onChange={(e) => setAmount(e.target.value)} aria-invalid={amount !== "" && !amountOk ? true : undefined} className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none aria-[invalid]:border-destructive/60" /></label>
            <label className="text-xs font-medium text-muted-foreground">Expected close<input type="date" value={close} onChange={(e) => setClose(e.target.value)} className="orion-glass-control mt-1.5 h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none" /></label>
            {withDeal && !amountOk ? <p className="text-xs text-muted-foreground sm:col-span-2">Enter the deal value to open the deal.</p> : null}
          </div>
        ) : null}
        <footer className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground">Cancel</button>
          <button type="submit" disabled={busy || (withDeal && (!name.trim() || !amountOk))} className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold text-primary-foreground disabled:opacity-50">{busy ? "Converting…" : "Convert"}</button>
        </footer>
      </form>
    </div>
  );
}

/** Emails sent outside ORION, logged on the lead so the team can see them (QA ORN-39). */
function LeadEmails({ lead }: { lead: Lead }) {
  const { list, add } = useNotes("lead", lead.id);
  const [open, setOpen] = useState(false);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const notes = list.data ?? [];
  function save(event: FormEvent) {
    event.preventDefault();
    if (!subject.trim()) return;
    add.mutate(`Email sent: ${subject.trim()}${body.trim() ? `\n\n${body.trim()}` : ""}`, {
      onSuccess: () => { toast.success("Email logged on the lead"); setOpen(false); setSubject(""); setBody(""); },
      onError: (error) => toast.error(friendlyError(error, "Couldn't log the email. Please try again.")),
    });
  }
  return (
    <section className="mt-5" aria-label="Emails and notes">
      <header className="flex items-center justify-between">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Emails & notes</h3>
        {!open ? <button type="button" onClick={() => setOpen(true)} className="text-xs font-medium text-primary">Log this email</button> : null}
      </header>
      {open ? (
        <form onSubmit={save} noValidate className="mt-2 space-y-2">
          <input autoFocus value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} placeholder="Subject" aria-label="Email subject" className="orion-glass-control h-9 w-full rounded-lg px-3 text-sm text-foreground outline-none" />
          <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={4500} placeholder="What you wrote (optional)" aria-label="What you wrote" className="orion-glass-control min-h-16 w-full resize-none rounded-lg p-2.5 text-sm text-foreground outline-none" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground">Cancel</button>
            <button type="submit" disabled={!subject.trim() || add.isPending} className="orion-add-widget rounded-lg px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50">{add.isPending ? "Saving…" : "Log email"}</button>
          </div>
        </form>
      ) : null}
      {notes.length ? (
        <ul className="mt-2 max-h-40 space-y-1.5 overflow-y-auto">
          {notes.slice(0, 6).map((note) => (
            <li key={note.id} className="orion-glass-control rounded-lg p-2 text-xs">
              <p className="whitespace-pre-line text-foreground">{note.body}</p>
              <p className="mt-1 text-muted-foreground">{note.by} · {formatDate(note.at.slice(0, 10))}</p>
            </li>
          ))}
        </ul>
      ) : !open ? <p className="mt-2 text-xs text-muted-foreground">Nothing logged yet. Sent an email from your own mail app? Log it here.</p> : null}
    </section>
  );
}

function LeadDetails({ lead, onClose, onEdit, onConvert }: { lead: Lead; onClose: () => void; onEdit: () => void; onConvert: () => void }) {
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
        <LeadEmails lead={lead} />
        {lead.status !== "converted" ? (
          <button type="button" onClick={onConvert} className="orion-add-widget mt-auto rounded-lg px-3 py-2 text-xs font-semibold text-primary-foreground">Convert to contact & deal</button>
        ) : (
          <p className="mt-auto rounded-lg border border-success/25 bg-success/10 px-3 py-2 text-center text-xs text-success">Converted. Find them in Contacts{lead.company ? " and Companies" : ""}.</p>
        )}
        <div className="grid grid-cols-2 gap-2 pt-2">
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
  const router = useRouter();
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

  // The charts can be put away: this is a working list first.
  const [showInsights, setShowInsights] = useState(() => readScoped("leads-insights", true));
  function toggleInsights() {
    setShowInsights((shown) => {
      writeScoped("leads-insights", !shown);
      return !shown;
    });
  }
  const leadDates = useMemo(() => leads.map((lead) => ({ at: lead.createdAt, value: 1 })), [leads]);
  const convertedCount = leads.filter((lead) => lead.status === "converted").length;
  const readyCount = leads.filter((lead) => lead.status === "qualified" || lead.status === "converted").length;

  function changeStatus(status: LeadStatus | "all") {
    const params = new URLSearchParams(window.location.search);
    if (status === "all") params.delete("status"); else params.set("status", status);
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`);
    setActiveStatus(status);
  }

  const [converting, setConverting] = useState<Lead | null>(null);
  // a link (or a search result) can open one lead: /leads?lead=<id>
  const requestedLead = searchParams.get("lead");
  const [linkOpened, setLinkOpened] = useState<string | null>(null);
  if (requestedLead && linkOpened !== requestedLead) {
    // React's "adjust state when a prop changes" pattern: once the lead has loaded
    const found = leads.find((lead) => lead.id === requestedLead);
    if (found) { setLinkOpened(requestedLead); setDetailLead(found); }
  }
  function openLead(id: string) {
    const found = leads.find((lead) => lead.id === id);
    if (found) setDetailLead(found);
  }
  /** Convert, then say what happened: what was made, what was linked. */
  async function convertLead(lead: Pick<Lead, "id">, deal: { name: string; amount: number; expected_close_date: string | null } | null) {
    try {
      const out = await mutations.convert.mutateAsync({ id: lead.id, deal: deal ?? undefined });
      const parts = [out.reused_contact ? "linked to the existing contact" : "contact added"];
      if (out.company_id) parts.push(out.reused_company ? "linked to the existing company" : "company added");
      if (out.deal_id) parts.push("deal opened");
      toast.success(out.already_converted ? "Already converted" : `Converted: ${parts.join(", ")}`, out.deal_id ? { action: { label: "Open deals", onClick: () => router.push("/deals") } } : undefined);
      setConverting(null);
      setDetailLead(null);
    } catch (error) {
      toast.error(friendlyError(error, "Couldn't convert the lead. Please try again."));
    }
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
      // "Converted" really converts: the contact (and company) are made, not just the label
      const converting = draft.status === "converted" && editingLead.status !== "converted";
      mutations.update.mutate(
        { id: editingLead.id, ...body, ...(converting ? {} : { status: leadStatusToApi(draft.status) }) },
        { onSuccess: () => { if (converting) void convertLead(editingLead, null); else toast.success("Lead updated"); } },
      );
    } else {
      const create = (allowDuplicate: boolean) => mutations.create.mutate({ ...body, allowDuplicate }, {
        onSuccess: (created) => {
          if (draft.status === "converted") void convertLead({ id: created.id }, null);
          else if (draft.status !== "new") mutations.update.mutate({ id: created.id, status: leadStatusToApi(draft.status) });
          toast.success("Lead created");
        },
        onError: (error) => {
          const dup = duplicateOf(error);
          if (dup) showDuplicate(dup, { onOpen: () => openLead(dup.existing_id), onAddAnyway: () => create(true) });
        },
      });
      create(false);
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
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-semibold tracking-tight text-foreground">Leads</h1><p className="mt-1 text-sm text-muted-foreground">Capture, qualify, and convert your sales pipeline.</p></div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={toggleInsights} aria-pressed={showInsights} title={showInsights ? "Hide the charts" : "Show the charts"} className="orion-glass-control flex h-10 items-center gap-2 rounded-xl px-3.5 text-sm font-medium text-foreground"><BarChart3 className="h-4 w-4 text-muted-foreground" />{showInsights ? "Hide insights" : "Show insights"}</button>
        <button type="button" onClick={() => setEditingLead(null)} className="orion-add-widget flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-primary-foreground transition hover:brightness-110 active:scale-[0.98]"><Plus className="h-4 w-4" />Add lead</button>
        </div>
      </header>

      <section className="fill-row [--fill-min:200px]" aria-label="Lead metrics">
        {stats.map((stat) => {
          const rows = stat.id === "all" ? leads : leads.filter((lead) => lead.status === stat.id);
          const month = monthOverMonth(rows.map((lead) => lead.createdAt));
          return <StatCard key={stat.id} icon={stat.icon} label={stat.label} value={rows.length.toLocaleString()} info={stat.info}
            delta={month.change} caption={rows.length ? `+${month.current.toLocaleString()} this month` : "None yet"}
            active={activeStatus === stat.id} onClick={() => changeStatus(stat.id)} />;
        })}
      </section>

      {showInsights ? (
        <section className="grid gap-4 xl:grid-cols-[minmax(0,2.2fr)_minmax(300px,1fr)]" aria-label="Lead insights">
          <TrendCard title="Lead insights" items={leadDates} asOf={leadsQuery.dataUpdatedAt} format={countLeads} tickFormat={plainNumber} what="new leads" onSelect={() => changeStatus("all")} />
          <InsightCard title="Conversion" subtitle="All leads" bodyClassName="flex flex-col justify-between gap-5 px-5 pb-5 pt-2">
            <Gauge share={leads.length ? convertedCount / leads.length : null} value={leads.length ? `${((100 * convertedCount) / leads.length).toFixed(1)}%` : "—"} label={leads.length ? "Leads converted" : "No leads yet"} />
            <TargetBar label="Qualified or converted" value={readyCount.toLocaleString()} targetLabel="All leads" target={leads.length.toLocaleString()} share={leads.length ? readyCount / leads.length : null} />
          </InsightCard>
        </section>
      ) : null}

      <section className="orion-panel overflow-visible">
        <div className="border-b border-border p-3">
          <PillTabs tabs={STATUS_TABS} value={activeStatus} onChange={changeStatus} label="Lead status" />
        </div>

        <DataTable
          urlState="leads"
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
                onChange={(value) => {
                  clear();
                  // "Converted" really converts each lead (contact and company), not only the label
                  if (value === "converted") { for (const id of ids) void convertLead({ id }, null); return; }
                  void updateMany(ids, { status: leadStatusToApi(value as LeadStatus) }, `marked ${statusMeta[value as LeadStatus].label.toLowerCase()}`);
                }} />
              <BulkSelect label="Assign owner" options={[...owners.map((owner) => ({ value: owner.id, label: owner.name })), { value: "none", label: "Unassign" }]}
                onChange={(value) => { clear(); void updateMany(ids, { owner_id: value === "none" ? null : value }, value === "none" ? "unassigned" : `assigned to ${ownerName.get(value) ?? "them"}`); }} />
              <BulkButton tone="danger" onClick={() => { clear(); deleteLeads(ids); }}><Trash2 className="h-4 w-4" />Delete</BulkButton>
            </>;
          }}
          rowActions={(lead) => (
            <RowMenu label={`Actions for ${lead.name}`} open={rowMenuId === lead.id} onOpenChange={(open) => setRowMenuId(open ? lead.id : null)} width={168}>
              <RowMenuItem onSelect={() => { setDetailLead(lead); setRowMenuId(null); }}>View profile</RowMenuItem>
              <RowMenuItem onSelect={() => { setEditingLead(lead); setRowMenuId(null); }}>Edit lead</RowMenuItem>
              <RowMenuItem danger onSelect={() => deleteLeads([lead.id])}>Delete</RowMenuItem>
            </RowMenu>
          )}
        />
      </section>

      {editingLead !== undefined ? <LeadDialog lead={editingLead} sources={sources} owners={owners} onClose={() => setEditingLead(undefined)} onSave={saveLead} onAutosave={editingLead ? (draft) => autosaveLead(editingLead.id, draft) : undefined} /> : null}
      {detailLead ? <LeadDetails lead={detailLead} onClose={() => setDetailLead(null)} onEdit={() => { setEditingLead(detailLead); setDetailLead(null); }} onConvert={() => setConverting(detailLead)} /> : null}
      {converting ? <ConvertDialog lead={converting} busy={mutations.convert.isPending} onClose={() => setConverting(null)} onConvert={(deal) => void convertLead(converting, deal)} /> : null}
    </div>
  );
}
