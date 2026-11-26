"use client";

/**
 * Transformations — every TRANSFORM step in the workspace's pipelines, served by
 * `/api/v1/transforms`. Edit a step's engine and code here; it runs in the
 * pipeline worker when its pipeline runs ("Run pipeline" triggers that run and
 * reports how it ended). User code never executes inside the API.
 */

import { SkeletonCard } from "@/shared/components/ui/skeleton";
import { useState } from "react";
import { AlertTriangle, ArrowLeftRight, CheckCircle2, Loader2, Play, Save, XCircle } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { cn } from "@/shared/lib/utils";
import { fetchTransforms, updateTransform, type TransformEngine, type TransformStep } from "../../api";
import { useBackendSession, useRunPipeline } from "../../hooks";
import { BeltPageFrame, StepPath } from "../belt-page-frame";
import { Centered } from "../shell";
import { dataBeltHref } from "@/features/data-belt/constants/sections";
import { friendlyError } from "@/shared/lib/friendly-error";

export const transformKeys = { list: ["data-belt", "transforms"] as const };

const ENGINE_TONE: Record<string, string> = {
  sql: "text-sky-300 border-sky-400/30 bg-sky-400/10",
  polars: "text-violet-300 border-violet-400/30 bg-violet-400/10",
  python: "text-amber-300 border-amber-400/30 bg-amber-400/10",
  dbt: "text-orange-300 border-orange-400/30 bg-orange-400/10",
};

const STARTER: Record<string, Record<string, string>> = {
  sql: { sql: "SELECT *\nFROM input\nWHERE amount > 0" },
  polars: { sql: "SELECT *\nFROM input\nWHERE amount > 0" },
  python: { code: "def transform(records):\n    return [r for r in records if r.get('amount', 0) > 0]\n" },
  dbt: { project_dir: "", select: "", target: "orion" },
};

export function EngineBadge({ engine }: { engine: string | null }) {
  return (
    <span className={cn("rounded-full border px-2 py-0.5 font-mono text-xs font-semibold uppercase", ENGINE_TONE[engine ?? ""] ?? "border-border text-muted-foreground")}>
      {engine ?? "not set"}
    </span>
  );
}

function RunButton({ pipelineId }: { pipelineId: string }) {
  const run = useRunPipeline(pipelineId);
  return (
    <button
      type="button"
      onClick={() =>
        run.mutate(undefined, {
          onSuccess: (r) => (r.state === "SUCCESS" ? toast.success("Pipeline run succeeded") : toast.error(`Pipeline run ${r.state.toLowerCase()}`, { description: r.error ?? undefined })),
          onError: (e: Error) => toast.error("Could not run the pipeline", { description: e.message }),
        })
      }
      disabled={run.isPending}
      className="flex h-8 items-center gap-1.5 rounded-lg border border-border px-2.5 text-xs text-foreground transition hover:bg-foreground/[0.06] disabled:opacity-60"
    >
      {run.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
      {run.isPending ? "Running…" : "Run pipeline"}
    </button>
  );
}

/** One step: engine picker, code/fields, save. Used by Transformations and dbt. */
export function StepEditor({ step, engines, lockEngine }: { step: TransformStep; engines: Record<string, TransformEngine>; lockEngine?: boolean }) {
  const client = useQueryClient();
  const [engine, setEngine] = useState<string>(step.engine ?? "sql");
  const [values, setValues] = useState<Record<string, string>>(() => {
    const base = STARTER[step.engine ?? "sql"] ?? {};
    return { ...base, ...Object.fromEntries(Object.entries(step.config).filter(([k]) => k !== "engine").map(([k, v]) => [k, String(v ?? "")])) };
  });
  const spec = engines[engine];
  const fields = spec ? [...spec.required, ...(spec.optional ?? [])] : [];
  const dirty = engine !== step.engine || fields.some((f) => (values[f] ?? "") !== String(step.config[f] ?? ""));
  const save = useMutation({
    mutationFn: () => updateTransform(step.node_id, { engine, ...Object.fromEntries(fields.map((f) => [f, values[f] ?? ""])) }),
    onSuccess: () => {
      toast.success(`Saved ${step.key}`);
      void client.invalidateQueries({ queryKey: transformKeys.list });
      void client.invalidateQueries({ queryKey: ["data-belt", "dbt"] });
    },
    onError: (e: Error) => toast.error(`Could not save ${step.key}`, { description: e.message }),
  });

  return (
    <form
      className="flex flex-col gap-2.5 px-4 py-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty && !save.isPending) save.mutate();
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm font-semibold text-foreground">{step.key}</span>
        {lockEngine ? (
          <EngineBadge engine={engine} />
        ) : (
          <select
            aria-label={`Engine for ${step.key}`}
            value={engine}
            onChange={(e) => {
              setEngine(e.target.value);
              setValues((v) => ({ ...STARTER[e.target.value], ...v }));
            }}
            className="h-7 rounded-md border border-border bg-background px-1.5 text-xs text-foreground"
          >
            {Object.entries(engines).map(([id, e]) => (
              <option key={id} value={id}>{e.label}</option>
            ))}
          </select>
        )}
        <span className="text-xs text-muted-foreground">{spec?.hint}</span>
      </div>
      {fields.map((f) =>
        f === "sql" || f === "code" ? (
          <textarea
            key={f}
            aria-label={`${f} for ${step.key}`}
            value={values[f] ?? ""}
            onChange={(e) => setValues((v) => ({ ...v, [f]: e.target.value }))}
            spellCheck={false}
            rows={Math.min(14, Math.max(4, (values[f] ?? "").split("\n").length + 1))}
            className="rounded-lg border border-border bg-background p-3 font-mono text-sm leading-relaxed text-foreground"
          />
        ) : (
          <label key={f} className="flex flex-col gap-1 text-xs text-muted-foreground">
            {f.replaceAll("_", " ")}{spec?.required.includes(f) ? " *" : " (optional)"}
            <input value={values[f] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [f]: e.target.value }))}
              placeholder={f === "project_dir" ? "/srv/dbt/my_project" : f === "select" ? "orders  ·  tag:daily  ·  +customers" : "orion"}
              className="h-9 rounded-lg border border-border bg-background px-2.5 font-mono text-sm text-foreground" />
          </label>
        ),
      )}
      <div className="flex items-center gap-2">
        <button type="submit" disabled={!dirty || save.isPending} className="orion-add-widget flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold disabled:opacity-40">
          {save.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Save
        </button>
        <RunButton pipelineId={step.pipeline_id} />
        {step.updated_at && <span className="ml-auto text-xs text-muted-foreground">Updated {new Date(step.updated_at).toLocaleString()}</span>}
      </div>
    </form>
  );
}

