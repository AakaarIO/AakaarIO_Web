"use client";

import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Activity, Building2, Mail, Pencil, Phone, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/shared/components/ui/avatar";
import { CompanyBrand } from "@/shared/components/company-brand";
import { crmApi } from "@/shared/lib/api-client";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn, formatDate, getInitials } from "@/shared/lib/utils";
import { useAuthStore } from "@/store/auth-store";
import { useDeals, useStages, type ApiDeal } from "@/features/crm/api";
import type { CompanyRecord, ContactRecord, ContactStatus } from "../types";
import { formatMoney } from "@/shared/lib/money";

/** The side panels for one contact or company, from saved data only. */

type EntityType = "contact" | "company" | "lead";

export interface Note {
  id: string;
  body: string;
  by: string;
  at: string;
  can_delete: boolean;
}

/** Notes on a contact, company or lead (a logged email is a note too). */
export function useNotes(entityType: EntityType, id: string) {
  const enabled = useAuthStore((s) => Boolean(s.accessToken));
  const qc = useQueryClient();
  const key = ["crm", "notes", entityType, id];
  const list = useQuery({
    queryKey: key,
    queryFn: () => crmApi<Note[]>(`/api/v1/notes?entity_type=${entityType}&entity_id=${id}`),
    enabled,
  });
  const add = useMutation({
    mutationFn: (body: string) => crmApi<Note>("/api/v1/notes", { method: "POST", body: { entity_type: entityType, entity_id: id, body } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
  const remove = useMutation({
    mutationFn: (noteId: string) => crmApi(`/api/v1/notes/${noteId}`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
  return { list, add, remove };
}

const statuses: ContactStatus[] = ["customer", "prospect", "partner"];
const money = (v: number) => formatMoney(v);
const when = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

function dealValue(d: ApiDeal) {
  return Number(d.status === "WON" && d.realized_revenue ? d.realized_revenue : d.amount) || 0;
}

function Shell({ label, onClose, children, width = "w-[420px]" }: { label: string; onClose: () => void; children: ReactNode; width?: string }) {
  return (
    <div className="fixed inset-0 z-40 bg-black/45 backdrop-blur-[2px]" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <aside aria-label={label} className={cn("neon-panel absolute bottom-3 right-3 top-3 flex max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-[22px]", width)}>
        {children}
      </aside>
    </div>
  );
}

function Header({ title, onEdit, onDelete, onClose }: { title: string; onEdit: () => void; onDelete: () => void; onClose: () => void }) {
  return (
    <header className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
      <h2 className="text-xs font-semibold text-foreground">{title}</h2>
      <div className="flex items-center gap-1">
        <button type="button" aria-label="Edit" onClick={onEdit} className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"><Pencil className="h-4 w-4" /></button>
        <button type="button" aria-label="Delete" onClick={onDelete} className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive"><Trash2 className="h-4 w-4" /></button>
        <button type="button" aria-label="Close" onClick={onClose} className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"><X className="h-4 w-4" /></button>
      </div>
    </header>
  );
}

function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="space-y-2.5 text-xs">
      {rows.map(([label, value]) => (
        <div key={label} className="grid grid-cols-[96px_1fr] gap-2">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 break-words text-foreground">{value || <span className="text-muted-foreground">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

function QuickActions({ email, phone }: { email?: string; phone?: string }) {
  const base = "flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-border text-xs transition hover:bg-foreground/[0.05]";
  return (
    <div className="flex gap-2">
      {email ? <a href={`mailto:${email}`} className={base}><Mail className="h-3.5 w-3.5" /> Email</a> : <span className={cn(base, "opacity-40")} title="No email saved"><Mail className="h-3.5 w-3.5" /> Email</span>}
      {phone ? <a href={`tel:${phone.replace(/\s+/g, "")}`} className={base}><Phone className="h-3.5 w-3.5" /> Call</a> : <span className={cn(base, "opacity-40")} title="No phone saved"><Phone className="h-3.5 w-3.5" /> Call</span>}
    </div>
  );
}

function Notes({ entityType, id }: { entityType: EntityType; id: string }) {
  const { list, add, remove } = useNotes(entityType, id);
  const [text, setText] = useState("");
  function submit(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    add.mutate(text.trim(), {
      onSuccess: () => { setText(""); toast.success("Note added"); },
      onError: (err) => toast.error(friendlyError(err)),
    });
  }
  return (
    <section className="space-y-3">
      <form onSubmit={submit} className="space-y-2">
        <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={5000} rows={3} placeholder="Add a note for your team…" className="w-full rounded-lg border border-border bg-transparent px-3 py-2 text-xs outline-none focus:border-primary/50" />
        <button type="submit" disabled={!text.trim() || add.isPending} className="rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50">Save note</button>
      </form>
      {list.isLoading ? <p className="text-xs text-muted-foreground">Loading…</p> : null}
      {list.data && !list.data.length ? <p className="text-xs text-muted-foreground">No notes yet.</p> : null}
      <ul className="space-y-2">
        {list.data?.map((n) => (
          <li key={n.id} className="rounded-lg border border-border/60 p-2.5 text-xs">
            <p className="whitespace-pre-wrap text-foreground">{n.body}</p>
            <p className="mt-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
              <span>{n.by} · {when(n.at)}</span>
              {n.can_delete ? <button type="button" onClick={() => remove.mutate(n.id)} className="hover:text-destructive">Delete</button> : null}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function DealList({ deals, emptyText }: { deals: ApiDeal[]; emptyText: string }) {
  const stages = new Map((useStages().data ?? []).map((s) => [s.id, s.name]));
  if (!deals.length) return <p className="text-xs text-muted-foreground">{emptyText}</p>;
  return (
    <ul className="space-y-2">
      {deals.map((d) => (
        <li key={d.id} className="flex items-center justify-between gap-3 rounded-lg border border-border/60 p-2.5 text-xs">
          <span className="min-w-0">
            <span className="block truncate font-medium">{d.name}</span>
            <span className="text-muted-foreground">{d.status === "OPEN" ? stages.get(d.stage_id) ?? "Open" : d.status === "WON" ? "Won" : "Lost"}{d.closed_at ? ` · ${when(d.closed_at)}` : ""}</span>
          </span>
          <span className="shrink-0 tabular-nums">{money(dealValue(d))}</span>
        </li>
      ))}
    </ul>
  );
}

/** What happened, from the records themselves: created, deals opened and closed. */
function Timeline({ createdAt, deals }: { createdAt: string; deals: ApiDeal[] }) {
  const items = [
    { at: createdAt, text: "Record added" },
    ...deals.map((d) => ({ at: d.created_at, text: `Deal opened: ${d.name}` })),
    ...deals.filter((d) => d.closed_at).map((d) => ({ at: d.closed_at!, text: `Deal ${d.status === "WON" ? "won" : "lost"}: ${d.name}` })),
  ].sort((a, b) => +new Date(b.at) - +new Date(a.at));
  return (
    <ul className="space-y-3">
      {items.map((i, n) => (
        <li key={n} className="flex gap-3 text-xs">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"><Activity className="h-3.5 w-3.5" /></span>
          <span><span className="block text-foreground">{i.text}</span><span className="text-muted-foreground">{when(i.at)}</span></span>
        </li>
      ))}
    </ul>
  );
}

function Tabs<T extends string>({ tabs, tab, onChange }: { tabs: { id: T; label: string }[]; tab: T; onChange: (t: T) => void }) {
  return (
    <nav className="flex shrink-0 border-b border-border px-3">
      {tabs.map((t) => (
        <button key={t.id} type="button" onClick={() => onChange(t.id)} className={cn("whitespace-nowrap border-b-2 px-2.5 py-3 text-xs", tab === t.id ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>{t.label}</button>
      ))}
    </nav>
  );
}

export function ContactPanel({ contact, company, onClose, onEdit, onDelete, onCompany, onStatusChange }: {
  contact: ContactRecord;
  company?: CompanyRecord;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onCompany: () => void;
  onStatusChange: (status: ContactStatus) => void;
}) {
  const [tab, setTab] = useState<"overview" | "deals" | "notes" | "activity">("overview");
  const all = useDeals().data;
  const deals = useMemo(() => (all ?? []).filter((d) => d.contact_id === contact.id), [all, contact.id]);
  return (
    <Shell label={`${contact.name} details`} onClose={onClose}>
      <Header title="Contact" onEdit={onEdit} onDelete={onDelete} onClose={onClose} />
      <section className="flex shrink-0 items-start gap-3 px-4 py-4">
        <Avatar className="h-11 w-11"><AvatarFallback className="bg-primary/10 text-sm font-semibold">{getInitials(contact.name)}</AvatarFallback></Avatar>
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{contact.name}</p>
          <p className="truncate text-xs text-muted-foreground">{contact.title || "No title"}{company ? ` · ${company.name}` : ""}</p>
        </div>
      </section>
      <div className="shrink-0 px-4 pb-3"><QuickActions email={contact.email} phone={contact.phone} /></div>
      <Tabs tab={tab} onChange={setTab} tabs={[{ id: "overview", label: "Overview" }, { id: "deals", label: `Deals (${deals.length})` }, { id: "notes", label: "Notes" }, { id: "activity", label: "Activity" }]} />
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {tab === "overview" ? (
          <Facts rows={[
            ["Relationship", (
              <select key="s" aria-label="Relationship" value={contact.status} onChange={(e) => onStatusChange(e.target.value as ContactStatus)} className="rounded-md border border-border bg-transparent px-2 py-1 text-xs capitalize">
                {statuses.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            )],
            ["Email", contact.email],
            ["Phone", contact.phone],
            ["Company", company ? <button key="c" type="button" onClick={onCompany} className="inline-flex items-center gap-1 text-primary hover:underline"><Building2 className="h-3 w-3" />{company.name}</button> : ""],
            ["Owner", contact.owner === "Unassigned" ? "" : contact.owner],
            ["Tags", contact.tags.join(", ")],
            ["Added", formatDate(contact.createdAt)],
          ]} />
        ) : null}
        {tab === "deals" ? <DealList deals={deals} emptyText="No deals with this contact yet." /> : null}
        {tab === "notes" ? <Notes entityType="contact" id={contact.id} /> : null}
        {tab === "activity" ? <Timeline createdAt={contact.createdAt} deals={deals} /> : null}
      </div>
    </Shell>
  );
}

export function CompanyPanel({ company, contacts, onClose, onEdit, onDelete, onContact }: {
  company: CompanyRecord;
  contacts: ContactRecord[];
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onContact: (id: string) => void;
}) {
  const [tab, setTab] = useState<"overview" | "contacts" | "deals" | "notes" | "activity">("overview");
  const all = useDeals().data;
  const deals = useMemo(() => (all ?? []).filter((d) => d.company_id === company.id), [all, company.id]);
  const open = deals.filter((d) => d.status === "OPEN");
  const won = deals.filter((d) => d.status === "WON");
  return (
    <Shell label={`${company.name} details`} onClose={onClose} width="w-[460px]">
      <Header title="Company" onEdit={onEdit} onDelete={onDelete} onClose={onClose} />
      <section className="shrink-0 px-4 py-4">
        <p className="text-sm font-semibold"><CompanyBrand company={company.name} /></p>
        <p className="mt-1 text-xs text-muted-foreground">{[company.industry !== "—" ? company.industry : "", company.headquarters].filter(Boolean).join(" · ") || "No details yet"}</p>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          {[["Contacts", contacts.length], ["Open deals", open.length], ["Won", money(won.reduce((s, d) => s + dealValue(d), 0))]].map(([l, v]) => (
            <div key={l as string} className="rounded-lg border border-border/60 p-2"><p className="text-sm font-semibold tabular-nums">{v}</p><p className="text-[11px] text-muted-foreground">{l}</p></div>
          ))}
        </div>
      </section>
      <div className="shrink-0 px-4 pb-3"><QuickActions phone={company.phone} /></div>
      <Tabs tab={tab} onChange={setTab} tabs={[{ id: "overview", label: "Overview" }, { id: "contacts", label: `Contacts (${contacts.length})` }, { id: "deals", label: `Deals (${deals.length})` }, { id: "notes", label: "Notes" }, { id: "activity", label: "Activity" }]} />
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {tab === "overview" ? (
          <Facts rows={[
            ["Relationship", <span key="s" className="capitalize">{company.status}</span>],
            ["Industry", company.industry === "—" ? "" : company.industry],
            ["Size", company.size === "—" ? "" : company.size],
            ["Website", company.website ? <a key="w" href={/^https?:\/\//.test(company.website) ? company.website : `https://${company.website}`} target="_blank" rel="noreferrer noopener" className="text-primary hover:underline">{company.website}</a> : ""],
            ["Phone", company.phone],
            ["Headquarters", company.headquarters],
            ["Owner", company.owner === "Unassigned" ? "" : company.owner],
            ["Tags", company.tags.join(", ")],
            ["Added", formatDate(company.createdAt)],
          ]} />
        ) : null}
        {tab === "contacts" ? (
          contacts.length ? (
            <ul className="space-y-2">
              {contacts.map((c) => (
                <li key={c.id}>
                  <button type="button" onClick={() => onContact(c.id)} className="flex w-full items-center gap-3 rounded-lg border border-border/60 p-2.5 text-left text-xs hover:bg-foreground/[0.04]">
                    <Avatar className="h-7 w-7"><AvatarFallback className="text-[10px]">{getInitials(c.name)}</AvatarFallback></Avatar>
                    <span className="min-w-0"><span className="block truncate font-medium">{c.name}</span><span className="text-muted-foreground">{c.title || c.email || "—"}</span></span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="text-xs text-muted-foreground">No contacts at this company yet.</p>
        ) : null}
        {tab === "deals" ? <DealList deals={deals} emptyText="No deals with this company yet." /> : null}
        {tab === "notes" ? <Notes entityType="company" id={company.id} /> : null}
        {tab === "activity" ? <Timeline createdAt={company.createdAt} deals={deals} /> : null}
      </div>
    </Shell>
  );
}

