"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { companyLogoStorageKey } from "@/shared/components/company-brand";
import { ApiError, crmApi } from "@/shared/lib/api-client";
import {
  Activity,
  AlertTriangle,
  Blocks,
  Bot,
  Building2,
  CalendarRange,
  CheckSquare,
  FileText,
  Github,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  Trash2,
  Users,
  Wallet,
  Webhook,
} from "lucide-react";
import { toast } from "sonner";
import { KpiCard } from "@/shared/components/ui/kpi-card";
import { EmptyState } from "@/shared/components/ui/empty-state";
import { cn } from "@/shared/lib/utils";
import { friendlyError } from "@/shared/lib/friendly-error";
import {
  downloadCompanyDoc,
  uploadCompanyDoc,
  useAi,
  useCompanyDocs,
  useConnectors,
  useDocMutations,
  useDocuments,
  useExpenseMutations,
  useOverview,
  usePeople,
  useSpend,
  useWork,
  type CompanyDoc,
  type Expense,
  type ExpenseInput,
  type Limit,
} from "../api";

// ── formatting ───────────────────────────────────────────────────────────
const inrFmt = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
const inrFine = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 });
const num = new Intl.NumberFormat("en-IN");
const inr = (v: number) => (v > 0 && v < 10 ? inrFine.format(v) : inrFmt.format(v));
const monthName = (iso: string) => new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { month: "short", year: "2-digit" });
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—");
function bytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
function ago(iso: string | null, now: number) {
  if (!iso) return "never";
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

// ── building blocks ──────────────────────────────────────────────────────
function Panel({ title, action, children, className }: { title: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("orion-panel min-w-0 rounded-2xl p-4", className)}>
      <header className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-foreground">{title}</h2>
        {action}
      </header>
      {children}
    </section>
  );
}

function Bar({ value, max, tone = "bg-primary" }: { value: number; max: number; tone?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <span className="block h-2 w-full overflow-hidden rounded-full bg-foreground/[0.07]">
      <span className={cn("block h-full rounded-full transition-[width] duration-500", tone)} style={{ width: `${pct}%` }} />
    </span>
  );
}

function Meter({ label, data, unit }: { label: string; data: Limit; unit: string }) {
  const limit = data.limit ?? null;
  const pct = limit ? Math.round((data.used / limit) * 100) : null;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-2 text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium text-foreground">
          {num.format(data.used)}
          {limit ? <span className="text-muted-foreground"> / {num.format(limit)} {unit}</span> : <span className="text-muted-foreground"> {unit} · no limit</span>}
        </span>
      </div>
      <Bar value={data.used} max={limit ?? data.used} tone={pct !== null && pct >= 90 ? "bg-destructive" : pct !== null && pct >= 70 ? "bg-warning" : "bg-primary"} />
    </div>
  );
}

function Loading() {
  return <div className="grid gap-3 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <div key={i} className="orion-panel h-40 animate-pulse rounded-2xl" />)}</div>;
}

function Failed({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="orion-panel flex flex-col items-start gap-3 rounded-2xl p-5">
      <p className="text-sm text-destructive">{friendlyError(error)}</p>
      <button type="button" onClick={retry} className="rounded-lg border border-border px-3 py-1.5 text-sm">Try again</button>
    </div>
  );
}

// ── tabs ─────────────────────────────────────────────────────────────────
const TABS = [
  { id: "overview", label: "Overview" },
  { id: "plan", label: "Plan & usage" },
  { id: "spend", label: "Spend" },
  { id: "ai", label: "AI & API cost" },
  { id: "connectors", label: "Connectors" },
  { id: "documents", label: "Documents" },
  { id: "people", label: "People & teams" },
  { id: "work", label: "Work" },
] as const;
type Tab = (typeof TABS)[number]["id"];

export function CompanyWorkspace() {
  const overview = useOverview();
  const now = useNow();
  const [tab, setTab] = useState<Tab>("overview");

  useEffect(() => {
    const wanted = window.location.hash.slice(1) as Tab;
    if (TABS.some((t) => t.id === wanted)) queueMicrotask(() => setTab(wanted));
  }, []);
  function open(next: Tab) {
    setTab(next);
    window.history.replaceState(null, "", `#${next}`);
  }

  const o = overview.data;
  const k = o?.kpis;
  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center gap-4">
        <CompanyLogo name={o?.workspace.name ?? ""} logo={o?.workspace.logo ?? null} />
        <div className="min-w-0">
          <h1 className="truncate text-xl font-semibold tracking-tight text-foreground">{o?.workspace.name ?? "Your company"}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Plan, spending, people, work, connectors and documents.</p>
        </div>
      </header>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" aria-label="Company at a glance">
        <KpiCard label="Spend this month" value={k ? inr(k.spend_month_inr) : "—"} note={k ? `AI ${inr(k.ai_cost_month_inr)} (estimated)` : undefined} icon={Wallet} tone="text-primary border-primary/25 bg-primary/10" onClick={() => open("spend")} active={tab === "spend"} />
        <KpiCard label="Plan" value={o?.workspace.plan_label ?? "—"} note={o?.workspace.expires_at ? `Renews ${day(o.workspace.expires_at)}` : "No end date"} icon={Building2} tone="text-info border-info/25 bg-info/10" onClick={() => open("plan")} active={tab === "plan"} />
        <KpiCard label="People" value={k ? `${k.people_total}${o?.seats.limit ? ` / ${o.seats.limit}` : ""}` : "—"} note={k ? `${k.people_active_today} active today` : undefined} icon={Users} tone="text-success border-success/25 bg-success/10" onClick={() => open("people")} active={tab === "people"} />
        <KpiCard label="Open tasks" value={k ? num.format(k.open_tasks) : "—"} note={k ? `${k.overdue_tasks} overdue · ${k.done_this_month} done this month` : undefined} icon={CheckSquare} tone="text-warning border-warning/25 bg-warning/10" onClick={() => open("work")} active={tab === "work"} />
        <KpiCard label="Active sessions" value={k ? num.format(k.active_sessions) : "—"} note={k ? `${k.teams} teams` : undefined} icon={CalendarRange} tone="text-[#b9a7ff] border-[#9b7cff]/25 bg-[#9b7cff]/10" onClick={() => open("work")} />
        <KpiCard label="Connectors healthy" value={k ? `${k.connectors_ok} / ${k.connectors_total}` : "—"} note={k ? `${num.format(k.documents)} documents` : undefined} icon={Blocks} tone="text-primary border-primary/25 bg-primary/10" onClick={() => open("connectors")} active={tab === "connectors"} />
      </section>

      <nav className="flex gap-1 overflow-x-auto border-b border-border" role="tablist" aria-label="Company sections">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => open(t.id)} className={cn("relative shrink-0 px-3 py-2.5 text-sm text-muted-foreground transition hover:text-foreground", tab === t.id && "text-primary after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-primary")}>
            {t.label}
          </button>
        ))}
      </nav>

      {overview.isError && !o ? <Failed error={overview.error} retry={() => void overview.refetch()} /> : null}
      {tab === "overview" ? <OverviewTab now={now} /> : null}
      {tab === "plan" ? <PlanTab /> : null}
      {tab === "spend" ? <SpendTab /> : null}
      {tab === "ai" ? <AiTab /> : null}
      {tab === "connectors" ? <ConnectorsTab now={now} /> : null}
      {tab === "documents" ? <DocumentsTab now={now} /> : null}
      {tab === "people" ? <PeopleTab now={now} /> : null}
      {tab === "work" ? <WorkTab /> : null}
    </div>
  );
}