export function TransformsWorkspace() {
  const { ready } = useBackendSession();
  const list = useQuery({ queryKey: transformKeys.list, queryFn: fetchTransforms, enabled: ready });
  const items = list.data?.items ?? [];
  const byPipeline = items.reduce<Record<string, TransformStep[]>>((m, s) => ({ ...m, [s.pipeline_id]: [...(m[s.pipeline_id] ?? []), s] }), {});

  return (
    <BeltPageFrame title="Transformations" subtitle="Every transform step in your pipelines — SQL, Polars, Python or dbt. Edit it here; it runs in the pipeline worker when the pipeline runs.">
      {list.isError ? (
        <Centered icon={AlertTriangle} title="Could not load transformations" body={friendlyError(list.error)} />
      ) : list.isPending ? (
        <SkeletonCard className="min-h-[300px] flex-1" lines={6} />
      ) : items.length === 0 ? (
        <Centered icon={ArrowLeftRight} title="No transform steps yet" body="Add a Transform step to a pipeline on the Pipelines canvas; it will appear here to edit." action={{ label: "Open pipelines", href: dataBeltHref("pipelines") }} />
      ) : (
        <>
          <div className="flex flex-wrap gap-2 text-xs text-muted-foreground">
            {Object.entries(list.data!.engines).map(([id, e]) => (
              <span key={id} className="flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1">
                <EngineBadge engine={id} /> {items.filter((s) => s.engine === id).length} step{items.filter((s) => s.engine === id).length === 1 ? "" : "s"} · {e.label}
              </span>
            ))}
          </div>
          {Object.values(byPipeline).map((steps) => (
            <section key={steps[0].pipeline_id} className="orion-panel overflow-hidden">
              <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
                <StepPath pipeline={steps[0].pipeline_name} step={`${steps.length} transform step${steps.length === 1 ? "" : "s"}`} pipelineId={steps[0].pipeline_id} />
              </div>
              <div className="divide-y divide-border/60">
                {steps.map((s) => <StepEditor key={`${s.node_id}:${s.updated_at}`} step={s} engines={list.data!.engines} />)}
              </div>
            </section>
          ))}
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> Changes are validated on save (the SQL must read <code>input</code>; Python must define <code>transform(records)</code>).
            <XCircle className="ml-2 h-3.5 w-3.5 text-muted-foreground" /> Code never runs inside the API — only in the pipeline worker.
          </p>
        </>
      )}
    </BeltPageFrame>
  );
}
