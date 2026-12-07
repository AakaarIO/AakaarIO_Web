"use client";

/**
 * Data Quality — the rules on each pipeline's quality-check step, served by
 * `/api/v1/quality`. Rules run for real inside the pipeline worker; "Try your
 * rules" runs the same engine on sample rows you paste (nothing is stored, and
 * FAIL is reported as "would stop the pipeline" instead of stopping).
 */

import { SkeletonCard } from "@/shared/components/ui/skeleton";
import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, FlaskConical, Loader2, Pencil, Plus, ShieldCheck, Trash2, XCircle } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { cn } from "@/shared/lib/utils";
import {
  checkQuality,
  createQualityRule,
  deleteQualityRule,
  fetchPipeline,
  fetchQualityRules,
  fetchRuleTypes,
  updateQualityRule,
  type QualityCheckResult,
  type QualityPolicy,
  type QualityRule,
  type QualityRuleType,
  type QualityRuleTypeInfo,
} from "../../api";
import { useBackendSession, usePipelines } from "../../hooks";
import { BeltPageFrame, StepPath } from "../belt-page-frame";
import { Centered } from "../shell";
import { useConfirm } from "@/shared/components/ui/confirm-dialog";
import { dataBeltHref } from "@/features/data-belt/constants/sections";
import { friendlyError } from "@/shared/lib/friendly-error";

const keys = { rules: ["data-belt", "quality", "rules"] as const, types: ["data-belt", "quality", "types"] as const };

const POLICY_META: Record<QualityPolicy, { label: string; hint: string; tone: string }> = {
  WARN: { label: "Warn", hint: "Record it, keep the rows", tone: "text-amber-300 border-amber-400/30 bg-amber-400/10" },
  QUARANTINE: { label: "Quarantine", hint: "Set failing rows aside", tone: "text-sky-300 border-sky-400/30 bg-sky-400/10" },
  AUTO_FIX: { label: "Auto-fix", hint: "Fill empties / drop duplicates", tone: "text-emerald-300 border-emerald-400/30 bg-emerald-400/10" },
  FAIL: { label: "Fail", hint: "Stop the pipeline", tone: "text-red-300 border-red-400/30 bg-red-400/10" },
};

const FIELD_HINT: Record<string, string> = {
  column: "Column name, e.g. email",
  columns: "Columns, comma separated, e.g. email, order_id",
  expected_type: "int · float · bool · str · date · datetime",
  minimum: "Smallest allowed value",
  maximum: "Largest allowed value",
  pattern: "Regular expression, e.g. ^[^@]+@[^@]+$",
  max_age_seconds: "Maximum age in seconds, e.g. 86400",
  valid_values: "Allowed values, comma separated",
  sql: "SELECT … FROM batch WHERE … (rows returned fail)",
  table_name: "Table name inside the SQL (default: batch)",
  fill_value: "Value to fill empty cells with (auto-fix)",
  now: "",
};

const SAMPLE = `[
  {"order_id": 1, "email": "asha@example.com", "amount": 1200},
  {"order_id": 2, "email": "", "amount": 450},
  {"order_id": 2, "email": "ravi@example.com", "amount": 98000}
]`;

/** Form values → the config the API expects (numbers as numbers, lists as lists). */
function toConfig(type: QualityRuleTypeInfo, values: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of [...type.required, ...type.optional]) {
    const raw = (values[key] ?? "").trim();
    if (!raw) continue;
    if (key === "columns" || key === "valid_values") out[key] = raw.split(",").map((x) => x.trim()).filter(Boolean);
    else if (["minimum", "maximum", "max_age_seconds"].includes(key)) out[key] = Number(raw);
    else out[key] = raw;
  }
  return out;
}

function fromConfig(config: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(Object.entries(config).map(([k, v]) => [k, Array.isArray(v) ? v.join(", ") : String(v ?? "")]));
}

