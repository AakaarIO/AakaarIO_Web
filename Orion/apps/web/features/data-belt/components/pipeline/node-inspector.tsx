"use client";

import { useMemo, useState } from "react";
import { AlertTriangle, Code2, Loader2, Save, X } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import { categoryMeta, type CanvasNode } from "../../constants/pipeline";
import { nodeTypeForCategory } from "../../hooks";
import type { DataSource, NodeType } from "../../types";

/**
 * The node configuration drawer — the real one.
 *
 * What a node needs depends entirely on what it is: a SOURCE picks a
 * registered data source, a TRANSFORM picks an engine and carries the SQL
 * that engine runs, a WAREHOUSE_LOAD names the table it writes. So this
 * renders a different form per node type, over the node's actual `config`
 * object, and saves it straight back to the pipeline.
 *
 * Every form also has a JSON escape hatch. The executor reads keys this UI
 * does not model yet, and hiding them would make the canvas less capable
 * than the API behind it.
 */

type Config = Record<string, unknown>;

const str = (config: Config, key: string, fallback = ""): string => {
  const value = config[key];
  return value === undefined || value === null ? fallback : String(value);
};

const num = (config: Config, key: string, fallback: number): number => {
  const value = Number(config[key]);
  return Number.isFinite(value) ? value : fallback;
};

