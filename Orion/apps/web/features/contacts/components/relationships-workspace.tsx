"use client";

import {
  startTransition,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useSearchParams } from "next/navigation";
import {
  Building2,
  Download,
  Phone,
  Search,
  Trash2,
  TrendingUp,
  UserRound,
  UsersRound,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";
import { CompanyBrand } from "@/shared/components/company-brand";
import { monthOverMonth, PillTabs, StatCard } from "@/shared/components/insights";
import { cn, formatDate, getInitials } from "@/shared/lib/utils";
import { fullName, splitName, useCompanies, useContacts, useDeals } from "@/features/crm/api";
import { usePeople } from "@/features/team/api";
import { useAuthStore } from "@/store/auth-store";
import { friendlyError } from "@/shared/lib/friendly-error";
import { crmApi } from "@/shared/lib/api-client";
import type { CompanyDraft, CompanyRecord, ContactDraft, ContactRecord, ContactStatus, RelationshipView } from "../types";
import { CompanyPanel, ContactPanel } from "./record-panels";
import { BulkButton, BulkSelect, DataTable, type DataTableColumn } from "@/shared/components/data-table";
import { useUndoDelete } from "@/shared/components/data-table/use-undo-delete";
import { AutosaveIndicator } from "@/shared/components/ui/autosave-indicator";
import { FieldError } from "@/shared/components/ui/field-error";
import { useAutosave } from "@/shared/hooks/use-autosave";
import { useFormValidation } from "@/shared/hooks/use-form-validation";
import { email, maxLength, phone, required, rules, url, unusualName } from "@/shared/lib/validators";
import { formatMoney } from "@/shared/lib/money";
import { duplicateOf, showDuplicate } from "@/shared/lib/duplicates";
import { useDiscardGuard } from "@/shared/hooks/use-discard-guard";

const statuses: ContactStatus[] = ["customer", "prospect", "partner"];
const statusStyle: Record<ContactStatus, string> = {
  customer: "border-emerald-500/25 bg-emerald-500/10 text-emerald-400",
  prospect: "border-sky-500/25 bg-sky-500/10 text-sky-400",
  partner: "border-violet-500/25 bg-violet-500/10 text-violet-300",
};
type Selection = { kind: RelationshipView; id: string } | null;
const money = (value: number) => formatMoney(value, true);

const VIEW_TABS: Array<{ label: string; value: RelationshipView }> = [
  { label: "All Contacts", value: "contacts" },
  { label: "All Companies", value: "companies" },
];

function StatusBadge({ status }: { status: ContactStatus }) {
  return <span className={cn("rounded-full border px-2 py-0.5 text-xs capitalize", statusStyle[status])}>{status}</span>;
}

const CONTACT_RULES = {
  name: rules(required("the person's name"), maxLength(120, "The name")),
  email: rules(required("an email address"), email),
  phone,
};
const COMPANY_RULES = {
  name: rules(required("the company name"), maxLength(120, "The company name")),
  website: url,
  phone,
};

function RecordDialog({ kind, companies, contact, company, owners, team, defaultOwner, defaultOwnerId, onClose, onSave, onAutosave }: {
  kind: RelationshipView; companies: CompanyRecord[]; contact?: ContactRecord; company?: CompanyRecord;
  /** Suggestions while typing the owner: teammates and owners already in use. */
  owners: string[]; defaultOwner: string;
  /** Teammates who can own a record. */
  team: Array<{ id: string; name: string }>; defaultOwnerId: string;
  onClose: () => void; onSave: (draft: ContactDraft | CompanyDraft) => void;
  /** Editing an existing record: changes save by themselves. */
  onAutosave?: (draft: ContactDraft | CompanyDraft) => Promise<unknown>;
}) {
  const [contactDraft, setContactDraft] = useState<ContactDraft>({ name: contact?.name ?? "", title: contact?.title ?? "", email: contact?.email ?? "", phone: contact?.phone ?? "", companyId: contact?.companyId ?? "", companyName: companies.find((item) => item.id === contact?.companyId)?.name ?? "", owner: contact?.owner ?? defaultOwner, ownerId: draftOwnerId(contact, defaultOwnerId), status: contact?.status ?? "prospect" });
  const [companyDraft, setCompanyDraft] = useState<CompanyDraft>({ name: company?.name ?? "", industry: company?.industry ?? "", size: company?.size ?? "51–200", website: company?.website ?? "", phone: company?.phone ?? "", headquarters: company?.headquarters ?? "", owner: company?.owner ?? defaultOwner, ownerId: draftOwnerId(company, defaultOwnerId), status: company?.status ?? "prospect" });

  const cv = useFormValidation(contactDraft, CONTACT_RULES, "contact");
  const kv = useFormValidation(companyDraft, COMPANY_RULES, "company");
  const v = kind === "contacts" ? cv : kv;
  const requestClose = useDiscardGuard(kind === "contacts" ? contactDraft : companyDraft, onClose, { saves: Boolean(onAutosave) });
  const autosave = useAutosave<ContactDraft | CompanyDraft>({
    value: kind === "contacts" ? contactDraft : companyDraft,
    enabled: Boolean(onAutosave) && v.isValid,
    save: (value) => onAutosave?.(value) ?? Promise.resolve(),
    toastOnError: false,
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!v.validateAll()) return;
    // editing a contact: the final save also adds a company that was typed new
    if (onAutosave && !(kind === "contacts" && contactDraft.companyName.trim() && !contactDraft.companyId)) onClose();
    else onSave(kind === "contacts" ? contactDraft : companyDraft);
  }

  return <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-labelledby="record-dialog-title"><button type="button" aria-label="Close record dialog" className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => void requestClose()} /><form onSubmit={submit} noValidate className="neon-panel relative z-10 w-full max-w-2xl rounded-2xl p-5 shadow-floating"><header className="flex items-start justify-between"><div><h2 id="record-dialog-title" className="text-base font-semibold text-foreground">{contact || company ? "Edit" : "Add"} {kind === "contacts" ? "contact" : "company"}</h2><p className="mt-1 text-xs text-muted-foreground">Keep relationship data accurate and actionable for the whole team.</p></div><button type="button" aria-label="Close" onClick={() => void requestClose()} className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/[0.06]"><X className="h-4 w-4" /></button></header>
    {kind === "contacts" ? <div className="mt-5 grid gap-4 sm:grid-cols-2"><Field label="Full name"><input autoFocus value={contactDraft.name} onChange={(e) => setContactDraft((d) => ({ ...d, name: e.target.value }))} {...cv.field("name")} className="field" /><FieldError id={cv.errorId("name")} message={cv.error("name")} />{unusualName(contactDraft.name) ? <span className="mt-1 block text-xs text-warning">{unusualName(contactDraft.name)}</span> : null}</Field><Field label="Job title"><input value={contactDraft.title} onChange={(e) => setContactDraft((d) => ({ ...d, title: e.target.value }))} className="field" /></Field><Field label="Email"><input type="email" value={contactDraft.email} onChange={(e) => setContactDraft((d) => ({ ...d, email: e.target.value }))} {...cv.field("email")} className="field" /><FieldError id={cv.errorId("email")} message={cv.error("email")} /></Field><Field label="Phone"><input type="tel" value={contactDraft.phone} onChange={(e) => setContactDraft((d) => ({ ...d, phone: e.target.value }))} {...cv.field("phone")} className="field" /><FieldError id={cv.errorId("phone")} message={cv.error("phone")} /></Field><Field label="Company"><input list="contact-company-options" value={contactDraft.companyName} placeholder="Search or add a company (optional)" autoComplete="off" onChange={(e) => { const typed = e.target.value; const match = findCompanyByName(companies, typed); setContactDraft((d) => ({ ...d, companyName: typed, companyId: match?.id ?? "" })); }} className="field" /><datalist id="contact-company-options">{companies.map((item) => <option key={item.id} value={item.name} />)}</datalist>{contactDraft.companyName.trim() && !contactDraft.companyId ? <span className="mt-1 block text-xs text-primary">“{contactDraft.companyName.trim()}” will be added as a new company.</span> : null}</Field><Field label="Owner"><select value={contactDraft.ownerId ?? LEGACY_OWNER} onChange={(e) => { const id = e.target.value; setContactDraft((d) => ({ ...d, ownerId: id, owner: team.find((p) => p.id === id)?.name ?? "Unassigned" })); }} className="field"><option value="">Unassigned</option>{contactDraft.ownerId === null ? <option value={LEGACY_OWNER} disabled>{contactDraft.owner} (not a teammate)</option> : null}{team.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field><Field label="Relationship"><select value={contactDraft.status} onChange={(e) => setContactDraft((d) => ({ ...d, status: e.target.value as ContactStatus }))} className="field">{statuses.map((status) => <option key={status} value={status}>{status}</option>)}</select></Field></div> : <div className="mt-5 grid gap-4 sm:grid-cols-2"><Field label="Company name"><input autoFocus value={companyDraft.name} onChange={(e) => setCompanyDraft((d) => ({ ...d, name: e.target.value }))} {...kv.field("name")} className="field" /><FieldError id={kv.errorId("name")} message={kv.error("name")} />{unusualName(companyDraft.name) ? <span className="mt-1 block text-xs text-warning">{unusualName(companyDraft.name)}</span> : null}</Field><Field label="Industry"><input value={companyDraft.industry} onChange={(e) => setCompanyDraft((d) => ({ ...d, industry: e.target.value }))} className="field" /></Field><Field label="Company size"><select value={companyDraft.size} onChange={(e) => setCompanyDraft((d) => ({ ...d, size: e.target.value }))} className="field">{["1–50", "51–200", "201–500", "501–1,000", "1,001–5,000", "5,000+"].map((size) => <option key={size}>{size}</option>)}</select></Field><Field label="Website"><input value={companyDraft.website} onChange={(e) => setCompanyDraft((d) => ({ ...d, website: e.target.value }))} {...kv.field("website")} placeholder="example.com" className="field" /><FieldError id={kv.errorId("website")} message={kv.error("website")} /></Field><Field label="Phone"><input type="tel" value={companyDraft.phone} onChange={(e) => setCompanyDraft((d) => ({ ...d, phone: e.target.value }))} {...kv.field("phone")} className="field" /><FieldError id={kv.errorId("phone")} message={kv.error("phone")} /></Field><Field label="Headquarters"><input value={companyDraft.headquarters} onChange={(e) => setCompanyDraft((d) => ({ ...d, headquarters: e.target.value }))} className="field" /></Field><Field label="Owner"><select value={companyDraft.ownerId ?? LEGACY_OWNER} onChange={(e) => { const id = e.target.value; setCompanyDraft((d) => ({ ...d, ownerId: id, owner: team.find((p) => p.id === id)?.name ?? "Unassigned" })); }} className="field"><option value="">Unassigned</option>{companyDraft.ownerId === null ? <option value={LEGACY_OWNER} disabled>{companyDraft.owner} (not a teammate)</option> : null}{team.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field><Field label="Relationship"><select value={companyDraft.status} onChange={(e) => setCompanyDraft((d) => ({ ...d, status: e.target.value as ContactStatus }))} className="field">{statuses.map((status) => <option key={status} value={status}>{status}</option>)}</select></Field></div>}
    {onAutosave ? <footer className="mt-6 flex items-center justify-between gap-2"><AutosaveIndicator status={v.isValid ? autosave.status : "idle"} /><button type="submit" className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold">Done</button></footer> : <footer className="mt-6 flex justify-end gap-2"><button type="button" onClick={() => void requestClose()} className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground">Cancel</button><button type="submit" className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold">{`Add ${kind === "contacts" ? "contact" : "company"}`}</button></footer>}</form></div>;
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="text-xs font-medium text-muted-foreground">{label}<span className="mt-1.5 block [&_.field]:h-10 [&_.field]:w-full [&_.field]:rounded-lg [&_.field]:border [&_.field]:border-border [&_.field]:bg-black/10 [&_.field]:px-3 [&_.field]:text-sm [&_.field]:text-foreground [&_.field]:outline-none [&_.field[aria-invalid]]:border-destructive/60">{children}</span></label>;
}

const LEGACY_OWNER = "__typed-owner__";

/** The owner a record's form starts with: its teammate, an older typed-in name (null), or `fallback` for a new one. */
function draftOwnerId(record: { owner: string; ownerId: string } | undefined, fallback: string): string | null {
  if (!record) return fallback;
  if (record.ownerId) return record.ownerId;
  return record.owner && record.owner !== "Unassigned" ? null : "";
}

/** owner_id to send: a teammate, null for none, or nothing to keep an older typed-in owner. */
function ownerField(ownerId: string | null) {
  return ownerId === null ? {} : { owner_id: ownerId || null };
}

/** The company with this name (any case), if there is one. */
function findCompanyByName(companies: CompanyRecord[], name: string) {
  const want = name.trim().toLowerCase();
  return want ? companies.find((item) => item.name.trim().toLowerCase() === want) ?? null : null;
}

/** What the server keeps for a contact or company: everything on the form. */
function contactBody(value: ContactDraft) {
  return {
    ...splitName(value.name),
    title: value.title.trim() || null,
    email: value.email.trim() || null,
    phone: value.phone.trim() || null,
    company_id: value.companyId || null,
    status: value.status,
    ...ownerField(value.ownerId),
  };
}

function companyBodyOf(value: CompanyDraft) {
  return {
    name: value.name.trim(),
    industry: value.industry || null,
    domain: value.website.trim() || null,
    size: value.size || null,
    phone: value.phone.trim() || null,
    headquarters: value.headquarters.trim() || null,
    status: value.status,
    ...ownerField(value.ownerId),
  };
}

function DetailsPanel({ selection, contacts, companies, onClose, onEdit, onDelete, onSelect, onStatusChange }: { selection: NonNullable<Selection>; contacts: ContactRecord[]; companies: CompanyRecord[]; onClose: () => void; onEdit: () => void; onDelete: () => void; onSelect: (next: NonNullable<Selection>) => void; onStatusChange: (status: ContactStatus) => void }) {
  const contact = selection.kind === "contacts" ? contacts.find((item) => item.id === selection.id) : undefined;
  const company = contact ? companies.find((item) => item.id === contact.companyId) : companies.find((item) => item.id === selection.id);
  if (contact) return <ContactPanel contact={contact} company={company} onClose={onClose} onEdit={onEdit} onDelete={onDelete} onCompany={() => company && onSelect({ kind: "companies", id: company.id })} onStatusChange={onStatusChange} />;
  if (!company) return null;
  return <CompanyPanel company={company} contacts={contacts.filter((item) => item.companyId === company.id)} onClose={onClose} onEdit={onEdit} onDelete={onDelete} onContact={(id) => onSelect({ kind: "contacts", id })} />;
}

export function RelationshipsWorkspace({ initialView = "contacts" }: { initialView?: RelationshipView }) {
  const searchParams = useSearchParams();
  // ?view=companies opens the companies tab, so a refresh keeps the tab
  const [view, setView] = useState<RelationshipView>(() => (searchParams.get("view") === "companies" ? "companies" : searchParams.get("view") === "contacts" ? "contacts" : initialView));
  // Seeded from the CRM API on every load; writes go to the API and then
  // reconcile. Notes, follow and tags have no API field yet (session only).
  const contactsQuery = useContacts();
  const companiesQuery = useCompanies();
  const [contacts, setContacts] = useState<ContactRecord[]>([]);
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [selection, setSelection] = useState<Selection>(() => searchParams.get("contact") ? { kind: "contacts", id: searchParams.get("contact")! } : searchParams.get("company") ? { kind: "companies", id: searchParams.get("company")! } : null);
  const [dialog, setDialog] = useState<{ kind: RelationshipView; id?: string } | null>(null);
  const { hidden, remove } = useUndoDelete();
  const importRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!contactsQuery.data) return;
    startTransition(() => setContacts((previous) => {
      const notes = new Map(previous.map((item) => [item.id, item.notes]));
      return contactsQuery.data.map((row) => ({
        id: row.id,
        name: fullName(row.first_name, row.last_name),
        title: row.title ?? "",
        email: row.email ?? "",
        phone: row.phone ?? "",
        companyId: row.company_id ?? "",
        owner: row.owner || "Unassigned",
        ownerId: row.owner_id ?? "",
        status: row.status,
        tags: row.tags ?? [],
        lastContacted: "—",
        createdAt: row.created_at.slice(0, 10),
        notes: notes.get(row.id) ?? [],
      }));
    }));
  }, [contactsQuery.data]);
  useEffect(() => {
    if (!companiesQuery.data) return;
    startTransition(() => setCompanies((previous) => {
      const notes = new Map(previous.map((item) => [item.id, item.notes]));
      return companiesQuery.data.map((row) => ({
        id: row.id,
        name: row.name,
        industry: row.industry ?? "—",
        size: row.size ?? "—",
        revenue: "",
        website: row.domain ?? "",
        phone: row.phone ?? "",
        headquarters: row.headquarters ?? "",
        owner: row.owner || "Unassigned",
        ownerId: row.owner_id ?? "",
        status: row.status,
        tags: row.tags ?? [],
        score: 0,
        deals: 0,
        dealValue: 0,
        createdAt: row.created_at.slice(0, 10),
        notes: notes.get(row.id) ?? [],
      }));
    }));
  }, [companiesQuery.data]);
  async function persist(write: () => Promise<unknown>, handled?: (error: unknown) => boolean) {
    try {
      await write();
      return true;
    } catch (error) {
      // the refetch below puts the list back the way the server has it
      if (!handled?.(error)) toast.error(friendlyError(error, "Couldn't save that change. Please try again."));
      return false;
    } finally {
      await Promise.all([contactsQuery.refetch(), companiesQuery.refetch()]);
    }
  }
  const dealsQuery = useDeals();
  const openDeals = useMemo(() => {
    const out = new Map<string, { n: number; value: number }>();
    for (const d of dealsQuery.data ?? []) {
      if (d.status !== "OPEN" || !d.company_id) continue;
      const cur = out.get(d.company_id) ?? { n: 0, value: 0 };
      out.set(d.company_id, { n: cur.n + 1, value: cur.value + (Number(d.amount) || 0) });
    }
    return out;
  }, [dealsQuery.data]);
  const companyMap = useMemo(() => new Map(companies.map((item) => [item.id, item])), [companies]);
  const contactRows = useMemo(() => contacts.filter((item) => !hidden.has(item.id)), [contacts, hidden]);
  const companyRows = useMemo(() => companies.filter((item) => !hidden.has(item.id)), [companies, hidden]);
  const contactCounts = useMemo(() => {
    const counts = new Map<string, number>();
    contacts.forEach((item) => counts.set(item.companyId, (counts.get(item.companyId) ?? 0) + 1));
    return counts;
  }, [contacts]);
  // Owners are typed freely: suggest teammates and the names already in use.
  const peopleQuery = usePeople();
  const myName = useAuthStore((state) => state.user?.fullName ?? "");
  const owners = useMemo(() => {
    const names = new Set<string>();
    for (const person of peopleQuery.data ?? []) if (person.name) names.add(person.name);
    for (const item of [...contacts, ...companies]) if (item.owner && item.owner !== "Unassigned") names.add(item.owner);
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [peopleQuery.data, contacts, companies]);
  const ownerFilter = { value: (item: { owner: string }) => item.owner, options: ["Unassigned", ...owners].map((item) => ({ value: item, label: item })) };
  const myId = useAuthStore((state) => state.user?.id ?? "");
  const team = useMemo(() => {
    const list = (peopleQuery.data ?? []).map((person) => ({ id: person.id, name: person.name }));
    if (myId && !list.some((p) => p.id === myId)) list.unshift({ id: myId, name: myName || "Me" });
    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [peopleQuery.data, myId, myName]);
  const statusFilter = { label: "Relationships", value: (item: { status: ContactStatus }) => item.status, options: statuses.map((item) => ({ value: item, label: item[0].toUpperCase() + item.slice(1) })) };
  const ownerCell = (item: { owner: string }) => <span className="flex items-center gap-2 text-muted-foreground"><Avatar className="h-6 w-6"><AvatarFallback className="text-xs">{getInitials(item.owner)}</AvatarFallback></Avatar>{item.owner}</span>;
  const contactColumns: Array<DataTableColumn<ContactRecord>> = [
    { id: "name", header: "Contact", headerClassName: "min-w-52", sortValue: (item) => item.name.toLowerCase(), searchValue: (item) => `${item.name} ${item.title}`, cell: (item) => <span className="flex items-center gap-2"><Avatar className="h-8 w-8"><AvatarFallback className="text-xs">{getInitials(item.name)}</AvatarFallback></Avatar><span><span className="block font-medium text-foreground">{item.name}</span><span className="text-xs text-muted-foreground">{item.title}</span></span></span> },
    {
      id: "company", header: "Company", sortValue: (item) => companyMap.get(item.companyId)?.name.toLowerCase() ?? "", searchValue: (item) => companyMap.get(item.companyId)?.name ?? "",
      filter: { label: "Companies", value: (item) => item.companyId, options: companies.map((item) => ({ value: item.id, label: item.name })) },
      cell: (item) => { const company = companyMap.get(item.companyId); return company ? <button type="button" onClick={() => setSelection({ kind: "companies", id: company.id })} className="flex items-center gap-2 text-foreground hover:text-primary"><CompanyBrand company={company.name} /></button> : <span className="text-muted-foreground">Unassigned</span>; },
    },
    { id: "email", header: "Email", sortValue: (item) => item.email, searchValue: (item) => item.email, cell: (item) => <span className="text-muted-foreground">{item.email}</span> },
    { id: "phone", header: "Phone", cell: (item) => <span className="text-muted-foreground">{item.phone}</span> },
    { id: "owner", header: "Owner", sortValue: (item) => item.owner, filter: { label: "Owners", ...ownerFilter }, cell: ownerCell },
    { id: "status", header: "Relationship", sortValue: (item) => item.status, filter: statusFilter, cell: (item) => <StatusBadge status={item.status} /> },
    { id: "createdAt", header: "Added", sortValue: (item) => item.createdAt, cell: (item) => <span className="text-muted-foreground">{formatDate(item.createdAt)}</span> },
  ];
  const companyColumns: Array<DataTableColumn<CompanyRecord>> = [
    { id: "name", header: "Company", headerClassName: "min-w-52", sortValue: (item) => item.name.toLowerCase(), searchValue: (item) => `${item.name} ${item.headquarters}`, cell: (item) => <span className="font-medium text-foreground"><CompanyBrand company={item.name} /></span> },
    { id: "industry", header: "Industry", sortValue: (item) => item.industry, searchValue: (item) => item.industry, cell: (item) => <span className="text-muted-foreground">{item.industry}</span> },
    { id: "contacts", header: "Contacts", sortValue: (item) => contactCounts.get(item.id) ?? 0, cell: (item) => <span className="tabular-nums">{contactCounts.get(item.id) ?? 0}</span> },
    { id: "deals", header: "Open deals", sortValue: (item) => openDeals.get(item.id)?.n ?? 0, cell: (item) => <span className="tabular-nums">{openDeals.get(item.id)?.n ?? 0}</span> },
    { id: "pipeline", header: "Pipeline", sortValue: (item) => openDeals.get(item.id)?.value ?? 0, cell: (item) => <span className="font-medium text-foreground">{money(openDeals.get(item.id)?.value ?? 0)}</span> },
    { id: "owner", header: "Owner", sortValue: (item) => item.owner, filter: { label: "Owners", ...ownerFilter }, cell: ownerCell },
    { id: "status", header: "Relationship", sortValue: (item) => item.status, filter: statusFilter, cell: (item) => <StatusBadge status={item.status} /> },
  ];
  const selectedContact = dialog?.kind === "contacts" ? contacts.find((item) => item.id === dialog.id) : undefined;
  const selectedCompany = dialog?.kind === "companies" ? companies.find((item) => item.id === dialog.id) : undefined;

  function changeView(next: RelationshipView) {
    setView(next);
    const params = new URLSearchParams(window.location.search);
    params.set("view", next);
    window.history.replaceState(window.history.state, "", `${window.location.pathname}?${params.toString()}`);
  }
  function saveRecord(draft: ContactDraft | CompanyDraft) {
    if (dialog?.kind === "contacts") {
      const value = draft as ContactDraft;
      const contactId = dialog.id;
      const newCompany = value.companyName.trim() && !value.companyId ? value.companyName.trim() : null;
      const save = (allowDuplicate: boolean) => persist(async () => {
        const body = contactBody(value);
        if (newCompany) {
          const made = await crmApi<{ id: string }>("/api/v1/companies", { method: "POST", body: { name: newCompany, status: "prospect" } });
          body.company_id = made.id;
        }
        return contactId
          ? crmApi(`/api/v1/contacts/${contactId}`, { method: "PATCH", body })
          : crmApi(`/api/v1/contacts${allowDuplicate ? "?allow_duplicate=true" : ""}`, { method: "POST", body });
      }, (error) => {
        // same email or phone as an existing contact: open it, or add this one anyway
        const dup = duplicateOf(error);
        if (dup) showDuplicate(dup, { onOpen: () => setSelection({ kind: "contacts", id: dup.existing_id }), onAddAnyway: () => void save(true) });
        return Boolean(dup);
      });
      // a new contact is confirmed once the server has it (a duplicate is refused)
      void save(false).then((ok) => { if (ok && !contactId) toast.success("Contact added"); });
      setContacts((current) => dialog.id ? current.map((item) => item.id === dialog.id ? { ...item, ...value, ownerId: value.ownerId ?? item.ownerId } : item) : [{ ...value, ownerId: value.ownerId ?? "", id: `ct-${Date.now()}`, tags: [], lastContacted: "Just now", createdAt: new Date().toISOString().slice(0, 10), notes: [] }, ...current]);
      if (dialog.id) toast.success("Contact updated");
    } else {
      const value = draft as CompanyDraft;
      const name = value.name.trim();
      if (!dialog?.id && companies.some((item) => item.name.localeCompare(name, undefined, { sensitivity: "accent" }) === 0)) {
        toast.error("A company with this name already exists");
        return;
      }
      const newCompany: CompanyRecord = {
        ...value,
        ownerId: value.ownerId ?? "",
        name,
        website: value.website.trim(),
        phone: value.phone.trim(),
        headquarters: value.headquarters.trim(),
        id: `co-${Date.now()}`,
        revenue: "",
        score: 0,
        deals: 0,
        dealValue: 0,
        tags: [],
        createdAt: new Date().toISOString().slice(0, 10),
        notes: [],
      };
      const companyBody = companyBodyOf(value);
      const companyId = dialog?.id;
      void persist(() => companyId ? crmApi(`/api/v1/companies/${companyId}`, { method: "PATCH", body: companyBody }) : crmApi("/api/v1/companies", { method: "POST", body: companyBody }));
      setCompanies((current) => dialog?.id ? current.map((item) => item.id === dialog.id ? { ...item, ...value, ownerId: value.ownerId ?? item.ownerId, name, website: value.website.trim(), phone: value.phone.trim(), headquarters: value.headquarters.trim() } : item) : [newCompany, ...current]);
      setView("companies");
      toast.success(dialog?.id ? "Company updated" : "Company added");
    }
    setDialog(null);
  }
  function deleteRecords(kind: RelationshipView, ids: string[]) {
    if (selection && ids.includes(selection.id)) setSelection(null);
    // rows hide at once; the delete is sent when the Undo toast closes
    remove(ids, {
      noun: kind === "contacts" ? ["contact", "contacts"] : ["company", "companies"],
      commit: async (list) => {
        if (kind === "contacts") setContacts((current) => current.filter((item) => !list.includes(item.id)));
        else {
          setCompanies((current) => current.filter((item) => !list.includes(item.id)));
          setContacts((current) => current.map((item) => list.includes(item.companyId) ? { ...item, companyId: "" } : item));
        }
        await persist(() => Promise.all(list.map((id) => crmApi(`/api/v1/${kind}/${id}`, { method: "DELETE" }))));
      },
    });
  }
  /** Quiet save from the edit dialog: the list updates at once, the server follows. */
  async function autosaveRecord(kind: RelationshipView, id: string, draft: ContactDraft | CompanyDraft) {
    if (kind === "contacts") {
      const value = draft as ContactDraft;
      setContacts((current) => current.map((item) => (item.id === id ? { ...item, ...value, ownerId: value.ownerId ?? item.ownerId } : item)));
      const { company_id: companyId, ...rest } = contactBody(value);
      const body = value.companyName.trim() && !value.companyId ? rest : { ...rest, company_id: companyId };
      if (!(await persist(() => crmApi(`/api/v1/contacts/${id}`, { method: "PATCH", body })))) throw new Error("not saved");
    } else {
      const value = draft as CompanyDraft;
      const name = value.name.trim();
      setCompanies((current) => current.map((item) => (item.id === id ? { ...item, ...value, ownerId: value.ownerId ?? item.ownerId, name, website: value.website.trim(), phone: value.phone.trim(), headquarters: value.headquarters.trim() } : item)));
      if (!(await persist(() => crmApi(`/api/v1/companies/${id}`, { method: "PATCH", body: companyBodyOf(value) })))) throw new Error("not saved");
    }
  }
  function deleteSelection() {
    if (selection) deleteRecords(selection.kind, [selection.id]);
  }
  function updateMany(kind: RelationshipView, ids: string[], patch: Partial<Pick<ContactRecord, "owner" | "ownerId" | "status">>, done: string) {
    if (kind === "contacts") setContacts((current) => current.map((item) => ids.includes(item.id) ? { ...item, ...patch } : item));
    else setCompanies((current) => current.map((item) => ids.includes(item.id) ? { ...item, ...patch } : item));
    const { owner: _name, ownerId, ...rest } = patch;
    const body = { ...rest, ...(ownerId !== undefined ? { owner_id: ownerId || null } : {}) };
    void persist(() => Promise.all(ids.map((id) => crmApi(`/api/v1/${kind}/${id}`, { method: "PATCH", body }))));
    toast.success(`${ids.length} ${kind === "contacts" ? (ids.length === 1 ? "contact" : "contacts") : (ids.length === 1 ? "company" : "companies")} ${done}`);
  }
  function emptyAction(kind: RelationshipView) {
    return <div className="flex gap-2"><button type="button" onClick={() => importRef.current?.click()} className="flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm text-foreground hover:bg-foreground/[0.05] active:scale-[0.98]"><Download className="h-4 w-4" />Import CSV</button><button type="button" onClick={() => setDialog({ kind })} className="orion-add-widget flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold active:scale-[0.98]">{kind === "contacts" ? <UserRound className="h-4 w-4" /> : <Building2 className="h-4 w-4" />}Add {kind === "contacts" ? "contact" : "company"}</button></div>;
  }
  function bulkBar(kind: RelationshipView) {
    return function BulkBar(selected: Array<{ id: string }>, clear: () => void) {
      const ids = selected.map((item) => item.id);
      return <>
        <BulkSelect label="Change relationship" options={statusFilter.options} onChange={(value) => { clear(); updateMany(kind, ids, { status: value as ContactStatus }, `marked ${value}`); }} />
        <BulkSelect label="Assign owner" options={[{ value: "", label: "Unassigned" }, ...team.map((p) => ({ value: p.id, label: p.name }))]} onChange={(value) => { clear(); const name = team.find((p) => p.id === value)?.name ?? "Unassigned"; updateMany(kind, ids, { ownerId: value, owner: name }, `assigned to ${name}`); }} />
        <BulkButton tone="danger" onClick={() => { clear(); deleteRecords(kind, ids); }}><Trash2 className="h-4 w-4" />Delete</BulkButton>
      </>;
    };
  }

  const contactsMonth = monthOverMonth(contacts.map((c) => c.createdAt));
  const companiesMonth = monthOverMonth(companies.map((c) => c.createdAt));
  const customers = contacts.filter((c) => c.status === "customer").length;
  const button = "orion-glass-control flex h-10 items-center gap-2 rounded-xl px-3.5 text-sm font-medium text-foreground";
  return <div className="space-y-4"><header className="flex flex-wrap items-end justify-between gap-3">
    <div><h1 className="text-2xl font-semibold tracking-tight text-foreground">Contacts &amp; Companies</h1><p className="mt-1 text-sm text-muted-foreground">Manage your relationships and build stronger connections.</p></div>
    <div className="flex flex-wrap items-center gap-2"><input ref={importRef} type="file" accept=".csv" className="hidden" onChange={(e) => { if (e.target.files?.[0]) toast.success(`${e.target.files[0].name} queued for validation`); e.target.value = ""; }} /><button type="button" onClick={() => importRef.current?.click()} className={button}><Download className="h-4 w-4 text-muted-foreground" />Import</button><button type="button" onClick={() => setDialog({ kind: "contacts" })} className={button}><UserRound className="h-4 w-4 text-muted-foreground" />Add Contact</button><button type="button" onClick={() => setDialog({ kind: "companies" })} className="orion-add-widget flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-primary-foreground transition hover:brightness-110 active:scale-[0.98]"><Building2 className="h-4 w-4" />Add Company</button></div>
  </header>
  <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Relationship numbers">
    <StatCard icon={UsersRound} label="Total Contacts" value={contacts.length.toLocaleString()} delta={contactsMonth.change} caption={contacts.length ? `+${contactsMonth.current.toLocaleString()} this month` : "No contacts yet"} info="Every contact. The change compares contacts added this month so far with the same days of last month." active={view === "contacts"} onClick={() => changeView("contacts")} />
    <StatCard icon={UserRound} label="Customers" value={customers.toLocaleString()} caption={contacts.length ? `${Math.round((100 * customers) / contacts.length)}% of contacts` : "Contacts marked customer"} info="Contacts whose status is customer." />
    <StatCard icon={Building2} label="Total Companies" value={companies.length.toLocaleString()} delta={companiesMonth.change} caption={companies.length ? `+${companiesMonth.current.toLocaleString()} this month` : "No companies yet"} info="Every company. The change compares companies added this month so far with the same days of last month." active={view === "companies"} onClick={() => changeView("companies")} />
    <StatCard icon={TrendingUp} label="New This Month" value={(contactsMonth.current + companiesMonth.current).toLocaleString()} caption="Contacts and companies" info="Contacts and companies added this calendar month." />
  </section>
  <PillTabs tabs={VIEW_TABS} value={view} onChange={changeView} label="Contacts or companies" />
  <section className="orion-panel overflow-visible">{view === "contacts" ? <DataTable urlState={view}
    label="Contacts"
    resetKey="contacts"
    rows={contactRows}
    columns={contactColumns}
    getRowId={(item) => item.id}
    getRowLabel={(item) => item.name}
    loading={contactsQuery.isLoading}
    error={contactsQuery.error}
    onRetry={() => void contactsQuery.refetch()}
    onOpen={(item) => setSelection({ kind: "contacts", id: item.id })}
    initialSort={{ id: "name", direction: "asc" }}
    pageSize={8}
    pageSizeOptions={[8, 20, 50]}
    searchPlaceholder="Search name, title, email, company…"
    empty={{ title: "No contacts yet", body: "Add the people you work with, or import them from a CSV file.", action: emptyAction("contacts") }}
    bulkActions={bulkBar("contacts")}
  /> : <DataTable urlState={view}
    label="Companies"
    resetKey="companies"
    rows={companyRows}
    columns={companyColumns}
    getRowId={(item) => item.id}
    getRowLabel={(item) => item.name}
    loading={companiesQuery.isLoading}
    error={companiesQuery.error}
    onRetry={() => void companiesQuery.refetch()}
    onOpen={(item) => setSelection({ kind: "companies", id: item.id })}
    initialSort={{ id: "name", direction: "asc" }}
    pageSize={8}
    pageSizeOptions={[8, 20, 50]}
    searchPlaceholder="Search companies, industries, cities…"
    empty={{ title: "No companies yet", body: "Add the companies you sell to, or import them from a CSV file.", action: emptyAction("companies") }}
    bulkActions={bulkBar("companies")}
  />}</section>
  {selection ? <DetailsPanel selection={selection} contacts={contacts} companies={companies} onClose={() => setSelection(null)} onEdit={() => setDialog(selection)} onDelete={deleteSelection} onSelect={setSelection} onStatusChange={(nextStatus) => { if (selection.kind === "contacts") updateMany("contacts", [selection.id], { status: nextStatus }, `marked ${nextStatus}`); }} /> : null}
  {dialog ? <RecordDialog kind={dialog.kind} companies={companies} owners={owners} team={team} defaultOwner={myName || "Unassigned"} defaultOwnerId={myId} contact={selectedContact} company={selectedCompany} onClose={() => setDialog(null)} onSave={saveRecord} onAutosave={dialog.id ? (draft) => autosaveRecord(dialog.kind, dialog.id!, draft) : undefined} /> : null}</div>;
}