// ── company logo ─────────────────────────────────────────────────────────
/** Shrink to at most 256 px and re-encode, so any photo fits the 300 KB limit. */
async function toLogo(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 256 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("This browser can't prepare the image");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const webp = canvas.toDataURL("image/webp", 0.9);
    return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

const noStore = () => () => {};

function CompanyLogo({ name, logo }: { name: string; logo: string | null }) {
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  // A logo uploaded for this company in Contacts & Companies, until one is saved here.
  const local = useSyncExternalStore(
    noStore,
    () => (name ? localStorage.getItem(companyLogoStorageKey(name)) : null),
    () => null,
  );
  const shown = logo ?? local;
  const initials = name.split(/\s+/).filter(Boolean).map((w) => w[0]).join("").slice(0, 2).toUpperCase() || "?";

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return void toast.error("Use a PNG, JPEG or WebP image");
    setBusy(true);
    try {
      await crmApi("/api/v1/company/logo", { method: "PUT", body: { data_url: await toLogo(file) } });
      await client.invalidateQueries({ queryKey: ["orion", "company"] });
      toast.success("Company logo updated");
    } catch (caught) {
      toast.error(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await crmApi("/api/v1/company/logo", { method: "DELETE" });
      await client.invalidateQueries({ queryKey: ["orion", "company"] });
      toast.success("Company logo removed");
    } catch (caught) {
      toast.error(friendlyError(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="group relative shrink-0">
      <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={upload} />
      <button
        type="button"
        disabled={busy}
        onClick={() => input.current?.click()}
        title={shown ? "Change logo" : "Upload logo"}
        aria-label={shown ? "Change company logo" : "Upload company logo"}
        className="relative grid h-14 w-14 place-items-center overflow-hidden rounded-2xl border border-border bg-foreground/[0.04] outline-none transition hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-primary"
      >
        {shown ? (
          // eslint-disable-next-line @next/next/no-img-element -- a data: URL the user uploaded
          <img src={shown} alt={`${name} logo`} className="h-full w-full object-contain p-1.5" />
        ) : (
          <span className="text-lg font-semibold text-primary">{initials}</span>
        )}
        <span className="absolute inset-0 grid place-items-center bg-black/60 text-[11px] font-medium text-white opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
          {busy ? "Saving…" : shown ? "Change" : "Upload"}
        </span>
      </button>
      {logo ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => void remove()}
          aria-label="Remove company logo"
          title="Remove logo"
          className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full border border-border bg-background text-[11px] text-muted-foreground opacity-0 transition hover:text-destructive group-hover:opacity-100 focus-visible:opacity-100"
        >
          ×
        </button>
      ) : null}
    </span>
  );
}

// ── overview ─────────────────────────────────────────────────────────────
function OverviewTab({ now }: { now: number }) {
  const { data: o } = useOverview();
  const spend = useSpend().data;
  const work = useWork().data;
  if (!o) return <Loading />;
  const max = Math.max(1, ...(spend?.months.map((m) => m.total_inr) ?? [1]));
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      <Panel title="Spend, last 6 months" className="lg:col-span-2">
        {spend ? (
          <div className="flex h-48 items-stretch gap-3">
            {spend.months.map((m) => (
              <div key={m.month} className="flex h-full min-w-0 flex-1 flex-col items-center gap-1.5">
                <span className="text-xs text-muted-foreground">{m.total_inr ? inrFmt.format(m.total_inr) : ""}</span>
                <span className="flex w-full min-h-0 flex-1 items-end justify-center">
                  <span className="flex w-full max-w-14 flex-col overflow-hidden rounded-md transition-[height] duration-500" style={{ height: `${Math.max(3, (m.total_inr / max) * 100)}%` }} title={`Expenses ${inr(m.expenses_inr)} · Plan ${inr(m.plan_inr)} · AI ${inr(m.ai_inr)}`}>
                    <span className="block shrink-0 bg-primary/40" style={{ height: `${(m.ai_inr / Math.max(1, m.total_inr)) * 100}%` }} />
                    <span className="block shrink-0 bg-info/60" style={{ height: `${(m.plan_inr / Math.max(1, m.total_inr)) * 100}%` }} />
                    <span className="block shrink-0 bg-primary" style={{ height: `${(m.expenses_inr / Math.max(1, m.total_inr)) * 100}%` }} />
                  </span>
                </span>
                <span className="text-xs text-muted-foreground">{monthName(m.month)}</span>
              </div>
            ))}
          </div>
        ) : <div className="h-40 animate-pulse rounded-xl bg-foreground/[0.04]" />}
        <p className="mt-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-primary" />Expenses</span>
          <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-info/60" />ORION plan</span>
          <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-primary/40" />AI (estimated)</span>
        </p>
      </Panel>
      <Panel title="Plan & usage">
        <div className="space-y-4">
          <Meter label="Seats" data={o.seats} unit="people" />
          <Meter label="Nova questions" data={o.usage.nova_questions} unit="this month" />
          <Meter label="Automation runs" data={o.usage.automation_runs} unit="this month" />
        </div>
      </Panel>
      <Panel title="Overdue work" className="lg:col-span-2">
        {work?.overdue.length ? (
          <ul className="divide-y divide-border">
            {work.overdue.slice(0, 6).map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="min-w-0 truncate text-foreground">{t.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{t.who} · <span className="text-destructive">{t.days_late} d late</span></span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">Nothing overdue. Nice.</p>}
      </Panel>
      <Panel title="Latest activity">
        <ul className="space-y-2.5">
          {o.recent.slice(0, 8).map((e, i) => (
            <li key={i} className="flex gap-2.5 text-sm">
              <Activity className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
              <span className="min-w-0"><span className="text-foreground">{e.who}</span> <span className="text-muted-foreground">{e.what}</span><span className="block text-xs text-muted-foreground">{ago(e.at, now)}</span></span>
            </li>
          ))}
          {!o.recent.length ? <li className="text-sm text-muted-foreground">No activity yet.</li> : null}
        </ul>
      </Panel>
    </div>
  );
}

// ── plan ─────────────────────────────────────────────────────────────────
function PlanTab() {
  const { data: o } = useOverview();
  if (!o) return <Loading />;
  const w = o.workspace;
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Panel title="Your plan">
        <dl className="grid grid-cols-2 gap-3 text-sm">
          {[
            ["Plan", w.plan_label],
            ["Price", w.plan_monthly_inr ? `${inr(w.plan_monthly_inr)} / month` : "—"],
            ["Renews", day(w.expires_at)],
            ["Days left", w.days_left === null ? "—" : String(w.days_left)],
          ].map(([label, value]) => (
            <div key={label} className="orion-glass-control rounded-xl p-3"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 font-medium text-foreground">{value}</dd></div>
          ))}
        </dl>
        {w.days_left !== null && w.days_left <= 14 ? (
          <p className="mt-3 flex items-center gap-2 text-sm text-warning"><AlertTriangle className="h-4 w-4" />Your plan ends in {w.days_left} days. Renew it from the Plan page.</p>
        ) : null}
      </Panel>
      <Panel title="Usage this month">
        <div className="space-y-4">
          <Meter label="Seats" data={o.seats} unit="people" />
          <Meter label="Nova questions" data={o.usage.nova_questions} unit="questions" />
          <Meter label="Automation runs" data={o.usage.automation_runs} unit="runs" />
        </div>
      </Panel>
    </div>
  );
}

// ── spend ────────────────────────────────────────────────────────────────
const blank = (): ExpenseInput => ({ spent_on: new Date().toLocaleDateString("en-CA"), category: "Software", vendor: "", amount: 0, currency: "INR", note: "" });

function SpendTab() {
  const spend = useSpend();
  const { add, change, remove } = useExpenseMutations();
  const [draft, setDraft] = useState<ExpenseInput>(blank);
  const [editing, setEditing] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<string | null>(null);
  const data = spend.data;
  const max = useMemo(() => Math.max(1, ...(data?.by_category.map((c) => c.inr) ?? [1])), [data]);
  if (spend.isError && !data) return <Failed error={spend.error} retry={() => void spend.refetch()} />;
  if (!data) return <Loading />;
  const current = data.months[data.months.length - 1];

  function submit(event: FormEvent) {
    event.preventDefault();
    const body = { ...draft, vendor: draft.vendor.trim(), note: draft.note?.trim() || null, amount: Number(draft.amount) };
    const done = { onSuccess: () => { toast.success(editing ? "Expense updated" : "Expense added"); setDraft(blank()); setEditing(null); }, onError: (e: Error) => toast.error(friendlyError(e)) };
    if (editing) change.mutate({ id: editing, ...body }, done);
    else add.mutate(body, done);
  }
  function edit(e: Expense) {
    setEditing(e.id);
    setDraft({ spent_on: e.spent_on, category: e.category, vendor: e.vendor, amount: e.amount, currency: e.currency, note: e.note ?? "" });
  }
  const busy = add.isPending || change.isPending;
  const field = "orion-glass-control h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus:border-primary/50";

  return (
    <div className="grid gap-3 lg:grid-cols-3">
      <Panel title={`This month: ${inr(current?.total_inr ?? 0)}`}>
        <ul className="space-y-3">
          {data.by_category.map((c) => (
            <li key={c.category} className="space-y-1">
              <div className="flex justify-between text-sm"><span className="text-muted-foreground">{c.category}</span><span className="font-medium text-foreground">{inr(c.inr)}</span></div>
              <Bar value={c.inr} max={max} />
            </li>
          ))}
          {!data.by_category.length ? <li className="text-sm text-muted-foreground">Nothing spent this month yet.</li> : null}
        </ul>
        <p className="mt-4 text-xs text-muted-foreground">AI cost is estimated from usage at $1 = ₹{data.rate_usd_inr}.</p>
      </Panel>

      <Panel title={editing ? "Edit expense" : "Add an expense"} className="lg:col-span-2" action={editing ? <button type="button" onClick={() => { setEditing(null); setDraft(blank()); }} className="text-xs text-muted-foreground hover:text-foreground">Cancel edit</button> : null}>
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-6">
          <label className="text-xs text-muted-foreground xl:col-span-1">Date<input id="exp-date" type="date" required value={draft.spent_on} max={new Date().toLocaleDateString("en-CA")} onChange={(e) => setDraft({ ...draft, spent_on: e.target.value })} className={cn(field, "mt-1")} /></label>
          <label className="text-xs text-muted-foreground xl:col-span-1">Category<select id="exp-category" value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value })} className={cn(field, "mt-1")}>{data.categories.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label className="text-xs text-muted-foreground xl:col-span-2">Paid to<input id="exp-vendor" required maxLength={120} placeholder="e.g. AWS, Figma, Office rent" value={draft.vendor} onChange={(e) => setDraft({ ...draft, vendor: e.target.value })} className={cn(field, "mt-1")} /></label>
          <label className="text-xs text-muted-foreground">Amount<input id="exp-amount" type="number" required min="0.01" step="0.01" value={draft.amount || ""} onChange={(e) => setDraft({ ...draft, amount: Number(e.target.value) })} className={cn(field, "mt-1")} /></label>
          <label className="text-xs text-muted-foreground">Currency<select id="exp-currency" value={draft.currency} onChange={(e) => setDraft({ ...draft, currency: e.target.value as "INR" | "USD" })} className={cn(field, "mt-1")}><option value="INR">₹ INR</option><option value="USD">$ USD</option></select></label>
          <label className="text-xs text-muted-foreground sm:col-span-2 xl:col-span-5">Note (optional)<input id="exp-note" maxLength={1000} value={draft.note ?? ""} onChange={(e) => setDraft({ ...draft, note: e.target.value })} className={cn(field, "mt-1")} /></label>
          <button type="submit" disabled={busy} className="orion-add-widget flex h-10 items-center justify-center gap-2 self-end rounded-lg px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60">
            {editing ? <Pencil className="h-4 w-4" /> : <Plus className="h-4 w-4" />}{busy ? "Saving…" : editing ? "Save" : "Add"}
          </button>
        </form>
      </Panel>

      <Panel title="Expenses" className="lg:col-span-3">
        {data.expenses.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-2 font-medium">Date</th><th className="font-medium">Paid to</th><th className="font-medium">Category</th><th className="text-right font-medium">Amount</th><th className="font-medium pl-4">Added by</th><th /></tr></thead>
              <tbody className="divide-y divide-border">
                {data.expenses.map((e) => (
                  <tr key={e.id}>
                    <td className="py-2 text-muted-foreground">{day(e.spent_on)}</td>
                    <td className="text-foreground">{e.vendor}{e.note ? <span className="block text-xs text-muted-foreground">{e.note}</span> : null}</td>
                    <td className="text-muted-foreground">{e.category}</td>
                    <td className="text-right font-medium text-foreground">{e.currency === "USD" ? `$${e.amount.toFixed(2)}` : inr(e.amount)}{e.currency === "USD" ? <span className="block text-xs font-normal text-muted-foreground">{inr(e.amount_inr)}</span> : null}</td>
                    <td className="pl-4 text-muted-foreground">{e.added_by || "—"}</td>
                    <td className="text-right">
                      {confirm === e.id ? (
                        <span className="flex justify-end gap-2"><button type="button" onClick={() => remove.mutate(e.id, { onSuccess: () => toast.success("Expense removed"), onSettled: () => setConfirm(null) })} className="text-xs font-medium text-destructive">Remove</button><button type="button" onClick={() => setConfirm(null)} className="text-xs text-muted-foreground">Keep</button></span>
                      ) : (
                        <span className="flex justify-end gap-1">
                          <button type="button" aria-label={`Edit ${e.vendor}`} onClick={() => edit(e)} className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/[0.07] hover:text-foreground"><Pencil className="h-3.5 w-3.5" /></button>
                          <button type="button" aria-label={`Remove ${e.vendor}`} onClick={() => setConfirm(e.id)} className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState icon={Wallet} title="No expenses yet" description="Add what the company pays for: software, infrastructure, salaries. The ORION plan and AI cost are counted for you." />}
      </Panel>
    </div>
  );
}

// ── AI & API ─────────────────────────────────────────────────────────────
function AiTab() {
  const ai = useAi();
  const conn = useConnectors().data;
  const d = ai.data;
  if (ai.isError && !d) return <Failed error={ai.error} retry={() => void ai.refetch()} />;
  if (!d) return <Loading />;
  const max = Math.max(1, ...d.months.map((m) => m.cost_inr));
  const month = d.months[d.months.length - 1];
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      <Panel title="AI cost by month (estimated)" className="lg:col-span-2">
        <ul className="space-y-2.5">
          {d.months.map((m) => (
            <li key={m.month} className="grid grid-cols-[64px_minmax(0,1fr)_88px] items-center gap-3 text-sm">
              <span className="text-muted-foreground">{monthName(m.month)}</span>
              <Bar value={m.cost_inr} max={max} />
              <span className="text-right font-medium text-foreground">{inr(m.cost_inr)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-muted-foreground">Calls and tokens are exact. Cost uses the price list in settings at $1 = ₹{d.rate_usd_inr}.</p>
      </Panel>
      <Panel title="This month">
        <dl className="grid grid-cols-2 gap-3 text-sm">
          {[
            ["AI calls", num.format(month?.calls ?? 0)],
            ["Tokens", num.format(month?.tokens ?? 0)],
            ["Nova questions", num.format(d.questions_this_month)],
            ["Per question", d.cost_per_question_inr === null ? "—" : inr(d.cost_per_question_inr)],
          ].map(([label, value]) => (
            <div key={label} className="orion-glass-control rounded-xl p-3"><dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 font-medium text-foreground">{value}</dd></div>
          ))}
        </dl>
      </Panel>
      <Panel title="By model, this month" className="lg:col-span-2">
        {d.by_model.length ? (
          <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-2 font-medium">Model</th><th className="text-right font-medium">Calls</th><th className="text-right font-medium">Failed</th><th className="text-right font-medium">Tokens</th><th className="text-right font-medium">Cost</th></tr></thead>
            <tbody className="divide-y divide-border">{d.by_model.map((m) => (
              <tr key={m.model}><td className="py-2 font-mono text-xs text-foreground">{m.model}</td><td className="text-right">{num.format(m.calls)}</td><td className={cn("text-right", m.failed ? "text-destructive" : "text-muted-foreground")}>{num.format(m.failed)}</td><td className="text-right text-muted-foreground">{num.format(m.tokens)}</td><td className="text-right font-medium text-foreground">{inr(m.cost_inr)}</td></tr>
            ))}</tbody>
          </table></div>
        ) : <p className="text-sm text-muted-foreground">No AI calls this month yet.</p>}
      </Panel>
      <Panel title="By job, this month">
        <ul className="space-y-2 text-sm">
          {d.by_job.map((j) => (
            <li key={j.job} className="flex justify-between gap-2"><span className="text-muted-foreground">{j.job}</span><span className="text-foreground">{num.format(j.calls)} calls · {(j.avg_ms / 1000).toFixed(1)} s</span></li>
          ))}
          {!d.by_job.length ? <li className="text-muted-foreground">Nothing yet.</li> : null}
        </ul>
      </Panel>
      <Panel title="API keys & webhooks" className="lg:col-span-3">
        <div className="grid gap-4 md:grid-cols-2">
          <ul className="space-y-2 text-sm">
            {conn?.api_keys.map((k) => (
              <li key={k.prefix} className="flex items-center justify-between gap-2"><span className="flex min-w-0 items-center gap-2"><KeyRound className="h-3.5 w-3.5 shrink-0 text-primary" /><span className="truncate text-foreground">{k.name}</span><span className="font-mono text-xs text-muted-foreground">{k.prefix}…</span></span><span className={cn("shrink-0 text-xs", k.active ? "text-muted-foreground" : "text-destructive")}>{k.active ? `used ${k.last_used_at ? day(k.last_used_at) : "never"}` : "revoked"}</span></li>
            ))}
            {conn && !conn.api_keys.length ? <li className="text-muted-foreground">No API keys.</li> : null}
          </ul>
          <ul className="space-y-2 text-sm">
            {conn?.webhooks.map((w, i) => (
              <li key={i} className="flex items-center justify-between gap-2"><span className="flex min-w-0 items-center gap-2"><Webhook className="h-3.5 w-3.5 shrink-0 text-primary" /><span className="truncate text-foreground">{w.host}</span></span><span className="shrink-0 text-xs text-muted-foreground">{w.events.length} events{w.active ? "" : " · paused"}</span></li>
            ))}
            {conn && !conn.webhooks.length ? <li className="text-muted-foreground">No webhooks.</li> : null}
            {conn ? <li className="text-xs text-muted-foreground">AakaarIO events, last 30 days: {num.format(conn.aakaario_events.last_30_days)}{conn.aakaario_events.failed ? `, ${conn.aakaario_events.failed} failed` : ""}</li> : null}
          </ul>
        </div>
      </Panel>
    </div>
  );
}

// ── connectors ───────────────────────────────────────────────────────────
function ConnectorsTab({ now }: { now: number }) {
  const q = useConnectors();
  const d = q.data;
  if (q.isError && !d) return <Failed error={q.error} retry={() => void q.refetch()} />;
  if (!d) return <Loading />;
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <Panel title="Integrations">
        {d.integrations.length ? (
          <ul className="divide-y divide-border">
            {d.integrations.map((c) => (
              <li key={c.provider + (c.account ?? "")} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="flex items-center gap-2 font-medium capitalize text-foreground"><span className={cn("h-2 w-2 rounded-full", c.healthy ? "bg-success" : "bg-destructive")} />{c.provider.replace(/_/g, " ")}</span>
                  <span className="block truncate text-xs text-muted-foreground">{c.account ?? "—"} · connected {day(c.connected_at)}</span>
                  {c.error ? <span className="block text-xs text-destructive">{c.error}</span> : null}
                </span>
                <span className="shrink-0 text-xs text-muted-foreground">checked {ago(c.last_check_at, now)}</span>
              </li>
            ))}
          </ul>
        ) : <EmptyState icon={Blocks} title="No integrations yet" description="Connect Google Calendar, Slack or others from the Connectors page." />}
      </Panel>
      <Panel title="GitHub">
        {d.github.length ? (
          <ul className="space-y-3">
            {d.github.map((g) => (
              <li key={g.account} className="text-sm">
                <span className="flex items-center gap-2 font-medium text-foreground"><Github className="h-4 w-4" />{g.account}<span className={cn("text-xs font-normal", g.status === "active" ? "text-success" : "text-warning")}>{g.status}</span></span>
                <span className="mt-1 flex flex-wrap gap-1.5">{g.repos.map((r) => <span key={r} className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">{r}</span>)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">GitHub isn&apos;t connected.</p>}
      </Panel>
    </div>
  );
}

// ── documents ────────────────────────────────────────────────────────────
type Access = { visibility: "admins" | "people"; allowed: string[] };

function AccessPicker({ value, onChange, admins }: { value: Access; onChange: (v: Access) => void; admins: { id: string; name: string }[] }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-xs text-muted-foreground">Who can see it (the Owner always can)</legend>
      <div className="flex flex-wrap gap-2">
        {(["admins", "people"] as const).map((v) => (
          <label key={v} className={cn("flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm", value.visibility === v ? "border-primary/50 bg-primary/10 text-foreground" : "border-border text-muted-foreground")}>
            <input type="radio" name="doc-visibility" className="accent-primary" checked={value.visibility === v} onChange={() => onChange({ ...value, visibility: v })} />
            {v === "admins" ? "All Admins" : "Only selected Admins"}
          </label>
        ))}
      </div>
      {value.visibility === "people" ? (
        admins.length ? (
          <div className="flex flex-wrap gap-2">
            {admins.map((a) => {
              const on = value.allowed.includes(a.id);
              return (
                <label key={a.id} className={cn("flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1 text-xs", on ? "border-primary/50 bg-primary/10 text-foreground" : "border-border text-muted-foreground")}>
                  <input type="checkbox" className="accent-primary" checked={on} onChange={() => onChange({ ...value, allowed: on ? value.allowed.filter((x) => x !== a.id) : [...value.allowed, a.id] })} />
                  {a.name}
                </label>
              );
            })}
          </div>
        ) : <p className="text-xs text-muted-foreground">There are no other Admins yet: only you and the Owner will see it.</p>
      ) : null}
    </fieldset>
  );
}

function rememberReturn() {
  try {
    sessionStorage.setItem("orion:vault-return", "/company#documents");
  } catch {
    /* storage blocked: they come back by hand */
  }
}

function CompanyDocsPanel({ now }: { now: number }) {
  const router = useRouter();
  const openVault = () => {
    rememberReturn();
    router.push("/vault");
  };
  const q = useCompanyDocs();
  const { change, remove, refresh } = useDocMutations();
  const fileInput = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [access, setAccess] = useState<Access>({ visibility: "admins", allowed: [] });
  const [storage, setStorage] = useState<"normal" | "vault">("normal");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [editAccess, setEditAccess] = useState<Access>({ visibility: "admins", allowed: [] });
  const [confirm, setConfirm] = useState<string | null>(null);
  const d = q.data;
  if (q.isError && !d) return <Failed error={q.error} retry={() => void q.refetch()} />;
  if (!d) return <Loading />;

  async function add(event: FormEvent) {
    event.preventDefault();
    if (!file || !d) return;
    if (file.size > d.max_file) return void toast.error(`Files can be up to ${Math.round(d.max_file / 1024 / 1024)} MB`);
    setBusy(true);
    try {
      await uploadCompanyDoc(file, { storage: d.is_owner ? storage : "normal", ...access });
      await refresh();
      toast.success(`${file.name} added`);
      setFile(null);
      setAccess({ visibility: "admins", allowed: [] });
      setStorage("normal");
      if (fileInput.current) fileInput.current.value = "";
    } catch (caught) {
      toast.error(serverWords(caught));
    } finally {
      setBusy(false);
    }
  }

  async function open(doc: CompanyDoc) {
    try {
      await downloadCompanyDoc(doc);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 423) {
        toast.message("This is a Vault document", {
          description: "Confirm it's you in the Vault, then you'll come straight back here.",
          action: { label: "Unlock", onClick: openVault },
        });
      } else toast.error(serverWords(caught));
    }
  }

  return (
    <Panel title={`Company documents · ${d.documents.length} · ${bytes(d.used)} of ${bytes(d.quota)}`} className="lg:col-span-3">
      <form onSubmit={add} className="space-y-3 rounded-xl border border-border p-3">
        <div className="flex flex-wrap items-center gap-3">
          <input ref={fileInput} id="doc-file" type="file" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="max-w-full text-sm text-muted-foreground file:mr-3 file:rounded-lg file:border-0 file:bg-foreground/[0.08] file:px-3 file:py-2 file:text-sm file:text-foreground" />
          {d.is_owner ? (
            <label className="flex items-center gap-2 text-xs text-muted-foreground">Keep it in
              <select id="doc-storage" value={storage} onChange={(e) => setStorage(e.target.value as "normal" | "vault")} className="orion-glass-control h-9 rounded-lg px-2 text-sm text-foreground">
                <option value="normal">Normal</option>
                <option value="vault">Vault (needs unlock to open)</option>
              </select>
            </label>
          ) : null}
        </div>
        <AccessPicker value={access} onChange={setAccess} admins={d.admins} />
        <button type="submit" disabled={!file || busy} className="orion-add-widget flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50">
          <Plus className="h-4 w-4" />{busy ? "Adding…" : "Add document"}
        </button>
      </form>

      <ul className="mt-3 divide-y divide-border">
        {d.documents.map((doc) => (
          <li key={doc.id} className="py-3 text-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <span className="flex min-w-0 items-start gap-2.5">
                {doc.storage === "vault" ? <Lock className="mt-0.5 h-4 w-4 shrink-0 text-primary" /> : <FileText className="mt-0.5 h-4 w-4 shrink-0 text-primary" />}
                <span className="min-w-0">
                  <span className="block truncate font-medium text-foreground">{doc.name}{doc.storage === "vault" ? <span className="ml-2 rounded-full border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">Vault</span> : null}</span>
                  <span className="block text-xs text-muted-foreground">
                    {bytes(doc.size)} · {doc.by || "—"} · {ago(doc.at, now)} · {doc.visibility === "admins" ? "All Admins" : doc.allowed_names.length ? `Only ${doc.allowed_names.join(", ")}` : "Only the Owner and whoever added it"}
                  </span>
                </span>
              </span>
              <span className="flex shrink-0 flex-wrap gap-1.5">
                <button type="button" onClick={() => void open(doc)} className="rounded-lg border border-border px-2.5 py-1 text-xs text-foreground hover:bg-foreground/[0.06]">Open</button>
                {doc.can_manage ? (
                  <>
                    <button type="button" onClick={() => { setEditing(editing === doc.id ? null : doc.id); setEditAccess({ visibility: doc.visibility, allowed: doc.allowed }); }} className="rounded-lg border border-border px-2.5 py-1 text-xs text-foreground hover:bg-foreground/[0.06]">Access</button>
                    {d.is_owner ? (
                      <button type="button" disabled={change.isPending} onClick={() => change.mutate({ id: doc.id, visibility: doc.visibility, allowed: doc.allowed, storage: doc.storage === "vault" ? "normal" : "vault" }, { onSuccess: () => toast.success(doc.storage === "vault" ? "Moved to Normal" : "Moved to the Vault"), onError: (e) => toast.error(serverWords(e)) })} className="rounded-lg border border-border px-2.5 py-1 text-xs text-foreground hover:bg-foreground/[0.06]">
                        {doc.storage === "vault" ? "Move to Normal" : "Move to Vault"}
                      </button>
                    ) : null}
                    {confirm === doc.id ? (
                      <>
                        <button type="button" onClick={() => remove.mutate(doc.id, { onSuccess: () => toast.success("Document removed"), onSettled: () => setConfirm(null) })} className="rounded-lg px-2.5 py-1 text-xs font-medium text-destructive">Delete</button>
                        <button type="button" onClick={() => setConfirm(null)} className="rounded-lg px-2.5 py-1 text-xs text-muted-foreground">Keep</button>
                      </>
                    ) : (
                      <button type="button" aria-label={`Delete ${doc.name}`} onClick={() => setConfirm(doc.id)} className="grid h-7 w-7 place-items-center rounded-lg text-muted-foreground hover:bg-destructive/10 hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>
                    )}
                  </>
                ) : null}
              </span>
            </div>
            {editing === doc.id ? (
              <div className="mt-3 space-y-3 rounded-xl border border-border p-3">
                <AccessPicker value={editAccess} onChange={setEditAccess} admins={d.admins} />
                <div className="flex gap-2">
                  <button type="button" disabled={change.isPending} onClick={() => change.mutate({ id: doc.id, ...editAccess }, { onSuccess: () => { toast.success("Access updated"); setEditing(null); }, onError: (e) => toast.error(serverWords(e)) })} className="orion-add-widget rounded-lg px-3 py-1.5 text-xs font-semibold text-primary-foreground">Save access</button>
                  <button type="button" onClick={() => setEditing(null)} className="rounded-lg px-3 py-1.5 text-xs text-muted-foreground">Cancel</button>
                </div>
              </div>
            ) : null}
          </li>
        ))}
        {!d.documents.length ? <li className="py-4 text-sm text-muted-foreground">No company documents yet. Add contracts, policies or board papers above.</li> : null}
      </ul>
    </Panel>
  );
}

/** The server's own words (who can be chosen, size limits, Vault rules). */
function serverWords(caught: unknown): string {
  if (caught instanceof ApiError && caught.status !== 0) {
    const body = caught.detail as { detail?: unknown } | undefined;
    if (body && typeof body.detail === "string") return body.detail;
  }
  return friendlyError(caught);
}

function DocumentsTab({ now }: { now: number }) {
  const q = useDocuments();
  const d = q.data;
  if (q.isError && !d) return <Failed error={q.error} retry={() => void q.refetch()} />;
  if (!d) return <Loading />;
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      <CompanyDocsPanel now={now} />
      <Panel title={`Secure Vault folders · ${num.format(d.total_files)} files · ${bytes(d.total_size)}`}>
        <ul className="space-y-2 text-sm">
          {d.folders.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2">{f.private ? <Lock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> : <FileText className="h-3.5 w-3.5 shrink-0 text-primary" />}<span className={cn("truncate", f.private ? "text-muted-foreground" : "text-foreground")}>{f.name}</span></span>
              <span className="shrink-0 text-xs text-muted-foreground">{f.files} · {bytes(f.size)}</span>
            </li>
          ))}
          {!d.folders.length ? <li className="text-muted-foreground">The Vault is empty.</li> : null}
        </ul>
      </Panel>
      <Panel title="Recently added to the Vault" className="lg:col-span-2">
        {d.recent.length ? (
          <ul className="divide-y divide-border">
            {d.recent.map((f, i) => (
              <li key={i} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span className="flex min-w-0 items-center gap-2"><FileText className="h-4 w-4 shrink-0 text-primary" /><span className="min-w-0"><span className="block truncate text-foreground">{f.name}</span><span className="block text-xs text-muted-foreground">{f.folder}{f.by ? ` · ${f.by}` : ""}</span></span></span>
                <span className="shrink-0 text-xs text-muted-foreground">{bytes(f.size)} · {ago(f.at, now)}</span>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">No documents yet.</p>}
      </Panel>
    </div>
  );
}

// ── people ───────────────────────────────────────────────────────────────
function PeopleTab({ now }: { now: number }) {
  const q = usePeople();
  const d = q.data;
  if (q.isError && !d) return <Failed error={q.error} retry={() => void q.refetch()} />;
  if (!d) return <Loading />;
  const maxLevel = Math.max(1, ...d.by_level.map((l) => l.count));
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      <Panel title="By level">
        <ul className="space-y-2.5">{d.by_level.map((l) => (
          <li key={l.level} className="grid grid-cols-[90px_minmax(0,1fr)_32px] items-center gap-3 text-sm"><span className="text-muted-foreground">{l.name}</span><Bar value={l.count} max={maxLevel} /><span className="text-right font-medium text-foreground">{l.count}</span></li>
        ))}</ul>
        <p className="mt-4 text-xs text-muted-foreground">{d.invites_pending} invitation{d.invites_pending === 1 ? "" : "s"} waiting · {d.departments.length} departments</p>
      </Panel>
      <Panel title="Teams" className="lg:col-span-2">
        {d.teams.length ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {d.teams.map((t) => (
              <article key={t.id} className="orion-glass-control rounded-xl p-3">
                <h3 className="text-sm font-medium text-foreground">{t.name} <span className="text-xs font-normal text-muted-foreground">· {t.members.length} people</span></h3>
                <p className="mt-1.5 text-xs text-muted-foreground">{t.members.map((m) => m.name).join(", ") || "No members yet"}</p>
              </article>
            ))}
          </div>
        ) : <p className="text-sm text-muted-foreground">No teams yet.</p>}
      </Panel>
      <Panel title="Everyone" className="lg:col-span-3">
        <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-sm">
          <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-2 font-medium">Person</th><th className="font-medium">Level</th><th className="text-right font-medium">Open</th><th className="text-right font-medium">Overdue</th><th className="text-right font-medium">Done this month</th><th className="pl-4 font-medium">Last signed in</th></tr></thead>
          <tbody className="divide-y divide-border">{d.people.map((p) => (
            <tr key={p.id} className={cn(!p.active && "opacity-50")}>
              <td className="py-2"><span className="flex items-center gap-2"><span className={cn("h-2 w-2 shrink-0 rounded-full", p.active_today ? "bg-success" : "bg-foreground/20")} title={p.active_today ? "Active today" : ""} /><span className="min-w-0"><span className="block truncate text-foreground">{p.name}{!p.active ? " (blocked)" : ""}</span><span className="block truncate text-xs text-muted-foreground">{p.email}</span></span></span></td>
              <td className="text-muted-foreground">{p.level_name}</td>
              <td className="text-right">{p.open_tasks}</td>
              <td className={cn("text-right", p.overdue_tasks ? "text-destructive" : "text-muted-foreground")}>{p.overdue_tasks}</td>
              <td className="text-right text-muted-foreground">{p.done_this_month}</td>
              <td className="pl-4 text-muted-foreground">{ago(p.last_seen, now)}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </Panel>
    </div>
  );
}

// ── work ─────────────────────────────────────────────────────────────────
const REPORT_KIND: Record<string, string> = { week: "Weekly", mid_week: "Mid-week", final: "Final" };
const STATE_TONE = { active: "text-success", upcoming: "text-info", overdue: "text-destructive", closed: "text-muted-foreground" } as const;

function WorkTab() {
  const q = useWork();
  const d = q.data;
  if (q.isError && !d) return <Failed error={q.error} retry={() => void q.refetch()} />;
  if (!d) return <Loading />;
  const maxOpen = Math.max(1, ...d.by_team.map((t) => t.open));
  return (
    <div className="grid gap-3 lg:grid-cols-3">
      <Panel title="Open tasks by team">
        <ul className="space-y-2.5">{d.by_team.map((t) => (
          <li key={t.team} className="space-y-1"><div className="flex justify-between text-sm"><span className="text-muted-foreground">{t.team}</span><span className="text-foreground">{t.open}{t.overdue ? <span className="text-destructive"> · {t.overdue} late</span> : null}</span></div><Bar value={t.open} max={maxOpen} /></li>
        ))}{!d.by_team.length ? <li className="text-sm text-muted-foreground">No open tasks.</li> : null}</ul>
      </Panel>
      <Panel title="Sessions" className="lg:col-span-2">
        {d.sessions.length ? (
          <ul className="space-y-3">
            {d.sessions.map((s) => (
              <li key={s.id} className="space-y-1.5 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2"><span className="font-medium text-foreground">{s.name}{s.team ? <span className="font-normal text-muted-foreground"> · {s.team}</span> : null}</span><span className={cn("text-xs capitalize", STATE_TONE[s.state])}>{s.state} · {day(s.starts_on)} – {day(s.ends_on)}</span></div>
                <div className="flex items-center gap-3"><Bar value={s.done} max={Math.max(1, s.tasks)} tone={s.state === "overdue" ? "bg-destructive" : "bg-primary"} /><span className="shrink-0 text-xs text-muted-foreground">{s.done}/{s.tasks}</span></div>
              </li>
            ))}
          </ul>
        ) : <EmptyState icon={CalendarRange} title="No sessions yet" description="Plan a sprint on the Sessions page; its progress shows here." />}
      </Panel>
      <Panel title="Overdue tasks" className="lg:col-span-2">
        {d.overdue.length ? (
          <ul className="divide-y divide-border">{d.overdue.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-3 py-2 text-sm"><span className="truncate text-foreground">{t.title}</span><span className="shrink-0 text-xs text-muted-foreground">{t.who} · due {day(t.due)} · <span className="text-destructive">{t.days_late} d late</span></span></li>
          ))}</ul>
        ) : <p className="text-sm text-muted-foreground">Nothing overdue.</p>}
      </Panel>
      <Panel title="Latest session reports">
        <ul className="space-y-2 text-sm">{d.reports.map((r, i) => (
          <li key={i} className="flex justify-between gap-2"><span className="truncate text-foreground">{r.session}</span><span className="shrink-0 text-xs text-muted-foreground">{REPORT_KIND[r.kind] ?? r.kind.replace(/_/g, " ")} · week {r.week}</span></li>
        ))}{!d.reports.length ? <li className="text-muted-foreground">No reports yet.</li> : null}</ul>
        <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground"><Bot className="h-3.5 w-3.5" />Reports are written each week while a session runs.</p>
      </Panel>
    </div>
  );
}
