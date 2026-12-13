"use client";

/**
 * Semantic Layer — `/api/v1/semantic`. Named metrics over warehouse tables,
 * shared by this API and CRM Analytics. A definition is validated against
 * the live warehouse (relation, columns, types, a real run) before it can be
 * published; every publish is an immutable version you can restore.
 */

import { SkeletonCard } from "@/shared/components/ui/skeleton";
import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Check, FlaskConical, Gauge, History, Loader2, Play, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { cn } from "@/shared/lib/utils";
import {
  createMetric, deleteMetric, fetchSemanticMetric, fetchSemanticMetrics, fetchWarehouseCatalog, publishMetric, queryMetric, restoreMetric, validateMetric,
  type FilterOp, type MetricFilterIn, type MetricInput, type MetricValidation, type SemanticMetricDetail,
} from "../../api";
import { BeltPageFrame } from "../belt-page-frame";
import { ConfirmTyped, ErrorNote, Pill, Tabs, Unavailable, field, label, when } from "../platform-ui";
import { Centered } from "../shell";

const keys = { list: ["data-belt", "semantic"] as const, one: (n: string) => ["data-belt", "semantic", n] as const };
const OPS: FilterOp[] = ["=", "!=", ">", ">=", "<", "<=", "in", "not in", "is null", "is not null"];
const AGGS = ["SUM", "COUNT", "AVG", "COUNT_DISTINCT"] as const;

function parseValue(raw: string, op: FilterOp): MetricFilterIn["value"] {
  if (op === "is null" || op === "is not null") return null;
  const one = (v: string) => (v.trim() !== "" && !Number.isNaN(Number(v)) ? Number(v) : v.trim());
  return op === "in" || op === "not in" ? raw.split(",").map(one).filter((v) => v !== "") : one(raw);
}

function Validation({ v }: { v: MetricValidation }) {
  return (
    <div className={cn("flex flex-col gap-1.5 rounded-lg border p-3 text-xs", v.valid ? "border-emerald-400/30 bg-emerald-400/5" : "border-red-400/30 bg-red-400/5")} aria-live="polite">
      <p className={cn("font-semibold", v.valid ? "text-emerald-300" : "text-red-300")}>{v.valid ? "Valid against the warehouse" : "Not valid — can't be published"}</p>
      {v.errors.map((e) => <p key={e} className="text-red-200">• {e}</p>)}
      {v.warnings.map((w) => <p key={w} className="text-amber-200">• {w}</p>)}
      {v.sql ? <pre className="overflow-x-auto rounded bg-black/30 p-2 font-mono text-xs text-foreground/90">{v.sql}</pre> : null}
      {v.preview ? <p className="text-muted-foreground">Preview: {v.preview.rows.map((r) => r.join(" · ")).join("  |  ") || "no rows"}</p> : null}
    </div>
  );
}

