"use client";

/**
 * Lakehouse — `/api/v1/lakehouse`. Delta tables in Bronze → Silver → Gold.
 * Ingestion validates every row against the table's registered schema and
 * contract; promotion dedupes / filters / aggregates on the real table; Gold
 * publishes into the warehouse. Each action carries one idempotency key, so a
 * double-click or a retried request commits once.
 */

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle, ArrowUpRight, Boxes, Check, Database, FileUp, GitBranch, History, Layers, ListTree, Loader2, Network, Plus,
  Rows3, Sparkles, Trash2, Upload, Wand2,
} from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { cn } from "@/shared/lib/utils";
import {
  createLakehouseTable, fetchLakehouseHistory, fetchLakehouseTable, fetchLakehouseTables, fetchSchemas, ingestLakehouse,
  newIdempotencyKey, optimizeLakehouse, previewLakehouseTable, promoteLakehouse, publishLakehouse,
  type IngestResult, type LakehouseTableDetail, type LakehouseTableInfo, type Layer,
} from "../../api";
import { dataBeltHref } from "../../constants/sections";
import { BeltPageFrame } from "../belt-page-frame";
import { LineageFlow } from "../lineage-flow";
import { Centered } from "../shell";

const keys = { list: ["data-belt", "lakehouse"] as const, one: (id: string) => ["data-belt", "lakehouse", id] as const };
const field = "orion-glass-control rounded-md px-2 py-1.5 text-[11.5px] text-foreground outline-none";
const label = "text-[9px] font-semibold uppercase tracking-[.12em] text-muted-foreground";
const LAYER: Record<Layer, { tone: string; hint: string }> = {
  bronze: { tone: "border-amber-600/40 bg-amber-600/10 text-amber-200", hint: "Raw, validated batches" },
  silver: { tone: "border-slate-300/35 bg-slate-300/10 text-slate-100", hint: "Cleaned and deduplicated" },
  gold: { tone: "border-yellow-400/40 bg-yellow-400/10 text-yellow-200", hint: "Business-ready, served by the warehouse" },
};
const NEXT: Record<Layer, Layer | null> = { bronze: "silver", silver: "gold", gold: null };
const FNS = ["sum", "count", "avg", "min", "max", "count_distinct"];

function LayerBadge({ layer }: { layer: Layer }) {
  return <span className={cn("rounded-full border px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-wide", LAYER[layer].tone)}>{layer}</span>;
}

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "—");

