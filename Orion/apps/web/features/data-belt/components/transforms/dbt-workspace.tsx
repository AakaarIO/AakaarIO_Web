"use client";

/**
 * dbt — whether dbt can run in this deployment (checked on the server, not
 * guessed) and every dbt transform step, served by `/api/v1/dbt`. A dbt step
 * runs `dbt run --select <select>` in its project directory inside the
 * pipeline worker when its pipeline runs.
 */

import { SkeletonCard } from "@/shared/components/ui/skeleton";
import { AlertTriangle, Braces, CheckCircle2, XCircle } from "lucide-react";
import { useQuery } from "@tanstack/react-query";

import { cn } from "@/shared/lib/utils";
import { fetchDbtStatus } from "../../api";
import { useBackendSession } from "../../hooks";
import { BeltPageFrame, StepPath } from "../belt-page-frame";
import { Centered } from "../shell";
import { StepEditor } from "./transforms-workspace";
import { dataBeltHref } from "@/features/data-belt/constants/sections";
import { friendlyError } from "@/shared/lib/friendly-error";

function Check({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return (
    <li className="flex items-start gap-2.5">
      {ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />}
      <span>
        <span className="block text-sm font-medium text-foreground">{label}</span>
        <span className="block text-xs text-muted-foreground">{detail}</span>
      </span>
    </li>
  );
}

export function DbtWorkspace() {
  const { ready } = useBackendSession();
  const status = useQuery({ queryKey: ["data-belt", "dbt"], queryFn: fetchDbtStatus, enabled: ready });
  const s = status.data;

  return (
    <BeltPageFrame title="dbt" subtitle="dbt models as pipeline steps. Each step runs `dbt run --select …` in its project, inside the pipeline worker, against the warehouse.">
      {status.isError ? (
        <Centered icon={AlertTriangle} title="Could not check dbt" body={friendlyError(status.error)} />
      ) : status.isPending || !s ? (
        <SkeletonCard className="min-h-[300px] flex-1" lines={6} />
      ) : (
        <>
          <section className="orion-panel grid gap-4 p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" aria-label="dbt setup">
            <div>
              <p className={cn("flex items-center gap-2 text-sm font-semibold", s.ready ? "text-emerald-300" : "text-amber-300")}>
                {s.ready ? <CheckCircle2 className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
                {s.ready ? "dbt is ready to run" : "dbt isn't available yet"}
              </p>
              <ul className="mt-3 flex flex-col gap-2.5">
                <Check ok={s.installed} label="dbt-core" detail={s.installed ? `Installed${s.version ? ` · ${s.version}` : ""}` : "Not installed"} />
                <Check ok={s.clickhouse_adapter} label="dbt-clickhouse adapter" detail={s.clickhouse_adapter ? "Installed — models build in the ClickHouse warehouse" : "Not installed"} />
              </ul>
            </div>
            <div className="rounded-lg border border-border bg-foreground/[0.02] p-3 text-xs text-muted-foreground">
              {s.ready ? (
                <p>dbt steps run when their pipeline runs. Add a Transform step with the dbt engine on the Pipelines canvas, then set its project and selection below.</p>
              ) : (
                <>
                  <p className="font-medium text-foreground">Not available yet</p>
                  <p className="mt-1">dbt steps can be set up now; they run once your developer turns dbt on for this server.</p>
                  <details className="mt-2">
                    <summary className="cursor-pointer text-foreground">Setup details for your developer</summary>
                    <p className="mt-1">Install it in the pipeline worker&apos;s environment:</p>
                    <code className="mt-1.5 block rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs text-foreground">{s.install_hint}</code>
                  </details>
                </>
              )}
            </div>
          </section>

          {s.steps.length === 0 ? (
            <Centered icon={Braces} title="No dbt steps yet" body="On the Pipelines canvas, add a Transform step and choose the dbt engine. It will appear here to configure." action={{ label: "Open pipelines", href: dataBeltHref("pipelines") }} />
          ) : (
            <section className="orion-panel overflow-hidden" aria-label="dbt steps">
              <div className="border-b border-border px-4 py-2.5 text-xs text-muted-foreground">{s.steps.length} dbt step{s.steps.length === 1 ? "" : "s"}</div>
              <div className="divide-y divide-border/60">
                {s.steps.map((step) => (
                  <div key={`${step.node_id}:${step.updated_at}`}>
                    <div className="px-4 pt-2.5"><StepPath pipeline={step.pipeline_name} step={step.key} pipelineId={step.pipeline_id} /></div>
                    <StepEditor step={step} engines={{ dbt: s.engine }} lockEngine />
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </BeltPageFrame>
  );
}