/** What each rule type checks, in plain words (the raw type is an API name). */
const RULE_LABEL: Record<QualityRuleType, string> = {
  NULL: "not empty",
  DUPLICATE: "no duplicates",
  TYPE: "type",
  UNIQUENESS: "unique",
  RANGE: "in range",
  REGEX: "matches pattern",
  FRESHNESS: "fresh",
  REFERENTIAL_INTEGRITY: "references",
  CUSTOM_SQL: "custom SQL",
};

/** Rules whose column isn't in the sample rows — every row would fail them. */
function missingColumns(rules: QualityRule[], present: Set<string>): string[] {
  const out: string[] = [];
  for (const r of rules) {
    const config = r.config as Record<string, unknown>;
    const columns = [config.column, ...(Array.isArray(config.columns) ? config.columns : [])];
    for (const c of columns) if (typeof c === "string" && c && !present.has(c)) out.push(`${r.name}: ${c}`);
  }
  return out;
}

/** JSON array of objects, or CSV with a header row. */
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
      return [c, v !== "" && !Number.isNaN(Number(v)) ? Number(v) : v];
    }));
  });
}

function PolicyBadge({ policy }: { policy: QualityPolicy }) {
  const m = POLICY_META[policy];
  return <span className={cn("rounded-full border px-2 py-0.5 text-xs font-semibold", m.tone)}>{m.label}</span>;
}

