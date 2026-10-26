"use client";

/**
 * Schema Registry — `/api/v1/schemas`. Each dataset has a versioned column
 * schema, a compatibility policy and a data contract. A proposed version is
 * checked against the policy before anything is stored; a breaking one can
 * only go live through someone else's approval. Every action is audited
 * server-side.
 */

import { useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle, Check, CheckCircle2, FlaskConical, GitCompare, History, Layers, Loader2, Network, Plus, RotateCcw, Search,
  ShieldCheck, Trash2, X, XCircle,
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { cn } from "@/shared/lib/utils";
import {
  checkSchemaVersion, fetchSchema, fetchSchemaImpact, fetchSchemas, publishSchemaVersion, registerSchema, restoreSchemaVersion,
  reviewSchemaVersion, updateSchema, validateSchemaRecords,
  type ColumnType, type CompatAssessment, type CompatibilityPolicy, type DataContract, type RegistryColumn, type SchemaDetail,
  type ValidationResult,
} from "../../api";
import { BeltPageFrame } from "../belt-page-frame";
import { LineageFlow } from "../lineage-flow";
import { Centered } from "../shell";

const TYPES: ColumnType[] = ["string", "integer", "float", "boolean", "datetime"];
const POLICIES: { value: CompatibilityPolicy; hint: string }[] = [
  { value: "BACKWARD", hint: "New readers can read old data (default)" },
  { value: "BACKWARD_TRANSITIVE", hint: "…against every published version" },
  { value: "FORWARD", hint: "Old readers can read new data" },
  { value: "FORWARD_TRANSITIVE", hint: "…against every published version" },
  { value: "FULL", hint: "Both directions" },
  { value: "FULL_TRANSITIVE", hint: "Both, against every version" },
  { value: "NONE", hint: "No check (still versioned and audited)" },
];
const keys = { list: ["data-belt", "schemas"] as const, one: (id: string) => ["data-belt", "schemas", id] as const };
const field = "orion-glass-control rounded-md px-2 py-1.5 text-[11.5px] text-foreground outline-none";
const label = "text-[9px] font-semibold uppercase tracking-[.12em] text-muted-foreground";

function parseRows(text: string): Record<string, unknown>[] {
  const t = text.trim();
  if (!t) return [];
  if (t.startsWith("[")) {
    const v: unknown = JSON.parse(t);
    if (!Array.isArray(v) || v.some((r) => typeof r !== "object" || r === null || Array.isArray(r))) throw new Error("JSON must be an array of objects");
    return v as Record<string, unknown>[];
  }
  const [head, ...lines] = t.split(/\r?\n/).filter(Boolean);
  const cols = head.split(",").map((c) => c.trim());
  return lines.map((line) => {
    const cells = line.split(",");
    return Object.fromEntries(cols.map((c, i) => {
      const v = (cells[i] ?? "").trim();
      if (v === "") return [c, null];
      if (v === "true" || v === "false") return [c, v === "true"];
      return [c, !Number.isNaN(Number(v)) ? Number(v) : v];
    }));
  });
}

function parseContract(text: string): DataContract {
  const t = text.trim();
  if (!t) return {};
  const v: unknown = JSON.parse(t);
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new Error("The contract must be a JSON object");
  return v as DataContract;
}

function StatusBadge({ status }: { status: string }) {
  const tone =
    status === "PUBLISHED" ? "border-emerald-400/30 bg-emerald-400/10 text-emerald-300"
      : status === "PENDING_APPROVAL" ? "border-amber-400/30 bg-amber-400/10 text-amber-300"
        : "border-red-400/30 bg-red-400/10 text-red-300";
  return <span className={cn("rounded-full border px-2 py-0.5 text-[9.5px] font-semibold", tone)}>{status.replace("_", " ").toLowerCase()}</span>;
}

/* ── column editor ─────────────────────────────────────────────────── */
function ColumnsEditor({ value, onChange }: { value: RegistryColumn[]; onChange: (v: RegistryColumn[]) => void }) {
  const set = (i: number, patch: Partial<RegistryColumn>) => onChange(value.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  return (
    <div className="flex flex-col gap-1.5">
      <div className="grid grid-cols-[1fr_120px_96px_28px] gap-1.5 px-0.5">
        <span className={label}>Column</span><span className={label}>Type</span><span className={label}>Nullable</span><span />
      </div>
      {value.map((c, i) => (
        <div key={i} className="grid grid-cols-[1fr_120px_96px_28px] items-center gap-1.5">
          <input aria-label={`Column ${i + 1} name`} value={c.name} onChange={(e) => set(i, { name: e.target.value })} placeholder="column_name" className={cn(field, "font-mono")} />
          <select aria-label={`Column ${i + 1} type`} value={c.data_type} onChange={(e) => set(i, { data_type: e.target.value as ColumnType })} className={field}>
            {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <input type="checkbox" checked={c.nullable} onChange={(e) => set(i, { nullable: e.target.checked })} /> {c.nullable ? "optional" : "required"}
          </label>
          <button type="button" aria-label={`Remove column ${c.name || i + 1}`} onClick={() => onChange(value.filter((_, j) => j !== i))}
            disabled={value.length === 1} className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:text-destructive disabled:opacity-30">
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...value, { name: "", data_type: "string", nullable: true }])}
        className="flex w-fit items-center gap-1 rounded-md px-1.5 py-1 text-[11px] text-primary hover:text-primary/80">
        <Plus className="h-3.5 w-3.5" /> Add column
      </button>
    </div>
  );
}

/* ── register ──────────────────────────────────────────────────────── */
function RegisterForm({ onDone }: { onDone: (id?: string) => void }) {
  const [key, setKey] = useState("");
  const [owner, setOwner] = useState("");
  const [description, setDescription] = useState("");
  const [policy, setPolicy] = useState<CompatibilityPolicy>("BACKWARD");
  const [cols, setCols] = useState<RegistryColumn[]>([{ name: "id", data_type: "integer", nullable: false }]);
  const [contract, setContract] = useState("{}");
  const save = useMutation({
    mutationFn: () => registerSchema({ dataset_key: key.trim(), owner: owner.trim() || undefined, description: description.trim() || undefined,
      compatibility: policy, columns: cols.map((c) => ({ ...c, name: c.name.trim() })), contract: parseContract(contract) }),
    onSuccess: (s) => { toast.success(`Registered ${s.dataset_key} · v1`); onDone(s.id); },
    onError: (e: Error) => toast.error("Could not register the schema", { description: e.message }),
  });
  const ok = /^[A-Za-z0-9_.:-]+$/.test(key.trim()) && cols.every((c) => c.name.trim()) && !save.isPending;
  return (
    <form className="orion-panel grid gap-3 p-4 lg:grid-cols-2" onSubmit={(e) => { e.preventDefault(); if (ok) save.mutate(); }}>
      <div className="flex flex-col gap-2.5">
        <h2 className="text-[13px] font-semibold text-foreground">Register a dataset schema</h2>
        <label className="flex flex-col gap-1"><span className={label}>Dataset key</span>
          <input value={key} onChange={(e) => setKey(e.target.value)} placeholder="shop.orders" className={cn(field, "font-mono")} autoFocus />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1"><span className={label}>Owner</span>
            <input value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="data-team" className={field} />
          </label>
          <label className="flex flex-col gap-1"><span className={label}>Compatibility</span>
            <select value={policy} onChange={(e) => setPolicy(e.target.value as CompatibilityPolicy)} className={field}>
              {POLICIES.map((p) => <option key={p.value} value={p.value}>{p.value}</option>)}
            </select>
          </label>
        </div>
        <p className="text-[10px] text-muted-foreground">{POLICIES.find((p) => p.value === policy)?.hint}</p>
        <label className="flex flex-col gap-1"><span className={label}>Description</span>
          <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What this dataset holds" className={field} />
        </label>
        <label className="flex flex-col gap-1"><span className={label}>Data contract (JSON, optional)</span>
          <textarea value={contract} onChange={(e) => setContract(e.target.value)} rows={4} spellCheck={false} className={cn(field, "font-mono")}
            placeholder='{"required": ["email"], "unique": ["id"], "constraints": {"amount": {"min": 0}}}' />
        </label>
      </div>
      <div className="flex flex-col gap-2.5">
        <span className={label}>Columns · version 1</span>
        <ColumnsEditor value={cols} onChange={setCols} />
        <div className="mt-auto flex justify-end gap-2 pt-2">
          <button type="button" onClick={() => onDone()} className="h-8 rounded-lg px-3 text-[12px] text-muted-foreground hover:text-foreground">Cancel</button>
          <button type="submit" disabled={!ok} className="orion-add-widget flex h-8 items-center gap-2 rounded-lg px-3 text-[12px] font-semibold disabled:opacity-60">
            {save.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Register
          </button>
        </div>
      </div>
    </form>
  );
}

/* ── detail tabs ───────────────────────────────────────────────────── */
function Assessment({ a }: { a: CompatAssessment }) {
  if (a.unchanged) return <p className="text-[11px] text-muted-foreground">Identical to version {a.against_version} — nothing to publish.</p>;
  return (
    <div className={cn("rounded-lg border p-3", a.compatible ? "border-emerald-400/30 bg-emerald-400/5" : "border-red-400/30 bg-red-400/5")}>
      <p className={cn("flex items-center gap-1.5 text-[12px] font-semibold", a.compatible ? "text-emerald-300" : "text-red-300")}>
        {a.compatible ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
        {a.compatible ? `Compatible under ${a.policy}` : `Breaks the ${a.policy} policy`}
      </p>
      {a.violations.length ? (
        <ul className="mt-1.5 flex flex-col gap-0.5 text-[11px] text-red-200">
          {a.violations.map((v, i) => <li key={i}>• {v.detail} <span className="text-muted-foreground">(vs v{v.version})</span></li>)}
        </ul>
      ) : null}
      {a.changes.length ? (
        <ul className="mt-1.5 flex flex-col gap-0.5 text-[11px] text-muted-foreground">
          {a.changes.map((c, i) => <li key={i}><span className="font-mono text-foreground/80">{c.kind}</span> · {c.detail}</li>)}
        </ul>
      ) : null}
    </div>
  );
}

function EvolveTab({ schema, onChanged }: { schema: SchemaDetail; onChanged: () => void }) {
  const [cols, setCols] = useState<RegistryColumn[]>(schema.columns);
  const [note, setNote] = useState("");
  const check = useMutation({ mutationFn: () => checkSchemaVersion(schema.id, cols) });
  const publish = useMutation({
    mutationFn: (request_approval: boolean) => publishSchemaVersion(schema.id, { columns: cols, change_note: note.trim() || undefined, request_approval }),
    onSuccess: (r) => {
      if (r.result === "unchanged") toast.message("Nothing changed — no new version");
      else if (r.result === "pending_approval") toast.success(`Version ${r.version.version} is waiting for approval`);
      else toast.success(`Published version ${r.version.version}`);
      setNote(""); check.reset(); onChanged();
    },
    onError: (e: Error) => toast.error("Not published", { description: e.message }),
  });
  const a = check.data;
  const dirty = JSON.stringify(cols) !== JSON.stringify(schema.columns);
  return (
    <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
      <div className="flex flex-col gap-2">
        <span className={label}>Proposed columns (from v{schema.latest_version})</span>
        <ColumnsEditor value={cols} onChange={(v) => { setCols(v); check.reset(); }} />
      </div>
      <div className="flex flex-col gap-2.5">
        <label className="flex flex-col gap-1"><span className={label}>Change note</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why this change" className={field} />
        </label>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => check.mutate()} disabled={!dirty || check.isPending}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-[12px] text-foreground hover:border-primary disabled:opacity-50">
            {check.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" />} Check compatibility
          </button>
          {a && !a.unchanged ? (
            a.compatible ? (
              <button type="button" onClick={() => publish.mutate(false)} disabled={publish.isPending}
                className="orion-add-widget flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold disabled:opacity-60">
                {publish.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Publish v{(schema.versions ?? 0) + 1}
              </button>
            ) : (
              <button type="button" onClick={() => publish.mutate(true)} disabled={publish.isPending || !note.trim()}
                title={note.trim() ? "" : "Add a change note so the reviewer knows why"}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-400/10 px-3 text-[12px] font-semibold text-amber-200 disabled:opacity-50">
                {publish.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />} Request approval
              </button>
            )
          ) : null}
        </div>
        {check.isError ? <p className="text-[11px] text-destructive">{check.error.message}</p> : null}
        {a ? <Assessment a={a} /> : <p className="text-[11px] text-muted-foreground">Edit the columns, then check them against the {schema.compatibility} policy. Nothing is stored until you publish.</p>}
        {a && !a.compatible ? <p className="text-[10px] text-muted-foreground">A breaking version stays pending until another workspace member approves it.</p> : null}
      </div>
    </div>
  );
}

function VersionsTab({ schema, onChanged }: { schema: SchemaDetail; onChanged: () => void }) {
  const review = useMutation({
    mutationFn: ({ v, d }: { v: number; d: "approve" | "reject" }) => reviewSchemaVersion(schema.id, v, d),
    onSuccess: (r) => { toast.success(`Version ${r.version} ${r.status === "PUBLISHED" ? "approved and published" : "rejected"}`); onChanged(); },
    onError: (e: Error) => toast.error("Review not recorded", { description: e.message }),
  });
  const restore = useMutation({
    mutationFn: (v: number) => restoreSchemaVersion(schema.id, v),
    onSuccess: (r) => { toast.success(r.result === "unchanged" ? "Already the current version" : `Restored as version ${r.version.version}`); onChanged(); },
    onError: (e: Error) => toast.error("Not restored", { description: e.message }),
  });
  return (
    <ol className="flex flex-col gap-2">
      {schema.history.map((v) => (
        <li key={v.version} className="rounded-lg border border-border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[12px] font-semibold text-foreground">v{v.version}</span>
            <StatusBadge status={v.status} />
            {v.breaking ? <span className="rounded-full border border-red-400/30 px-2 py-0.5 text-[9.5px] text-red-300">breaking</span> : null}
            <span className="text-[10.5px] text-muted-foreground">{v.change_note ?? "—"}</span>
            <span className="ml-auto text-[10px] text-muted-foreground">{v.created_at ? new Date(v.created_at).toLocaleString() : ""}</span>
          </div>
          <p className="mt-1.5 flex flex-wrap gap-1">
            {v.columns.map((c) => (
              <span key={c.name} className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                {c.name}<span className="text-foreground/60">:{c.data_type}</span>{c.nullable ? "" : <span className="text-amber-300">!</span>}
              </span>
            ))}
          </p>
          <div className="mt-2 flex gap-2">
            {v.status === "PENDING_APPROVAL" ? (
              <>
                <button type="button" onClick={() => review.mutate({ v: v.version, d: "approve" })} disabled={review.isPending}
                  className="flex h-7 items-center gap-1 rounded-md border border-emerald-400/40 px-2 text-[11px] text-emerald-300 disabled:opacity-50">
                  <Check className="h-3.5 w-3.5" /> Approve
                </button>
                <button type="button" onClick={() => review.mutate({ v: v.version, d: "reject" })} disabled={review.isPending}
                  className="flex h-7 items-center gap-1 rounded-md border border-red-400/40 px-2 text-[11px] text-red-300 disabled:opacity-50">
                  <X className="h-3.5 w-3.5" /> Reject
                </button>
              </>
            ) : v.status === "PUBLISHED" && v.version !== schema.latest_version ? (
              <button type="button" onClick={() => restore.mutate(v.version)} disabled={restore.isPending}
                className="flex h-7 items-center gap-1 rounded-md border border-border px-2 text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-50">
                <RotateCcw className="h-3.5 w-3.5" /> Restore as new version
              </button>
            ) : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

function ValidateTab({ schema }: { schema: SchemaDetail }) {
  const [text, setText] = useState("");
  const run = useMutation({ mutationFn: () => validateSchemaRecords(schema.id, parseRows(text)) });
  const r: ValidationResult | undefined = run.data;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="flex flex-col gap-2">
        <span className={label}>Sample rows — JSON array or CSV with a header</span>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={9} spellCheck={false} className={cn(field, "font-mono")}
          placeholder={`${schema.columns.map((c) => c.name).join(",")}\n…`} />
        <button type="button" onClick={() => run.mutate()} disabled={!text.trim() || run.isPending}
          className="orion-add-widget flex h-8 w-fit items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold disabled:opacity-60">
          {run.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" />} Validate against v{schema.latest_version}
        </button>
        <p className="text-[10px] text-muted-foreground">Checks types, required columns and the data contract. Nothing is stored.</p>
      </div>
      <div className="flex flex-col gap-2">
        {run.isError ? <p className="text-[11px] text-destructive">{run.error.message}</p> : null}
        {r ? (
          <>
            <p className="text-[12px] text-foreground">
              <span className="text-emerald-300">{r.valid} valid</span> · <span className={r.rejected ? "text-red-300" : "text-muted-foreground"}>{r.rejected} rejected</span> of {r.total}
            </p>
            <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto text-[11px]">
              {r.errors.map((e) => <li key={e.row} className="rounded border border-red-400/20 px-2 py-1 text-red-200">Row {e.row + 1}: {e.errors.join("; ")}</li>)}
            </ul>
          </>
        ) : null}
      </div>
    </div>
  );
}

function ContractTab({ schema, onChanged }: { schema: SchemaDetail; onChanged: () => void }) {
  const [text, setText] = useState(JSON.stringify(schema.contract ?? {}, null, 2));
  const [owner, setOwner] = useState(schema.owner ?? "");
  const [policy, setPolicy] = useState<CompatibilityPolicy>(schema.compatibility);
  const save = useMutation({
    mutationFn: () => updateSchema(schema.id, { contract: parseContract(text), owner: owner.trim(), compatibility: policy }),
    onSuccess: () => { toast.success("Saved"); onChanged(); },
    onError: (e: Error) => toast.error("Not saved", { description: e.message }),
  });
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.3fr]">
      <div className="flex flex-col gap-2.5">
        <label className="flex flex-col gap-1"><span className={label}>Owner</span>
          <input value={owner} onChange={(e) => setOwner(e.target.value)} className={field} />
        </label>
        <label className="flex flex-col gap-1"><span className={label}>Compatibility policy</span>
          <select value={policy} onChange={(e) => setPolicy(e.target.value as CompatibilityPolicy)} className={field}>
            {POLICIES.map((p) => <option key={p.value} value={p.value}>{p.value} — {p.hint}</option>)}
          </select>
        </label>
        <p className="text-[10px] leading-relaxed text-muted-foreground">
          Contract keys: <span className="font-mono">required</span>, <span className="font-mono">unique</span>,{" "}
          <span className="font-mono">constraints</span> (min / max / enum / pattern per column), <span className="font-mono">allow_extra_columns</span>.
          Ingestion into the lakehouse enforces it row by row.
        </p>
        <button type="button" onClick={() => save.mutate()} disabled={save.isPending}
          className="orion-add-widget flex h-8 w-fit items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold disabled:opacity-60">
          {save.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Save governance
        </button>
      </div>
      <textarea aria-label="Data contract" value={text} onChange={(e) => setText(e.target.value)} rows={12} spellCheck={false} className={cn(field, "font-mono")} />
    </div>
  );
}

const TABS = [
  { id: "versions", label: "Versions", icon: History },
  { id: "evolve", label: "Evolve", icon: GitCompare },
  { id: "validate", label: "Validate", icon: FlaskConical },
  { id: "contract", label: "Contract & policy", icon: ShieldCheck },
  { id: "impact", label: "Impact", icon: Network },
] as const;

function SchemaDetailPanel({ id }: { id: string }) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("versions");
  const detail = useQuery({ queryKey: keys.one(id), queryFn: () => fetchSchema(id) });
  const impact = useQuery({ queryKey: [...keys.one(id), "impact"], queryFn: () => fetchSchemaImpact(id), enabled: tab === "impact" });
  const changed = () => { qc.invalidateQueries({ queryKey: keys.list }); qc.invalidateQueries({ queryKey: keys.one(id) }); };
  if (detail.isPending) return <Centered icon={Loader2} title="Loading schema" body="" />;
  if (detail.isError) return <Centered icon={AlertTriangle} title="Could not load this schema" body={detail.error.message} />;
  const s = detail.data;
  return (
    <section className="orion-panel flex min-w-0 flex-col gap-3 p-4">
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0">
          <h2 className="font-mono text-[15px] font-semibold text-foreground">{s.dataset_key}</h2>
          <p className="text-[11px] text-muted-foreground">{s.description ?? "No description"}{s.owner ? ` · owner ${s.owner}` : ""}</p>
        </div>
        <div className="ml-auto flex flex-wrap gap-1.5 text-[10px]">
          <span className="rounded-full border border-border px-2 py-0.5 text-foreground">v{s.latest_version}</span>
          <span className="rounded-full border border-violet-400/30 px-2 py-0.5 text-violet-200">{s.compatibility}</span>
          <span className="rounded-full border border-border px-2 py-0.5 text-muted-foreground">{s.consumers} downstream</span>
          {s.pending ? <span className="rounded-full border border-amber-400/30 px-2 py-0.5 text-amber-300">{s.pending} awaiting approval</span> : null}
        </div>
      </header>
      <nav className="flex flex-wrap gap-1 border-b border-border pb-1.5" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)}
            className={cn("flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] transition",
              tab === t.id ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground")}>
            <t.icon className="h-3.5 w-3.5" /> {t.label}
            {t.id === "versions" && s.pending ? <span className="h-1.5 w-1.5 rounded-full bg-amber-400" /> : null}
          </button>
        ))}
      </nav>
      {tab === "versions" ? <VersionsTab schema={s} onChanged={changed} />
        : tab === "evolve" ? <EvolveTab key={`${s.id}-${s.versions}`} schema={s} onChanged={changed} />
          : tab === "validate" ? <ValidateTab schema={s} />
            : tab === "contract" ? <ContractTab key={`${s.id}-${s.updated_at}`} schema={s} onChanged={changed} />
              : impact.isPending ? <p className="text-[11px] text-muted-foreground">Loading lineage…</p>
                : <LineageFlow graph={impact.data} empty="Nothing reads this schema yet. Create a lakehouse table bound to it and it shows up here." />}
    </section>
  );
}

export function SchemaRegistryWorkspace() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [q, setQ] = useState("");
  const list = useQuery({ queryKey: keys.list, queryFn: fetchSchemas });
  const selected = params.get("schema") ?? list.data?.[0]?.id ?? null;
  const shown = useMemo(() => (list.data ?? []).filter((s) => !q || `${s.dataset_key} ${s.owner ?? ""} ${s.description ?? ""}`.toLowerCase().includes(q.toLowerCase())), [list.data, q]);
  const pick = (id: string) => router.replace(`?schema=${id}`, { scroll: false });

  return (
    <BeltPageFrame
      title="Schema Registry"
      subtitle="Versioned schemas and data contracts for every dataset. Changes are checked against each dataset's compatibility policy before they go live."
      action={
        <button type="button" onClick={() => setCreating(true)} className="orion-add-widget flex h-9 items-center gap-2 rounded-lg px-3.5 text-[12px] font-semibold">
          <Plus className="h-4 w-4" /> Register schema
        </button>
      }
    >
      {creating ? (
        <RegisterForm onDone={(id) => { setCreating(false); if (id) { qc.invalidateQueries({ queryKey: keys.list }); pick(id); } }} />
      ) : null}
      {list.isPending ? (
        <Centered icon={Loader2} title="Loading schemas" body="" />
      ) : list.isError ? (
        <Centered icon={AlertTriangle} title="Could not load schemas" body={list.error.message} />
      ) : list.data.length === 0 && !creating ? (
        <Centered icon={Layers} title="No schemas yet" body="Register a dataset's columns and contract. Lakehouse tables validate every row they ingest against it."
          action={<button type="button" onClick={() => setCreating(true)} className="orion-add-widget flex h-9 items-center gap-2 rounded-lg px-3.5 text-[12px] font-semibold"><Plus className="h-4 w-4" /> Register schema</button>} />
      ) : list.data.length ? (
        <div className="grid min-h-0 gap-3 lg:grid-cols-[280px_1fr]">
          <aside className="orion-panel flex flex-col gap-2 p-2.5">
            <label className="orion-glass-control flex items-center gap-1.5 rounded-md px-2 py-1.5">
              <Search className="h-3.5 w-3.5 text-muted-foreground" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search datasets" aria-label="Search datasets" className="w-full bg-transparent text-[11.5px] outline-none" />
            </label>
            <ul className="flex flex-col gap-1">
              {shown.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => pick(s.id)}
                    className={cn("w-full rounded-lg px-2.5 py-2 text-left transition", s.id === selected ? "bg-primary/12 ring-1 ring-primary/40" : "hover:bg-foreground/[0.04]")}>
                    <span className="flex items-center gap-1.5">
                      <span className="truncate font-mono text-[11.5px] text-foreground">{s.dataset_key}</span>
                      {s.pending ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" title="Awaiting approval" /> : null}
                    </span>
                    <span className="block text-[10px] text-muted-foreground">v{s.latest_version} · {s.columns.length} columns · {s.compatibility.toLowerCase()} · {s.consumers} downstream</span>
                  </button>
                </li>
              ))}
              {shown.length === 0 ? <li className="px-2 py-3 text-[11px] text-muted-foreground">No match.</li> : null}
            </ul>
          </aside>
          {selected ? <SchemaDetailPanel key={selected} id={selected} /> : null}
        </div>
      ) : null}
    </BeltPageFrame>
  );
}