function Editor({ initial, existing, onDone }: { initial?: SemanticMetricDetail; existing: boolean; onDone: (name?: string) => void }) {
  const catalog = useQuery({ queryKey: ["data-belt", "warehouse", "catalog"], queryFn: fetchWarehouseCatalog });
  const [rel] = useState(() => (initial ? initial.relation : ""));
  const [relation, setRelation] = useState(rel);
  const [name, setName] = useState(initial?.name ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [owner, setOwner] = useState(initial?.owner ?? "");
  const [measure, setMeasure] = useState(initial?.measure_column ?? "");
  const [agg, setAgg] = useState<MetricInput["aggregation"]>((initial?.aggregation as MetricInput["aggregation"]) ?? "SUM");
  const [dims, setDims] = useState<string[]>(initial?.dimensions ?? []);
  const latestSpec = (initial?.versions[0]?.definition?.filter_spec as MetricFilterIn[] | undefined) ?? [];
  const [filters, setFilters] = useState<{ column: string; op: FilterOp; raw: string }[]>(
    latestSpec.map((f) => ({ column: f.column, op: f.op, raw: Array.isArray(f.value) ? f.value.join(", ") : String(f.value ?? "") })));
  const [note, setNote] = useState("");
  const relations = catalog.data?.relations ?? [];
  const columns = relations.find((r) => r.fqn === relation)?.columns ?? [];
  const legacy = !!initial && initial.filters.length > 0 && latestSpec.length === 0;
  const input = (): MetricInput => {
    const [database, schema, table] = relation.split(".");
    return { name: name.trim(), description: description.trim(), owner: owner.trim() || null, database, schema, table, measure_column: measure, aggregation: agg,
      dimensions: dims, filters: filters.map((f) => ({ column: f.column, op: f.op, value: parseValue(f.raw, f.op) })), change_note: note.trim() || undefined };
  };
  const signature = JSON.stringify([relation, name, description, owner, measure, agg, dims, filters]);
  const [checkedFor, setCheckedFor] = useState("");
  const validate = useMutation({ mutationFn: () => validateMetric(input()), onSuccess: () => setCheckedFor(signature) });
  const publish = useMutation({
    mutationFn: () => (existing ? publishMetric(initial!.name, input()) : createMetric(input())),
    onSuccess: (r) => { toast.success(r.result === "unchanged" ? "Nothing changed" : `Published ${r.metric.name} v${r.metric.version}`); onDone(r.metric.name); },
    onError: (e: Error) => toast.error("Not published", { description: e.message }),
  });
  const fresh = validate.data && checkedFor === signature;
  const ready = relation && name.trim() && description.trim() && measure;
  return (
    <div className="grid gap-4 lg:grid-cols-[1.1fr_1fr]">
      <div className="flex flex-col gap-2.5">
        {legacy ? <Unavailable>This metric uses legacy text filters ({initial!.filters.join(" AND ")}). Saving replaces them with the structured filters below.</Unavailable> : null}
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1"><span className={label}>Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} disabled={existing} className={cn(field, "disabled:opacity-60")} placeholder="Revenue" /></label>
          <label className="flex flex-col gap-1"><span className={label}>Owner</span>
            <input value={owner} onChange={(e) => setOwner(e.target.value)} className={field} placeholder="finance" /></label>
        </div>
        <label className="flex flex-col gap-1"><span className={label}>Description</span>
          <input value={description} onChange={(e) => setDescription(e.target.value)} className={field} placeholder="What this number means" /></label>
        <label className="flex flex-col gap-1"><span className={label}>Warehouse relation</span>
          <select value={relation} onChange={(e) => { setRelation(e.target.value); setMeasure(""); setDims([]); setFilters([]); }} className={field}>
            <option value="">{catalog.isPending ? "Loading…" : relations.length ? "Choose a published table" : "Nothing published — publish a gold table first"}</option>
            {relations.map((r) => <option key={r.fqn} value={r.fqn}>{r.fqn}</option>)}
          </select></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="flex flex-col gap-1"><span className={label}>Aggregation</span>
            <select value={agg} onChange={(e) => setAgg(e.target.value as MetricInput["aggregation"])} className={field}>{AGGS.map((a) => <option key={a}>{a}</option>)}</select></label>
          <label className="flex flex-col gap-1"><span className={label}>Of column</span>
            <select value={measure} onChange={(e) => setMeasure(e.target.value)} className={field}>
              <option value="">column…</option>{columns.map((c) => <option key={c.name} value={c.name}>{c.name} · {c.type}</option>)}</select></label>
        </div>
        <div className="flex flex-col gap-1"><span className={label}>Dimensions callers may group by</span>
          <div className="flex flex-wrap gap-1">
            {columns.map((c) => {
              const on = dims.includes(c.name);
              return <button key={c.name} type="button" aria-pressed={on} onClick={() => setDims(on ? dims.filter((d) => d !== c.name) : [...dims, c.name])}
                className={cn("rounded-md border px-1.5 py-0.5 font-mono text-xs", on ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground")}>{c.name}</button>;
            })}
          </div></div>
        <div className="flex flex-col gap-1.5"><span className={label}>Always-on filters</span>
          {filters.map((f, i) => (
            <div key={i} className="grid grid-cols-[1fr_96px_1fr_28px] gap-1.5">
              <select aria-label="Filter column" value={f.column} onChange={(e) => setFilters(filters.map((x, j) => (j === i ? { ...x, column: e.target.value } : x)))} className={field}>
                <option value="">column…</option>{columns.map((c) => <option key={c.name}>{c.name}</option>)}</select>
              <select aria-label="Operator" value={f.op} onChange={(e) => setFilters(filters.map((x, j) => (j === i ? { ...x, op: e.target.value as FilterOp } : x)))} className={field}>
                {OPS.map((o) => <option key={o}>{o}</option>)}</select>
              <input aria-label="Value" value={f.raw} disabled={f.op === "is null" || f.op === "is not null"} placeholder={f.op.includes("in") ? "a, b, c" : "value"}
                onChange={(e) => setFilters(filters.map((x, j) => (j === i ? { ...x, raw: e.target.value } : x)))} className={cn(field, "disabled:opacity-40")} />
              <button type="button" aria-label="Remove filter" onClick={() => setFilters(filters.filter((_, j) => j !== i))} className="text-muted-foreground hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          ))}
          <button type="button" disabled={!columns.length} onClick={() => setFilters([...filters, { column: "", op: "=", raw: "" }])} className="flex w-fit items-center gap-1 text-xs text-primary disabled:opacity-40"><Plus className="h-3.5 w-3.5" /> Add filter</button>
        </div>
        {existing ? <label className="flex flex-col gap-1"><span className={label}>Change note</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} className={field} placeholder="Why this changes" /></label> : null}
      </div>
      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => validate.mutate()} disabled={!ready || validate.isPending}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-border px-3 text-sm hover:border-primary disabled:opacity-50">
            {validate.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FlaskConical className="h-3.5 w-3.5" />} Validate
          </button>
          <button type="button" onClick={() => publish.mutate()} disabled={!fresh || !validate.data?.valid || publish.isPending}
            title={!fresh ? "Validate the current definition first" : undefined}
            className="orion-add-widget flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold disabled:opacity-50">
            {publish.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} {existing ? "Publish new version" : "Create metric"}
          </button>
          <button type="button" onClick={() => onDone()} className="h-8 px-2 text-sm text-muted-foreground hover:text-foreground">Cancel</button>
        </div>
        <ErrorNote error={validate.error} />
        {validate.data ? <Validation v={validate.data} /> : <p className="text-xs text-muted-foreground">Validation checks the relation, every column and its type against the live warehouse, then runs the compiled query. Nothing is stored until you publish.</p>}
        {validate.data && !fresh ? <p className="text-xs text-amber-300">The definition changed since it was validated — validate again.</p> : null}
      </div>
    </div>
  );
}

function TryIt({ m }: { m: SemanticMetricDetail }) {
  const [dims, setDims] = useState<string[]>([]);
  const [fcol, setFcol] = useState("");
  const [fval, setFval] = useState("");
  const run = useMutation({ mutationFn: () => queryMetric(m.name, { dimensions: dims, filters: fcol && fval ? [{ column: fcol, op: "=", value: parseValue(fval, "=") }] : [] }) });
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1"><span className={label}>Group by</span>
          <div className="flex flex-wrap gap-1">{m.dimensions.length ? m.dimensions.map((d) => {
            const on = dims.includes(d);
            return <button key={d} type="button" aria-pressed={on} onClick={() => setDims(on ? dims.filter((x) => x !== d) : [...dims, d])}
              className={cn("rounded-md border px-1.5 py-0.5 font-mono text-xs", on ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground")}>{d}</button>;
          }) : <span className="text-xs text-muted-foreground">no dimensions</span>}</div></div>
        {m.dimensions.length ? <>
          <select value={fcol} onChange={(e) => setFcol(e.target.value)} className={field} aria-label="Filter on"><option value="">no filter</option>{m.dimensions.map((d) => <option key={d}>{d}</option>)}</select>
          <input value={fval} onChange={(e) => setFval(e.target.value)} disabled={!fcol} placeholder="equals…" className={cn(field, "w-32")} aria-label="Filter value" />
        </> : null}
        <button type="button" onClick={() => run.mutate()} disabled={run.isPending} className="orion-add-widget flex h-8 items-center gap-1.5 rounded-lg px-3 text-sm font-semibold disabled:opacity-60">
          {run.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />} Run
        </button>
      </div>
      <ErrorNote error={run.error} />
      {run.data ? (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-left text-xs">
            <thead><tr className="text-xs uppercase tracking-wider text-muted-foreground">{run.data.columns.map((c) => <th key={c} className="px-3 py-2 font-medium">{c}</th>)}</tr></thead>
            <tbody>{run.data.rows.map((r, i) => <tr key={i} className="border-t border-border">{r.map((c, j) => <td key={j} className="px-3 py-1.5">{cell(c)}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : <p className="text-xs text-muted-foreground">Runs exactly what callers get — the same sandboxed path as the API.</p>}
    </div>
  );
}

const TABS = [{ id: "definition", label: "Definition", icon: Gauge }, { id: "try", label: "Try it", icon: Play }, { id: "versions", label: "Versions", icon: History }, { id: "edit", label: "Edit", icon: FlaskConical }] as const;

function Detail({ name, onChanged }: { name: string; onChanged: (n?: string | null) => void }) {
  const qc = useQueryClient();
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("definition");
  const [deleting, setDeleting] = useState(false);
  const q = useQuery({ queryKey: keys.one(name), queryFn: () => fetchSemanticMetric(name) });
  const restore = useMutation({
    mutationFn: (v: number) => restoreMetric(name, v),
    onSuccess: (r) => { toast.success(r.result === "unchanged" ? "Already current" : `Restored as v${r.metric.version}`); qc.invalidateQueries({ queryKey: keys.list }); q.refetch(); },
    onError: (e: Error) => toast.error("Not restored", { description: e.message }),
  });
  const del = useMutation({
    mutationFn: () => deleteMetric(name),
    onSuccess: () => { toast.success(`Deleted ${name}`); setDeleting(false); onChanged(null); },
    onError: (e: Error) => toast.error("Not deleted", { description: e.message }),
  });
  if (q.isPending) return <SkeletonCard className="min-h-[300px] flex-1" lines={6} />;
  if (q.isError) return <ErrorNote error={q.error} />;
  const m = q.data;
  return (
    <section className="orion-panel flex min-w-0 flex-col gap-3 p-4" aria-label={`Metric ${m.name}`}>
      <header className="flex flex-wrap items-start gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold text-foreground">{m.name} <Pill status="ok">v{m.version}</Pill></h2>
          <p className="text-xs text-muted-foreground">{m.description}{m.owner ? ` · owner ${m.owner}` : ""} · updated {when(m.updated_at)}</p>
        </div>
        <button type="button" onClick={() => setDeleting(true)} className="ml-auto flex h-8 items-center gap-1.5 rounded-lg border border-red-400/30 px-3 text-xs text-red-200"><Trash2 className="h-3.5 w-3.5" /> Delete</button>
      </header>
      <Tabs tabs={[...TABS]} value={tab} onChange={setTab} label="Metric sections" />
      {tab === "definition" ? (
        <dl className="grid gap-2 text-xs sm:grid-cols-2">
          {[["Relation", <span key="r" className="font-mono">{m.relation}</span>], ["Measure", <span key="m" className="font-mono">{m.aggregation}({m.measure_column})</span>],
            ["Dimensions", m.dimensions.join(", ") || "—"], ["Filters", <span key="f" className="font-mono">{m.filters.join(" AND ") || "—"}</span>],
            ["Served by", <ul key="s" className="font-mono text-xs">{m.served_by.map((s) => <li key={s}>{s}</li>)}</ul>]].map(([k, v]) => (
            <div key={String(k)} className="rounded-md border border-border px-2.5 py-1.5"><dt className={label}>{k}</dt><dd className="mt-0.5 text-foreground">{v}</dd></div>
          ))}
        </dl>
      ) : tab === "try" ? <TryIt m={m} />
        : tab === "versions" ? (
          <ol className="flex flex-col gap-1.5">
            {m.versions.map((v) => (
              <li key={v.version} className="flex flex-wrap items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-xs">
                <span className="font-mono font-semibold text-foreground">v{v.version}</span><span className="text-muted-foreground">{v.change_note ?? "—"}</span>
                <span className="text-muted-foreground">{when(v.created_at)}</span>
                {v.version !== m.version ? (
                  <button type="button" onClick={() => restore.mutate(v.version)} disabled={restore.isPending} className="ml-auto flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-xs hover:border-primary disabled:opacity-50">
                    <RotateCcw className="h-3 w-3" /> Restore
                  </button>
                ) : <span className="ml-auto text-xs text-emerald-300">current</span>}
              </li>
            ))}
          </ol>
        ) : <Editor key={`${m.name}-${m.version}`} initial={m} existing onDone={(n) => { if (n) { q.refetch(); onChanged(n); setTab("definition"); } else setTab("definition"); }} />}
      <ConfirmTyped open={deleting} title={`Delete ${m.name}?`} phrase={m.name} action="Delete metric" busy={del.isPending}
        body={<>Every caller that queries <b>{m.name}</b> — this API and CRM Analytics — will start getting “no such metric”. Its version history is removed too.</>}
        onConfirm={() => del.mutate()} onClose={() => setDeleting(false)} />
    </section>
  );
}

/** A result cell: floats lose their binary noise (456116.6000000003 -> 456116.6). */
function cell(value: unknown): string {
  if (value === null || value === undefined) return "null";
  if (typeof value === "number" && !Number.isInteger(value)) return String(Number(value.toPrecision(12)));
  return String(value);
}

export function SemanticWorkspace() {
  const router = useRouter();
  const params = useSearchParams();
  const qc = useQueryClient();
  const [creating, setCreating] = useState(false);
  const [q, setQ] = useState("");
  const list = useQuery({ queryKey: keys.list, queryFn: fetchSemanticMetrics });
  const selected = params.get("metric") ?? list.data?.[0]?.name ?? null;
  const shown = useMemo(() => (list.data ?? []).filter((m) => !q || `${m.name} ${m.description} ${m.owner ?? ""}`.toLowerCase().includes(q.toLowerCase())), [list.data, q]);
  const pick = (n: string | null) => router.replace(n ? `?metric=${encodeURIComponent(n)}` : "?", { scroll: false });
  useEffect(() => { if (list.data && selected && !list.data.some((m) => m.name === selected)) pick(list.data[0]?.name ?? null); }, [list.data]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <BeltPageFrame title="Semantic Layer" subtitle="Named metrics every tool reads the same way — this API and CRM Analytics. Definitions are checked against the live warehouse before they publish, and every version is kept."
      action={<button type="button" onClick={() => setCreating(true)} className="orion-add-widget flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold"><Plus className="h-4 w-4" /> New metric</button>}>
      {creating ? <section className="orion-panel p-4"><h2 className="mb-3 text-sm font-semibold">New metric</h2>
        <Editor existing={false} onDone={(n) => { setCreating(false); qc.invalidateQueries({ queryKey: keys.list }); if (n) pick(n); }} /></section> : null}
      {list.isPending ? <SkeletonCard className="min-h-[300px] flex-1" lines={6} /> : list.isError ? <ErrorNote error={list.error} /> :
        list.data.length === 0 && !creating ? <Centered icon={Gauge} title="No metrics yet" body="Define a metric over a published gold table. CRM Analytics and the semantic API will both serve it."
          action={<button type="button" onClick={() => setCreating(true)} className="orion-add-widget flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold"><Plus className="h-4 w-4" /> New metric</button>} /> :
          list.data.length ? (
            <div className="grid min-h-0 gap-3 lg:grid-cols-[280px_1fr]">
              <aside className="orion-panel flex flex-col gap-2 p-2.5" aria-label="Metrics">
                <label className="orion-glass-control flex items-center gap-1.5 rounded-md px-2 py-1.5">
                  <Search className="h-3.5 w-3.5 text-muted-foreground" />
                  <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search metrics" aria-label="Search metrics" className="w-full bg-transparent text-xs outline-none" />
                </label>
                <ul className="flex flex-col gap-1">
                  {shown.map((m) => (
                    <li key={m.name}><button type="button" onClick={() => pick(m.name)} aria-current={m.name === selected}
                      className={cn("w-full rounded-lg px-2.5 py-2 text-left transition", m.name === selected ? "bg-primary/12 ring-1 ring-primary/40" : "hover:bg-foreground/[0.04]")}>
                      <span className="block truncate text-sm font-medium text-foreground">{m.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">v{m.version} · {m.aggregation} · {m.relation}</span>
                    </button></li>
                  ))}
                  {shown.length === 0 ? <li className="px-2 py-3 text-xs text-muted-foreground">No match.</li> : null}
                </ul>
              </aside>
              {selected ? <Detail key={selected} name={selected} onChanged={(n) => { qc.invalidateQueries({ queryKey: keys.list }); pick(n ?? null); }} /> : null}
            </div>
          ) : null}
    </BeltPageFrame>
  );
}