/* ── rule form (new / edit) ─────────────────────────────────────────── */
function RuleForm({ types, rule, onDone }: { types: QualityRuleTypeInfo[]; rule?: QualityRule; onDone: () => void }) {
  const editing = Boolean(rule);
  const pipelines = usePipelines();
  const [pipelineId, setPipelineId] = useState(rule?.pipeline_id ?? "");
  const [nodeId, setNodeId] = useState(rule?.dag_node_id ?? "");
  const [name, setName] = useState(rule?.name ?? "");
  const [ruleType, setRuleType] = useState<QualityRuleType>(rule?.rule_type ?? "NULL");
  const [policy, setPolicy] = useState<QualityPolicy>(rule?.policy ?? "WARN");
  const [values, setValues] = useState<Record<string, string>>(rule ? fromConfig(rule.config) : {});
  const type = types.find((t) => t.type === ruleType) ?? types[0];
  const detail = useQuery({ queryKey: ["data-belt", "pipelines", pipelineId], queryFn: () => fetchPipeline(pipelineId), enabled: Boolean(pipelineId) && !editing });
  const steps = (detail.data?.nodes ?? []).filter((n) => n.node_type === "QUALITY_CHECK");
  const policies = type.policies;
  const policyOk = policies.includes(policy) ? policy : "WARN";

  const save = useMutation({
    mutationFn: () =>
      editing
        ? updateQualityRule(rule!.id, { name: name.trim(), policy: policyOk, config: toConfig(type, values) })
        : createQualityRule({ dag_node_id: nodeId, name: name.trim(), rule_type: ruleType, policy: policyOk, config: toConfig(type, values) }),
    onSuccess: () => {
      toast.success(editing ? "Rule updated" : "Rule added");
      onDone();
    },
    onError: (e: Error) => toast.error(editing ? "Could not update the rule" : "Could not add the rule", { description: e.message }),
  });

  const fields = [...type.required, ...type.optional].filter((f) => FIELD_HINT[f] !== "");
  const missing = type.required.filter((f) => !(values[f] ?? "").trim());
  const canSave = name.trim() && (editing || nodeId) && missing.length === 0 && !save.isPending;

  return (
    <form
      className="orion-panel grid gap-3 p-4 md:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (canSave) save.mutate();
      }}
    >
      <p className="text-sm font-semibold text-foreground md:col-span-2">{editing ? `Edit “${rule!.name}”` : "New quality rule"}</p>
      {!editing && (
        <>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Pipeline
            <select value={pipelineId} onChange={(e) => { setPipelineId(e.target.value); setNodeId(""); }} className="h-9 rounded-lg border border-border bg-background px-2 text-sm text-foreground">
              <option value="">Choose a pipeline…</option>
              {(pipelines.data?.items ?? []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Quality-check step
            <select value={nodeId} onChange={(e) => setNodeId(e.target.value)} disabled={!pipelineId} className="h-9 rounded-lg border border-border bg-background px-2 text-sm text-foreground disabled:opacity-50">
              <option value="">{!pipelineId ? "Pick a pipeline first" : detail.isPending ? "Loading…" : steps.length ? "Choose a step…" : "This pipeline has no quality-check step"}</option>
              {steps.map((n) => <option key={n.id} value={n.id}>{n.key}</option>)}
            </select>
          </label>
        </>
      )}
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Rule name
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} placeholder="Email is present" className="h-9 rounded-lg border border-border bg-background px-2.5 text-sm text-foreground" />
      </label>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">
        Check
        <select value={ruleType} disabled={editing} onChange={(e) => { setRuleType(e.target.value as QualityRuleType); setValues({}); }} className="h-9 rounded-lg border border-border bg-background px-2 text-sm text-foreground disabled:opacity-60">
          {types.map((t) => <option key={t.type} value={t.type}>{t.type.replaceAll("_", " ").toLowerCase()}</option>)}
        </select>
        <span className="text-xs">{type.description}</span>
      </label>
      {fields.map((f) => (
        <label key={f} className="flex flex-col gap-1 text-xs text-muted-foreground">
          {f.replaceAll("_", " ")}{type.required.includes(f) ? " *" : " (optional)"}
          <input value={values[f] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [f]: e.target.value }))} placeholder={FIELD_HINT[f] ?? ""}
            className="h-9 rounded-lg border border-border bg-background px-2.5 font-mono text-sm text-foreground" />
        </label>
      ))}
      <div className="flex flex-col gap-1 md:col-span-2">
        <span className="text-xs text-muted-foreground">When rows fail</span>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="When rows fail">
          {(Object.keys(POLICY_META) as QualityPolicy[]).map((p) => {
            const allowed = policies.includes(p);
            return (
              <button key={p} type="button" role="radio" aria-checked={policyOk === p} disabled={!allowed} onClick={() => setPolicy(p)}
                title={allowed ? POLICY_META[p].hint : `${POLICY_META[p].label} isn't available for this check`}
                className={cn("rounded-lg border px-3 py-1.5 text-left text-xs transition disabled:opacity-35",
                  policyOk === p ? "border-primary/60 bg-primary/12 text-foreground" : "border-border text-muted-foreground hover:text-foreground")}>
                <span className="block font-semibold">{POLICY_META[p].label}</span>
                <span className="block text-xs opacity-80">{POLICY_META[p].hint}</span>
              </button>
            );
          })}
        </div>
      </div>
      {!type.dry_run && <p className="text-xs text-amber-300 md:col-span-2">Custom SQL runs only inside the pipeline worker — trigger the pipeline to test it.</p>}
      <div className="flex items-center gap-2 md:col-span-2">
        <button type="submit" disabled={!canSave} className="orion-add-widget flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold disabled:opacity-50">
          {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
          {editing ? "Save rule" : "Add rule"}
        </button>
        <button type="button" onClick={onDone} className="h-9 rounded-lg border border-border px-3 text-sm text-muted-foreground hover:text-foreground">Cancel</button>
        {missing.length > 0 && <span className="text-xs text-muted-foreground">Needs: {missing.join(", ")}</span>}
      </div>
    </form>
  );
}