/* ── new table ─────────────────────────────────────────────────────── */
function NewTableForm({ onDone }: { onDone: (id?: string) => void }) {
  const schemas = useQuery({ queryKey: ["data-belt", "schemas"], queryFn: fetchSchemas });
  const [schemaId, setSchemaId] = useState("");
  const [ns, setNs] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  /** Suggest namespace.table from the schema's dataset key (shop.orders → shop / orders). */
  const chooseSchema = (id: string) => {
    setSchemaId(id);
    const s = schemas.data?.find((x) => x.id === id);
    if (!s || ns || name) return;
    const [a, ...rest] = s.dataset_key.toLowerCase().replace(/[^a-z0-9_.]/g, "_").split(".");
    if (rest.length) { setNs(a); setName(rest.join("_")); } else setName(a);
  };
  const save = useMutation({
    mutationFn: () => createLakehouseTable({ namespace: ns, name, schema_id: schemaId, description: description.trim() || undefined }),
    onSuccess: (t) => { toast.success(`Created ${t.fqn} · bronze`); onDone(t.id); },
    onError: (e: Error) => toast.error("Could not create the table", { description: e.message }),
  });
  const ident = /^[a-z][a-z0-9_]{0,62}$/;
  const ok = schemaId && ident.test(ns) && ident.test(name) && !save.isPending;
  return (
    <form className="orion-panel grid gap-3 p-4 md:grid-cols-[1.2fr_1fr_1fr_auto] md:items-end" onSubmit={(e) => { e.preventDefault(); if (ok) save.mutate(); }}>
      <label className="flex flex-col gap-1"><span className={label}>Schema (validates every row)</span>
        <select value={schemaId} onChange={(e) => chooseSchema(e.target.value)} className={field} autoFocus>
          <option value="">{schemas.isPending ? "Loading…" : schemas.data?.length ? "Choose a registered schema" : "Register a schema first"}</option>
          {schemas.data?.map((s) => <option key={s.id} value={s.id}>{s.dataset_key} · v{s.latest_version}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1"><span className={label}>Namespace</span>
        <input value={ns} onChange={(e) => setNs(e.target.value.toLowerCase())} placeholder="shop" className={cn(field, "font-mono")} />
      </label>
      <label className="flex flex-col gap-1"><span className={label}>Table</span>
        <input value={name} onChange={(e) => setName(e.target.value.toLowerCase())} placeholder="orders" className={cn(field, "font-mono")} />
      </label>
      <div className="flex gap-2">
        <button type="button" onClick={() => onDone()} className="h-8 rounded-lg px-3 text-[12px] text-muted-foreground hover:text-foreground">Cancel</button>
        <button type="submit" disabled={!ok} className="orion-add-widget flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold disabled:opacity-60">
          {save.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Create bronze table
        </button>
      </div>
      <label className="flex flex-col gap-1 md:col-span-4"><span className={label}>Description (optional)</span>
        <input value={description} onChange={(e) => setDescription(e.target.value)} className={field} />
      </label>
      <p className="text-[10px] text-muted-foreground md:col-span-4">Lowercase letters, digits and underscores; start with a letter. Stored as a Delta table.</p>
    </form>
  );
}

/* ── ingest ────────────────────────────────────────────────────────── */
function IngestPanel({ table, onDone }: { table: LakehouseTableDetail; onDone: () => void }) {
  const [text, setText] = useState("");
  const [mode, setMode] = useState<"append" | "overwrite">("append");
  const [source, setSource] = useState("");
  const [key, setKey] = useState(() => newIdempotencyKey("ingest"));
  const [result, setResult] = useState<IngestResult | null>(null);
  const run = useMutation({
    mutationFn: () => {
      const t = text.trim();
      let body: { records?: Record<string, unknown>[]; csv?: string };
      if (t.startsWith("[")) {
        const v: unknown = JSON.parse(t);
        if (!Array.isArray(v)) throw new Error("JSON must be an array of objects");
        body = { records: v as Record<string, unknown>[] };
      } else body = { csv: t };
      return ingestLakehouse(table.id, { idempotency_key: key, mode, source: source.trim() || undefined, ...body });
    },
    onSuccess: (r) => {
      setResult(r);
      toast.success(r.result === "replayed" ? "Already committed — nothing written twice" : `Committed ${r.commit.rows_written} rows · version ${r.commit.table_version}`);
      setKey(newIdempotencyKey("ingest"));
      onDone();
    },
    onError: (e: Error) => toast.error("Batch not committed", { description: e.message }),
  });
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 5_000_000) return toast.error("Files up to 5 MB");
    setText(await f.text());
    if (!source) setSource(`upload:${f.name}`);
  };
  return (
    <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <span className={label}>Batch — CSV with a header, or a JSON array</span>
          <label className="flex cursor-pointer items-center gap-1 text-[11px] text-primary hover:text-primary/80">
            <FileUp className="h-3.5 w-3.5" /> Choose file
            <input type="file" accept=".csv,.json,text/csv,application/json" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
          </label>
        </div>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={9} spellCheck={false} aria-label="Batch data" className={cn(field, "font-mono")}
          placeholder={table.delta.columns.length ? table.delta.columns.map((c) => c.name).join(",") : "id,name,…"} />
      </div>
      <div className="flex flex-col gap-2.5">
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1"><span className={label}>Mode</span>
            <select value={mode} onChange={(e) => setMode(e.target.value as "append" | "overwrite")} className={field}>
              <option value="append">Append</option><option value="overwrite">Overwrite (replace table)</option>
            </select>
          </label>
          <label className="flex flex-col gap-1"><span className={label}>Source (for lineage)</span>
            <input value={source} onChange={(e) => setSource(e.target.value)} placeholder="upload:orders.csv" className={field} />
          </label>
        </div>
        <button type="button" onClick={() => run.mutate()} disabled={!text.trim() || run.isPending}
          className="orion-add-widget flex h-8 w-fit items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold disabled:opacity-60">
          {run.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />} Validate & commit
        </button>
        <p className="text-[10px] text-muted-foreground">Rows failing {table.schema ? <span className="font-mono">{table.schema.dataset_key} v{table.schema.version}</span> : "the schema"} or its contract are rejected and listed; the rest are committed in one Delta transaction.</p>
        {run.isError && run.error instanceof Error ? <p className="text-[11px] text-destructive">{run.error.message}</p> : null}
        {result?.validation ? (
          <div className="rounded-lg border border-border p-2.5 text-[11px]">
            <p className="text-foreground"><span className="text-emerald-300">{result.validation.valid} committed</span> · <span className={result.validation.rejected ? "text-red-300" : "text-muted-foreground"}>{result.validation.rejected} rejected</span> of {result.validation.total}</p>
            <ul className="mt-1 flex max-h-40 flex-col gap-0.5 overflow-y-auto text-red-200">
              {result.validation.errors.map((e) => <li key={e.row}>Row {e.row + 1}: {e.errors.join("; ")}</li>)}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ── promote ───────────────────────────────────────────────────────── */
function Chips({ options, value, onChange }: { options: string[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="flex flex-wrap gap-1">
      {options.map((o) => {
        const on = value.includes(o);
        return (
          <button key={o} type="button" aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}
            className={cn("rounded-md border px-1.5 py-0.5 font-mono text-[10.5px] transition", on ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground hover:text-foreground")}>
            {o}
          </button>
        );
      })}
    </div>
  );
}

function PromotePanel({ table, onDone }: { table: LakehouseTableDetail; onDone: (id: string) => void }) {
  const target = NEXT[table.layer]!;
  const cols = table.delta.columns.map((c) => c.name);
  const numeric = table.delta.columns.filter((c) => c.data_type === "integer" || c.data_type === "float").map((c) => c.name);
  const [dedupe, setDedupe] = useState<string[]>([]);
  const [orderBy, setOrderBy] = useState("");
  const [dropNulls, setDropNulls] = useState<string[]>([]);
  const [groupBy, setGroupBy] = useState<string[]>([]);
  const [metrics, setMetrics] = useState<{ fn: string; column: string; as: string }[]>([]);
  const [targetName, setTargetName] = useState("");
  const [key, setKey] = useState(() => newIdempotencyKey("promote"));
  const aggregating = target === "gold" && (groupBy.length > 0 || metrics.length > 0);
  const run = useMutation({
    mutationFn: () => promoteLakehouse(table.id, {
      idempotency_key: key, dedupe_on: dedupe, order_by: orderBy || null, drop_nulls: dropNulls, group_by: groupBy,
      metrics: metrics.map((m) => ({ fn: m.fn, column: m.column || null, as: m.as || null })), target_name: targetName || null,
    }),
    onSuccess: (r) => {
      toast.success(r.result === "replayed" ? "Already promoted" : `${r.rows_in} → ${r.rows_out} rows into ${r.table.fqn} · ${r.table.layer}`);
      setKey(newIdempotencyKey("promote"));
      onDone(r.table.id);
    },
    onError: (e: Error) => toast.error("Promotion failed", { description: e.message }),
  });
  const metricsOk = metrics.every((m) => m.fn === "count" || m.column);
  return (
    <div className="flex flex-col gap-3">
      <p className="text-[11px] text-muted-foreground">
        Rebuilds <span className="font-mono text-foreground">{targetName || table.name}</span> in <LayerBadge layer={target} /> from the whole {table.layer} table ({table.row_count} rows). {LAYER[target].hint}.
      </p>
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="flex flex-col gap-1.5"><span className={label}>Keep one row per (dedupe)</span><Chips options={cols} value={dedupe} onChange={setDedupe} /></div>
        <label className="flex flex-col gap-1"><span className={label}>…keeping the latest by</span>
          <select value={orderBy} onChange={(e) => setOrderBy(e.target.value)} disabled={!dedupe.length} className={cn(field, "disabled:opacity-50")}>
            <option value="">First seen</option>{cols.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <div className="flex flex-col gap-1.5"><span className={label}>Drop rows where empty</span><Chips options={cols} value={dropNulls} onChange={setDropNulls} /></div>
        {target === "gold" ? (
          <label className="flex flex-col gap-1"><span className={label}>Gold table name (optional)</span>
            <input value={targetName} onChange={(e) => setTargetName(e.target.value.toLowerCase())} placeholder={`${table.name}`} className={cn(field, "font-mono")} />
          </label>
        ) : <span />}
      </div>
      {target === "gold" ? (
        <div className="grid gap-3 rounded-lg border border-border p-3 lg:grid-cols-2">
          <div className="flex flex-col gap-1.5"><span className={label}>Aggregate — group by</span><Chips options={cols} value={groupBy} onChange={setGroupBy} /></div>
          <div className="flex flex-col gap-1.5">
            <span className={label}>Metrics</span>
            {metrics.map((m, i) => (
              <div key={i} className="grid grid-cols-[110px_1fr_1fr_28px] gap-1.5">
                <select aria-label="Function" value={m.fn} onChange={(e) => setMetrics(metrics.map((x, j) => (j === i ? { ...x, fn: e.target.value } : x)))} className={field}>
                  {FNS.map((f) => <option key={f}>{f}</option>)}
                </select>
                <select aria-label="Column" value={m.column} onChange={(e) => setMetrics(metrics.map((x, j) => (j === i ? { ...x, column: e.target.value } : x)))} className={field}>
                  <option value="">{m.fn === "count" ? "all rows" : "column…"}</option>
                  {(m.fn === "count" || m.fn === "count_distinct" ? cols : numeric).map((c) => <option key={c}>{c}</option>)}
                </select>
                <input aria-label="Output name" value={m.as} onChange={(e) => setMetrics(metrics.map((x, j) => (j === i ? { ...x, as: e.target.value.toLowerCase() } : x)))} placeholder="as" className={cn(field, "font-mono")} />
                <button type="button" aria-label="Remove metric" onClick={() => setMetrics(metrics.filter((_, j) => j !== i))} className="flex items-center justify-center text-muted-foreground hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            ))}
            <button type="button" onClick={() => setMetrics([...metrics, { fn: "sum", column: "", as: "" }])} className="flex w-fit items-center gap-1 text-[11px] text-primary"><Plus className="h-3.5 w-3.5" /> Add metric</button>
          </div>
        </div>
      ) : null}
      <button type="button" onClick={() => run.mutate()} disabled={run.isPending || !metricsOk || (aggregating && !metrics.length) || table.row_count === 0}
        className="orion-add-widget flex h-8 w-fit items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold disabled:opacity-60">
        {run.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />} Promote to {target}
      </button>
      {aggregating && !metrics.length ? <p className="text-[10px] text-amber-300">Add at least one metric to aggregate.</p> : null}
    </div>
  );
}

/* ── data / history ────────────────────────────────────────────────── */
function DataTab({ table }: { table: LakehouseTableDetail }) {
  const [version, setVersion] = useState<number | null>(null);
  const data = useQuery({ queryKey: [...keys.one(table.id), "preview", version, table.table_version], queryFn: () => previewLakehouseTable(table.id, version), enabled: table.delta.exists });
  if (!table.delta.exists) return <p className="text-[11px] text-muted-foreground">No data yet — ingest a batch{table.layer !== "bronze" ? " or promote into this layer" : ""}.</p>;
  const versions = Array.from({ length: (table.delta.version ?? 0) + 1 }, (_, i) => i).reverse();
  return (
    <div className="flex flex-col gap-2">
      <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
        <History className="h-3.5 w-3.5" /> Time travel
        <select value={version ?? ""} onChange={(e) => setVersion(e.target.value === "" ? null : Number(e.target.value))} className={field} aria-label="Table version">
          <option value="">Latest (v{table.delta.version})</option>
          {versions.slice(1).map((v) => <option key={v} value={v}>Version {v}</option>)}
        </select>
        {data.data ? <span className="ml-auto">{data.data.row_count} row{data.data.row_count === 1 ? "" : "s"} shown (first 100)</span> : null}
      </label>
      {data.isPending ? <p className="text-[11px] text-muted-foreground">Reading the table…</p>
        : data.isError ? <p className="text-[11px] text-destructive">{data.error.message}</p>
          : (
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-left">
                <thead><tr className="text-[9px] uppercase tracking-wider text-muted-foreground">{data.data.columns.map((c) => <th key={c} className="whitespace-nowrap px-3 py-2 font-medium">{c}</th>)}</tr></thead>
                <tbody>
                  {data.data.rows.map((row, i) => (
                    <tr key={i} className="border-t border-border text-[11px]">
                      {row.map((cell, j) => <td key={j} className="whitespace-nowrap px-3 py-1.5 text-foreground">{cell === null ? <span className="text-muted-foreground">null</span> : String(cell)}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
    </div>
  );
}

function HistoryTab({ table }: { table: LakehouseTableDetail }) {
  const h = useQuery({ queryKey: [...keys.one(table.id), "history", table.table_version], queryFn: () => fetchLakehouseHistory(table.id) });
  if (h.isPending) return <p className="text-[11px] text-muted-foreground">Reading the Delta log…</p>;
  if (h.isError) return <p className="text-[11px] text-destructive">{h.error.message}</p>;
  if (!h.data.length) return <p className="text-[11px] text-muted-foreground">No commits yet.</p>;
  const runFor = new Map(table.commits.map((c) => [c.idempotency_key, c]));
  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-left text-[11px]">
        <thead><tr className="text-[9px] uppercase tracking-wider text-muted-foreground">
          {["Version", "Operation", "When", "Rows added", "Files +/−", "Rejected", "Idempotency key"].map((x) => <th key={x} className="whitespace-nowrap px-3 py-2 font-medium">{x}</th>)}
        </tr></thead>
        <tbody>
          {h.data.map((e) => {
            const c = e.idempotency_key ? runFor.get(e.idempotency_key) : undefined;
            return (
              <tr key={e.version} className="border-t border-border">
                <td className="px-3 py-1.5 font-mono text-foreground">v{e.version}</td>
                <td className="px-3 py-1.5 text-foreground">{e.operation}<span className="text-muted-foreground"> · {e.delta_operation}</span></td>
                <td className="whitespace-nowrap px-3 py-1.5 text-muted-foreground">{when(e.timestamp)}</td>
                <td className="px-3 py-1.5 text-foreground">{e.rows_added ?? "—"}</td>
                <td className="px-3 py-1.5 text-muted-foreground">{e.files_added ?? 0} / {e.files_removed ?? 0}</td>
                <td className={cn("px-3 py-1.5", c?.rows_rejected ? "text-red-300" : "text-muted-foreground")}>{c ? c.rows_rejected : "—"}</td>
                <td className="max-w-[220px] truncate px-3 py-1.5 font-mono text-[10px] text-muted-foreground" title={e.idempotency_key ?? ""}>{e.idempotency_key ?? "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const TABS = [
  { id: "data", label: "Data", icon: Rows3 },
  { id: "ingest", label: "Ingest", icon: Upload },
  { id: "promote", label: "Promote", icon: Sparkles },
  { id: "history", label: "History", icon: History },
  { id: "columns", label: "Columns", icon: ListTree },
  { id: "lineage", label: "Lineage", icon: Network },
] as const;

function TableDetail({ id, onSelect }: { id: string; onSelect: (id: string) => void }) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("data");
  const detail = useQuery({ queryKey: keys.one(id), queryFn: () => fetchLakehouseTable(id) });
  const refresh = () => { qc.invalidateQueries({ queryKey: keys.list }); qc.invalidateQueries({ queryKey: keys.one(id) }); };
  const publish = useMutation({
    mutationFn: () => publishLakehouse(id),
    onSuccess: (r) => { toast.success(`Published ${r.rows} rows as ${r.relation}`); refresh(); },
    onError: (e: Error) => toast.error("Not published", { description: e.message }),
  });
  const optimize = useMutation({
    mutationFn: () => optimizeLakehouse(id),
    onSuccess: (r) => { toast.success(`Compacted ${r.files_before} → ${r.files_after} files, ${r.rows} rows unchanged`); refresh(); },
    onError: (e: Error) => toast.error("Optimize failed", { description: e.message }),
  });
  if (detail.isPending) return <Centered icon={Loader2} title="Loading table" body="" />;
  if (detail.isError) return <Centered icon={AlertTriangle} title="Could not load this table" body={detail.error.message} />;
  const t = detail.data;
  const tabs = TABS.filter((x) => (x.id === "promote" ? NEXT[t.layer] !== null : x.id === "ingest" ? t.layer === "bronze" : true));
  return (
    <section className="orion-panel flex min-w-0 flex-col gap-3 p-4">
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-mono text-[15px] font-semibold text-foreground">{t.fqn} <LayerBadge layer={t.layer} /></h2>
          <p className="text-[11px] text-muted-foreground">
            {t.description ?? LAYER[t.layer].hint}
            {t.schema ? <> · schema <Link className="font-mono text-primary hover:underline" href={`${dataBeltHref("schema-registry")}?schema=${t.schema.id}`}>{t.schema.dataset_key} v{t.schema.version}</Link></> : null}
          </p>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {t.layer === "gold" ? (
            <button type="button" onClick={() => publish.mutate()} disabled={publish.isPending || !t.delta.exists}
              className="orion-add-widget flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12px] font-semibold disabled:opacity-60">
              {publish.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Database className="h-3.5 w-3.5" />} {t.warehouse_relation ? "Republish" : "Publish to warehouse"}
            </button>
          ) : null}
          <button type="button" onClick={() => optimize.mutate()} disabled={optimize.isPending || !t.delta.exists || t.delta.files < 2}
            title={t.delta.files < 2 ? "Nothing to compact" : "Merge small files"}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-[12px] text-foreground hover:border-primary disabled:opacity-50">
            {optimize.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Boxes className="h-3.5 w-3.5" />} Optimize
          </button>
        </div>
      </header>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {[
          ["Rows", t.delta.row_count.toLocaleString()],
          ["Version", t.delta.version ?? "—"],
          ["Files", t.delta.files],
          ["Last commit", when(t.last_commit_at)],
          ["Warehouse", t.warehouse_relation ?? "Not published"],
        ].map(([k, v]) => (
          <div key={String(k)} className="rounded-lg border border-border px-2.5 py-1.5">
            <dt className={label}>{k}</dt>
            <dd className="truncate text-[12px] text-foreground" title={String(v)}>
              {k === "Warehouse" && t.warehouse_relation ? (
                <Link href={`${dataBeltHref("warehouse")}?relation=${encodeURIComponent(t.warehouse_relation)}`} className="flex items-center gap-1 font-mono text-[11px] text-primary hover:underline">{v}<ArrowUpRight className="h-3 w-3" /></Link>
              ) : v}
            </dd>
          </div>
        ))}
      </dl>
      <nav className="flex flex-wrap gap-1 border-b border-border pb-1.5" role="tablist">
        {tabs.map((x) => (
          <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} onClick={() => setTab(x.id)}
            className={cn("flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11.5px] transition", tab === x.id ? "bg-primary/15 text-primary" : "text-muted-foreground hover:text-foreground")}>
            <x.icon className="h-3.5 w-3.5" /> {x.id === "promote" ? `Promote to ${NEXT[t.layer]}` : x.label}
          </button>
        ))}
      </nav>
      {tab === "data" ? <DataTab table={t} />
        : tab === "ingest" ? <IngestPanel table={t} onDone={refresh} />
          : tab === "promote" && NEXT[t.layer] ? <PromotePanel table={t} onDone={(nid) => { refresh(); onSelect(nid); }} />
            : tab === "history" ? <HistoryTab table={t} />
              : tab === "columns" ? (
                <ul className="grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
                  {t.delta.columns.length ? t.delta.columns.map((c) => (
                    <li key={c.name} className="flex justify-between rounded-md border border-border px-2.5 py-1.5 font-mono text-[11px]"><span className="text-foreground">{c.name}</span><span className="text-muted-foreground">{c.data_type}</span></li>
                  )) : <li className="text-[11px] text-muted-foreground">Columns appear after the first commit.</li>}
                </ul>
              ) : <LineageFlow graph={t.lineage} />}
    </section>
  );
}

export function LakehouseWorkspace() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const list = useQuery({ queryKey: keys.list, queryFn: fetchLakehouseTables });
  const selected = params.get("table") ?? list.data?.[0]?.id ?? null;
  const pick = (id: string) => router.replace(`?table=${id}`, { scroll: false });
  const grouped = useMemo(() => {
    const m = new Map<string, LakehouseTableInfo[]>();
    for (const t of list.data ?? []) m.set(t.namespace, [...(m.get(t.namespace) ?? []), t]);
    return [...m.entries()];
  }, [list.data]);

  return (
    <BeltPageFrame
      title="Lakehouse"
      subtitle="Delta tables in bronze, silver and gold. Every batch is validated against its registered schema, committed once, and traceable to the warehouse."
      action={
        <button type="button" onClick={() => setCreating(true)} className="orion-add-widget flex h-9 items-center gap-2 rounded-lg px-3.5 text-[12px] font-semibold">
          <Plus className="h-4 w-4" /> New table
        </button>
      }
    >
      {creating ? <NewTableForm onDone={(id) => { setCreating(false); if (id) { qc.invalidateQueries({ queryKey: keys.list }); pick(id); } }} /> : null}
      {list.isPending ? <Centered icon={Loader2} title="Loading the catalog" body="" />
        : list.isError ? <Centered icon={AlertTriangle} title="Could not load the lakehouse" body={list.error.message} />
          : list.data.length === 0 && !creating ? (
            <Centered icon={Boxes} title="No lakehouse tables yet" body="Create a bronze table from a registered schema, ingest a batch, then promote it to silver and gold."
              action={<div className="flex gap-2">
                <button type="button" onClick={() => setCreating(true)} className="orion-add-widget flex h-9 items-center gap-2 rounded-lg px-3.5 text-[12px] font-semibold"><Plus className="h-4 w-4" /> New table</button>
                <Link href={dataBeltHref("schema-registry")} className="flex h-9 items-center gap-2 rounded-lg border border-border px-3.5 text-[12px] text-foreground"><Layers className="h-4 w-4" /> Schemas</Link>
              </div>} />
          ) : list.data.length ? (
            <div className="grid min-h-0 gap-3 lg:grid-cols-[270px_1fr]">
              <aside className="orion-panel flex flex-col gap-3 p-2.5">
                {grouped.map(([ns, tables]) => (
                  <div key={ns} className="flex flex-col gap-1">
                    <span className={cn(label, "flex items-center gap-1 px-1")}><GitBranch className="h-3 w-3" /> {ns}</span>
                    {tables.map((t) => (
                      <button key={t.id} type="button" onClick={() => pick(t.id)}
                        className={cn("flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-left transition", t.id === selected ? "bg-primary/12 ring-1 ring-primary/40" : "hover:bg-foreground/[0.04]")}>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-mono text-[11.5px] text-foreground">{t.name}</span>
                          <span className="block text-[10px] text-muted-foreground">{t.row_count.toLocaleString()} rows · v{t.table_version ?? "—"}{t.warehouse_relation ? " · served" : ""}</span>
                        </span>
                        <LayerBadge layer={t.layer} />
                      </button>
                    ))}
                  </div>
                ))}
              </aside>
              {selected ? <TableDetail key={selected} id={selected} onSelect={pick} /> : null}
            </div>
          ) : null}
    </BeltPageFrame>
  );
}