/* ── shared controls ─────────────────────────────────────────────────── */

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-xs font-semibold uppercase tracking-[.12em] text-muted-foreground">
        {label}
      </span>
      {children}
      {hint ? <span className="text-xs leading-relaxed text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

const inputClass =
  "orion-glass-control h-8 rounded-lg px-2.5 text-sm text-foreground outline-none";
const areaClass =
  "orion-glass-control rounded-lg px-2.5 py-2 font-mono text-xs leading-relaxed text-foreground outline-none";

/* ── per-type forms ──────────────────────────────────────────────────── */

function SourceForm({
  config,
  set,
  dataSources,
}: {
  config: Config;
  set: (key: string, value: unknown) => void;
  dataSources: DataSource[];
}) {
  return (
    <>
      <Field
        label="Data source"
        hint="Registered on the Data Sources page — HTTP, API, Kaggle, CSV, Postgres or S3."
      >
        <select
          value={str(config, "source_id")}
          onChange={(event) => set("source_id", event.target.value || undefined)}
          className={inputClass}
        >
          <option value="">Select a source…</option>
          {dataSources.map((source) => (
            <option key={source.id} value={source.id}>
              {source.name} ({source.connector_type})
            </option>
          ))}
        </select>
      </Field>

      <Field
        label="Dataset key"
        hint="The Lakehouse table it fills: sales.orders → namespace sales, table orders; a plain key goes under pipelines."
      >
        <input
          value={str(config, "dataset_key")}
          onChange={(event) => set("dataset_key", event.target.value || undefined)}
          placeholder="retail_orders"
          className={inputClass}
        />
      </Field>

      <label className="flex items-center gap-2 text-xs text-foreground">
        <input
          type="checkbox"
          checked={Boolean(config.land_bronze)}
          onChange={(event) => set("land_bronze", event.target.checked || undefined)}
          className="h-3.5 w-3.5 accent-[#35dadd]"
        />
        Land rows in Bronze
        <span className="text-xs text-muted-foreground">
          — off means schema check only, no data written
        </span>
      </label>

      {config.land_bronze ? (
        <Field label="Each run" hint="Append adds the rows again on every run; Overwrite keeps only the latest read.">
          <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Each run">
            {(
              [
                ["append", "Append rows"],
                ["overwrite", "Overwrite table"],
              ] as const
            ).map(([mode, label]) => {
              const active = (str(config, "write_mode") || "append") === mode;
              return (
                <button
                  key={mode}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => set("write_mode", mode === "append" ? undefined : mode)}
                  className={`${inputClass} text-left ${active ? "border-[#35dadd]/60 text-foreground" : "text-muted-foreground"}`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </Field>
      ) : null}

      <Field label="Chunk size">
        <input
          type="number"
          min={1}
          value={num(config, "chunk_size", 1000)}
          onChange={(event) => set("chunk_size", Number(event.target.value))}
          className={inputClass}
        />
      </Field>
    </>
  );
}

const ENGINES = [
  { id: "polars", label: "Polars SQL", ready: true, hint: "In-process. Fast, no server." },
  { id: "sql", label: "DuckDB SQL", ready: true, hint: "In-process SQL over the batch." },
  { id: "python", label: "Python", ready: true, hint: "A sandboxed function over the rows." },
  {
    id: "dbt",
    label: "dbt",
    ready: false,
    hint: "Runs `dbt run` against a project directory. Needs dbt-core and a warehouse.",
  },
];

function TransformForm({ config, set }: { config: Config; set: (k: string, v: unknown) => void }) {
  const engine = str(config, "engine", "polars");
  const isDbt = engine === "dbt";
  const isPython = engine === "python";

  return (
    <>
      <Field label="Engine">
        <div className="grid grid-cols-2 gap-1.5">
          {ENGINES.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => set("engine", option.id)}
              className={cn(
                "rounded-lg border px-2 py-1.5 text-left text-xs transition",
                option.id === engine
                  ? "border-primary/60 bg-primary/10 text-foreground"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              <span className="flex items-center gap-1 font-medium">
                {option.label}
                {!option.ready ? (
                  <span className="text-xs uppercase text-warning">extra setup</span>
                ) : null}
              </span>
              <span className="block text-xs leading-tight text-muted-foreground">
                {option.hint}
              </span>
            </button>
          ))}
        </div>
      </Field>

      <Field label="Dataset key">
        <input
          value={str(config, "dataset_key")}
          onChange={(event) => set("dataset_key", event.target.value || undefined)}
          placeholder="retail_orders"
          className={inputClass}
        />
      </Field>

      <Field label="Target layer" hint="Bronze → Silver types and cleans; Silver → Gold aggregates.">
        <select
          value={str(config, "target_layer", "silver")}
          onChange={(event) => set("target_layer", event.target.value)}
          className={inputClass}
        >
          <option value="silver">Silver (from Bronze)</option>
          <option value="gold">Gold (from Silver)</option>
        </select>
      </Field>

      {isDbt ? (
        <>
          <Field label="dbt project directory">
            <input
              value={str(config, "project_dir")}
              onChange={(event) => set("project_dir", event.target.value || undefined)}
              placeholder="/srv/dbt/orion"
              className={inputClass}
            />
          </Field>
          <Field label="Model to run (--select)">
            <input
              value={str(config, "select")}
              onChange={(event) => set("select", event.target.value || undefined)}
              placeholder="fct_customer_360"
              className={inputClass}
            />
          </Field>
          <p className="flex gap-2 rounded-lg border border-warning/40 bg-warning/5 p-2 text-xs leading-relaxed text-muted-foreground">
            <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-warning" />
            dbt reads and writes warehouse tables itself, so it needs{" "}
            <code className="font-mono">dbt-core</code> and{" "}
            <code className="font-mono">dbt-clickhouse</code> installed on the worker and a
            reachable warehouse. The other three engines need neither.
          </p>
        </>
      ) : (
        <Field
          label={isPython ? "Python" : "SQL"}
          hint={
            isPython
              ? "The incoming rows are `records`; assign the result to `output`."
              : "The batch is exposed as a table called `input`."
          }
        >
          <textarea
            rows={9}
            value={str(config, isPython ? "code" : "sql")}
            onChange={(event) =>
              set(isPython ? "code" : "sql", event.target.value || undefined)
            }
            placeholder={
              isPython
                ? "output = [r for r in records if r['Quantity']]"
                : "SELECT City, SUM(Total) AS revenue\nFROM input\nGROUP BY City"
            }
            className={areaClass}
          />
        </Field>
      )}
    </>
  );
}

function QualityForm({
  config,
  set,
  dataSources,
}: {
  config: Config;
  set: (key: string, value: unknown) => void;
  dataSources: DataSource[];
}) {
  return (
    <>
      <Field label="Data source to check">
        <select
          value={str(config, "source_id")}
          onChange={(event) => set("source_id", event.target.value || undefined)}
          className={inputClass}
        >
          <option value="">Select a source…</option>
          {dataSources.map((source) => (
            <option key={source.id} value={source.id}>
              {source.name}
            </option>
          ))}
        </select>
      </Field>

      <Field label="Chunk size">
        <input
          type="number"
          min={1}
          value={num(config, "chunk_size", 1000)}
          onChange={(event) => set("chunk_size", Number(event.target.value))}
          className={inputClass}
        />
      </Field>

      <p className="rounded-lg border border-border p-2 text-xs leading-relaxed text-muted-foreground">
        The rules themselves (not-null, unique, accepted values, custom SQL) are attached to this
        node through the quality-rules API. A rule with a FAIL policy stops the run and blocks
        every node downstream.
      </p>
    </>
  );
}

function WarehouseForm({ config, set }: { config: Config; set: (k: string, v: unknown) => void }) {
  return (
    <>
      <Field label="Dataset key" hint="Reads this dataset's Gold table.">
        <input
          value={str(config, "dataset_key")}
          onChange={(event) => set("dataset_key", event.target.value || undefined)}
          placeholder="retail_orders"
          className={inputClass}
        />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Database">
          <input
            value={str(config, "database", "orion")}
            onChange={(event) => set("database", event.target.value || undefined)}
            className={inputClass}
          />
        </Field>
        <Field label="Schema">
          <input
            value={str(config, "schema", "gold")}
            onChange={(event) => set("schema", event.target.value || undefined)}
            className={inputClass}
          />
        </Field>
      </div>
      <Field label="Table" hint="Defaults to the dataset key.">
        <input
          value={str(config, "table")}
          onChange={(event) => set("table", event.target.value || undefined)}
          placeholder={str(config, "dataset_key", "table name")}
          className={inputClass}
        />
      </Field>
    </>
  );
}

/* ── the drawer ──────────────────────────────────────────────────────── */

export function NodeInspector({
  node,
  config: initialConfig,
  dataSources,
  saving,
  onSave,
  onClose,
}: {
  node: CanvasNode;
  config: Config;
  dataSources: DataSource[];
  saving: boolean;
  onSave: (config: Config) => void;
  onClose: () => void;
}) {
  const [config, setConfig] = useState<Config>(() => ({ ...initialConfig }));
  const [rawOpen, setRawOpen] = useState(false);
  const [rawText, setRawText] = useState("");
  const [rawError, setRawError] = useState<string | null>(null);

  const nodeType: NodeType = nodeTypeForCategory(node.category);
  const tone = categoryMeta[node.category].tone;
  const Icon = node.icon;

  /** `ui` is the canvas's own block; never show it in the editor. */
  const visibleConfig = useMemo(() => {
    const { ui: _ui, ...rest } = config;
    return rest;
  }, [config]);

  function set(key: string, value: unknown) {
    setConfig((current) => {
      const next = { ...current };
      if (value === undefined || value === "") delete next[key];
      else next[key] = value;
      return next;
    });
  }

  function openRaw() {
    setRawText(JSON.stringify(visibleConfig, null, 2));
    setRawError(null);
    setRawOpen(true);
  }

  function applyRaw() {
    try {
      const parsed = JSON.parse(rawText);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new Error("Configuration must be a JSON object");
      }
      // Keep the canvas block, replace everything else.
      setConfig({ ...(config.ui ? { ui: config.ui } : {}), ...parsed });
      setRawOpen(false);
      setRawError(null);
    } catch (error) {
      setRawError(error instanceof Error ? error.message : "Invalid JSON");
    }
  }

  return (
    <aside className="neon-panel flex w-[380px] flex-col overflow-hidden rounded-2xl">
      <header className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2.5">
        <span
          className="grid h-7 w-7 shrink-0 place-items-center rounded-lg"
          style={{ backgroundColor: `${tone}1f`, color: tone }}
        >
          <Icon className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-foreground">
            {node.label}
          </span>
          <span className="block truncate text-xs uppercase tracking-wider text-muted-foreground">
            {nodeType.replace("_", " ")} · {node.id}
          </span>
        </span>
        <button
          type="button"
          onClick={openRaw}
          title="Edit raw JSON"
          className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground transition hover:bg-foreground/[0.08] hover:text-foreground"
        >
          <Code2 className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close inspector"
          className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground transition hover:bg-foreground/[0.08] hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3">
        {rawOpen ? (
          <>
            <Field label="Raw configuration" hint="Exactly what the executor receives.">
              <textarea
                rows={16}
                value={rawText}
                onChange={(event) => setRawText(event.target.value)}
                className={areaClass}
              />
            </Field>
            {rawError ? (
              <p className="rounded-lg border border-destructive/50 bg-destructive/10 p-2 text-xs text-destructive">
                {rawError}
              </p>
            ) : null}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={applyRaw}
                className="orion-glass-control h-8 flex-1 rounded-lg text-xs text-foreground"
              >
                Apply
              </button>
              <button
                type="button"
                onClick={() => setRawOpen(false)}
                className="orion-glass-control h-8 flex-1 rounded-lg text-xs text-muted-foreground"
              >
                Cancel
              </button>
            </div>
          </>
        ) : (
          <>
            {nodeType === "SOURCE" ? (
              <SourceForm config={config} set={set} dataSources={dataSources} />
            ) : null}
            {nodeType === "TRANSFORM" ? <TransformForm config={config} set={set} /> : null}
            {nodeType === "QUALITY_CHECK" ? (
              <QualityForm config={config} set={set} dataSources={dataSources} />
            ) : null}
            {nodeType === "WAREHOUSE_LOAD" ? <WarehouseForm config={config} set={set} /> : null}
            {nodeType === "CUSTOM" ? (
              <p className="rounded-lg border border-border p-2 text-xs leading-relaxed text-muted-foreground">
                A custom node runs as a no-op today — the executor has no handler for it. Use the
                JSON editor to prepare its configuration, or pick a different node type.
              </p>
            ) : null}
          </>
        )}
      </div>

      <footer className="flex shrink-0 gap-2 border-t border-border p-3">
        <button
          type="button"
          onClick={onClose}
          className="orion-glass-control h-9 flex-1 rounded-lg text-sm text-muted-foreground"
        >
          Close
        </button>
        <button
          type="button"
          disabled={saving || rawOpen}
          onClick={() => onSave(config)}
          className="orion-add-widget flex h-9 flex-[1.4] items-center justify-center gap-2 rounded-lg text-sm font-semibold disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
          Save configuration
        </button>
      </footer>
    </aside>
  );
}