/* ── try it ─────────────────────────────────────────────────────────── */
function TryRules({ rules }: { rules: QualityRule[] }) {
  const runnable = rules.filter((r) => r.rule_type !== "CUSTOM_SQL");
  const [text, setText] = useState(SAMPLE);
  const [picked, setPicked] = useState<string[] | null>(null);
  const chosen = picked ?? runnable.map((r) => r.id);
  const [result, setResult] = useState<QualityCheckResult | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const run = useMutation({
    mutationFn: () => {
      const records = parseRows(text);
      const present = new Set(records.flatMap((row) => Object.keys(row)));
      setMissing(missingColumns(rules.filter((r) => chosen.includes(r.id)), present));
      return checkQuality({ records, rule_ids: chosen });
    },
    onSuccess: setResult,
    onError: (e: Error) => toast.error("Could not run the check", { description: e.message }),
  });

  return (
    <section className="orion-panel flex flex-col gap-3 p-4" aria-labelledby="try-title">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="try-title" className="flex items-center gap-2 text-sm font-semibold text-foreground"><FlaskConical className="h-4 w-4 text-primary" /> Try your rules</h2>
          <p className="text-xs text-muted-foreground">Paste sample rows (JSON array or CSV with a header). Nothing is stored.</p>
        </div>
        <button type="button" disabled={!chosen.length || run.isPending} onClick={() => run.mutate()} className="orion-add-widget flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold disabled:opacity-50">
          {run.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <FlaskConical className="h-4 w-4" />} Run check
        </button>
      </div>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_260px]">
        <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} rows={8} aria-label="Sample rows"
          className="min-h-[160px] rounded-lg border border-border bg-background p-3 font-mono text-xs text-foreground" />
        <fieldset className="flex max-h-[200px] flex-col gap-1 overflow-y-auto rounded-lg border border-border p-2.5">
          <legend className="px-1 text-xs text-muted-foreground">Rules to run</legend>
          {runnable.length === 0 && <span className="text-xs text-muted-foreground">Add a rule first.</span>}
          {runnable.map((r) => (
            <label key={r.id} className="flex items-center gap-2 text-xs text-foreground">
              <input type="checkbox" checked={chosen.includes(r.id)} onChange={(e) => setPicked(e.target.checked ? [...chosen, r.id] : chosen.filter((x) => x !== r.id))} className="h-3.5 w-3.5 accent-[var(--color-primary)]" />
              <span className="truncate">{r.name}</span>
            </label>
          ))}
        </fieldset>
      </div>

      {result && (
        <div className="flex flex-col gap-3" aria-live="polite">
          {missing.length > 0 && (
            <p className="flex items-start gap-2 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>These columns aren&apos;t in the rows you pasted, so every row fails their rule: {missing.join(", ")}.</span>
            </p>
          )}
          {/* Green only when everything passes; a warn-level failure still lets the pipeline continue. */}
          <div className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border px-3 py-2 text-sm",
            result.stops_pipeline ? "border-red-400/40 bg-red-400/10 text-red-200"
              : result.clean_rows < result.rows_in || result.overall < 1 ? "border-amber-400/30 bg-amber-400/10 text-amber-200"
              : "border-emerald-400/30 bg-emerald-400/10 text-emerald-200")}>
            {result.stops_pipeline ? <XCircle className="h-4 w-4" /> : result.overall < 1 ? <AlertTriangle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
            <span className="font-semibold">
              {result.stops_pipeline ? `“${result.stops_pipeline}” would stop the pipeline`
                : result.overall < 1 ? "The pipeline would continue, with warnings" : "Every row passes"}
            </span>
            <span>Score {(result.overall * 100).toFixed(0)}%</span>
            <span>{result.clean_rows} of {result.rows_in} rows pass through</span>
            {result.quarantined_rows > 0 && <span>{result.quarantined_rows} quarantined</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            {Object.entries(result.score).map(([dim, v]) => (
              <span key={dim} className="rounded-lg border border-border px-2.5 py-1 text-xs text-muted-foreground">
                {dim} <b className="ml-1 text-foreground">{(v * 100).toFixed(0)}%</b>
              </span>
            ))}
          </div>
          <table className="w-full text-left text-xs">
            <thead><tr className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground"><th className="py-1.5">Rule</th><th>Passed</th><th>Failed</th><th>Failing rows</th><th>Result</th></tr></thead>
            <tbody>
              {result.outcomes.map((o) => (
                <tr key={o.name} className="border-b border-border/50">
                  <td className="py-1.5 text-foreground">{o.name} <PolicyBadge policy={o.policy} /></td>
                  <td className="tabular-nums">{o.passed}</td>
                  <td className={cn("tabular-nums", o.failed ? "text-red-300" : "")}>{o.failed}</td>
                  <td className="font-mono text-muted-foreground">{o.failed_rows.length ? o.failed_rows.map((i) => `#${i + 1}`).join(" ") : "—"}</td>
                  <td className="text-muted-foreground">{o.consequence}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* ── page ────────────────────────────────────────────────────────────── */
export function QualityWorkspace() {
  const confirm = useConfirm();
  const { ready } = useBackendSession();
  const client = useQueryClient();
  const types = useQuery({ queryKey: keys.types, queryFn: fetchRuleTypes, enabled: ready, staleTime: Infinity });
  const rules = useQuery({ queryKey: keys.rules, queryFn: fetchQualityRules, enabled: ready });
  const [form, setForm] = useState<"new" | QualityRule | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => deleteQualityRule(id),
    onSuccess: () => { toast.success("Rule removed"); void client.invalidateQueries({ queryKey: keys.rules }); },
    onError: (e: Error) => toast.error("Could not remove the rule", { description: e.message }),
  });
  const groups = useMemo(() => {
    const m = new Map<string, QualityRule[]>();
    for (const r of rules.data ?? []) m.set(`${r.pipeline_id}|${r.dag_node_id}`, [...(m.get(`${r.pipeline_id}|${r.dag_node_id}`) ?? []), r]);
    return [...m.values()];
  }, [rules.data]);
  const done = () => { setForm(null); void client.invalidateQueries({ queryKey: keys.rules }); };

  return (
    <BeltPageFrame
      title="Data Quality"
      subtitle="Rules on each pipeline's quality-check step. They run on every pipeline run; try them here on sample rows first."
      action={
        <button type="button" onClick={() => setForm(form ? null : "new")} disabled={!types.data} className="orion-add-widget flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold disabled:opacity-50">
          <Plus className="h-4 w-4" /> {form ? "Close" : "New rule"}
        </button>
      }
    >
      {form && types.data && <RuleForm key={form === "new" ? "new" : form.id} types={types.data} rule={form === "new" ? undefined : form} onDone={done} />}
      {rules.isError ? (
        <Centered icon={AlertTriangle} title="Could not load quality rules" body={friendlyError(rules.error)} />
      ) : rules.isPending ? (
        <SkeletonCard className="min-h-[300px] flex-1" lines={6} />
      ) : groups.length === 0 ? (
        <Centered icon={ShieldCheck} title="No quality rules yet" body="Add a rule to a pipeline's quality-check step — for example, “email is present” or “amount is between 0 and 10,000”." action={{ label: "Open pipelines", href: dataBeltHref("pipelines") }} />
      ) : (
        <div className="flex flex-col gap-3">
          {groups.map((g) => (
            <section key={g[0].dag_node_id} className="orion-panel overflow-hidden">
              <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
                <StepPath pipeline={g[0].pipeline_name} step={g[0].node_key} pipelineId={g[0].pipeline_id} />
                <span className="text-xs text-muted-foreground">{g.length} rule{g.length === 1 ? "" : "s"}</span>
              </div>
              <ul>
                {g.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border/50 px-4 py-2.5 last:border-0">
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2 text-sm font-medium text-foreground">{r.name} <PolicyBadge policy={r.policy} /></span>
                      <span className="block truncate font-mono text-xs text-muted-foreground">
                        {RULE_LABEL[r.rule_type] ?? r.rule_type.toLowerCase()} · {Object.entries(r.config).map(([k, v]) => `${k}=${Array.isArray(v) ? v.join("|") : String(v)}`).join(" · ")} · {r.dimension}
                      </span>
                    </span>
                    <button type="button" aria-label={`Edit ${r.name}`} onClick={() => setForm(r)} className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground hover:bg-foreground/[0.06] hover:text-foreground"><Pencil className="h-3.5 w-3.5" /></button>
                    <button type="button" aria-label={`Delete ${r.name}`} disabled={remove.isPending} onClick={async () => { if (await confirm({ title: `Delete the rule “${r.name}”?`, description: "Checks stop running for this rule.", confirmLabel: "Delete rule" })) remove.mutate(r.id); }} className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground hover:bg-red-500/10 hover:text-red-300"><Trash2 className="h-3.5 w-3.5" /></button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
      {rules.data && <TryRules rules={rules.data} />}
    </BeltPageFrame>
  );
}
