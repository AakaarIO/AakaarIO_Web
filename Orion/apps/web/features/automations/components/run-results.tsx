"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Ban, Check, ChevronDown, Clock3, FlaskConical, Loader2, X, Zap } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import type { AutomationRun, AutomationRunStatus, AutomationStepRun } from "../types";

const tone: Record<AutomationRunStatus, { icon: typeof Check; cls: string; said: string }> = {
  Success: { icon: Check, cls: "bg-success/10 text-success", said: "Done" },
  Running: { icon: Loader2, cls: "bg-primary/10 text-primary", said: "Running" },
  Waiting: { icon: Clock3, cls: "bg-warning/10 text-warning", said: "Waiting" },
  Failed: { icon: X, cls: "bg-destructive/10 text-destructive", said: "Failed" },
  Cancelled: { icon: Ban, cls: "bg-foreground/5 text-muted-foreground", said: "Didn’t run" },
};
const at = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function RunBadge({ status }: { status: AutomationRunStatus }) {
  const t = tone[status];
  return <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium", t.cls)}><t.icon className={cn("h-3 w-3", status === "Running" && "animate-spin motion-reduce:animate-none")} aria-hidden="true" />{t.said}</span>;
}

function Step({ step, last }: { step: AutomationStepRun; last: boolean }) {
  const t = tone[step.status];
  return (
    <li className="flex gap-3">
      <span className="flex flex-col items-center">
        <span className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-full", t.cls)}><t.icon className={cn("h-3.5 w-3.5", step.status === "Running" && "animate-spin motion-reduce:animate-none")} aria-label={t.said} /></span>
        {last ? null : <span className="my-1 w-px flex-1 bg-border" />}
      </span>
      <div className="min-w-0 flex-1 pb-4">
        <p className="text-xs text-muted-foreground">{step.nodeTitle}</p>
        <p className="break-words text-sm text-foreground">{step.message}{step.href ? <Link href={step.href} className="ml-2 inline-flex items-center gap-0.5 text-xs font-medium text-primary">Open<ArrowUpRight className="h-3 w-3" aria-hidden="true" /></Link> : null}</p>
        {step.output ? (
          <details className="mt-1.5 text-xs">
            <summary className="flex cursor-pointer list-none items-center gap-1 text-muted-foreground hover:text-foreground"><ChevronDown className="h-3 w-3" aria-hidden="true" />See the text</summary>
            <pre className="mt-1 max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-border bg-foreground/[0.03] p-2.5 font-sans text-xs text-foreground">{step.output}</pre>
          </details>
        ) : null}
      </div>
    </li>
  );
}

export function RunSteps({ run }: { run: AutomationRun }) {
  return (
    <div>
      {run.error && run.status === "Cancelled" ? <p role="status" className="mb-3 rounded-lg border border-border bg-foreground/[0.03] px-3 py-2 text-sm text-foreground">{run.error}.</p> : null}
      {run.resumesAt ? <p role="status" className="mb-3 rounded-lg border border-warning/25 bg-warning/10 px-3 py-2 text-sm text-foreground">Continues by itself {at(run.resumesAt)}.</p> : null}
      <ol>{run.steps.map((step, i) => <Step key={step.id ?? i} step={step} last={i === run.steps.length - 1} />)}</ol>
    </div>
  );
}

/** Every run on the left, what the chosen one did on the right. */
export function RunResults({ runs, active, waitingFor, onTest }: { runs: AutomationRun[]; active: boolean; waitingFor: string; onTest: () => void }) {
  const [picked, setPicked] = useState<string | null>(null);
  const run = runs.find((r) => r.id === picked) ?? runs[0];
  if (!run)
    return (
      <div className="orion-panel grid min-h-72 place-items-center p-6 text-center">
        <div className="max-w-sm">
          <Zap className="mx-auto h-7 w-7 text-primary" aria-hidden="true" />
          <h3 className="mt-3 text-sm font-semibold text-foreground">{active ? "It’s on, and waiting" : "No results yet"}</h3>
          <p className="mt-1 text-sm text-muted-foreground">{active ? `The first result shows here within seconds of this: ${waitingFor.toLowerCase()}.` : "Test it to see what each step would do. Once it’s active, every real run shows here."}</p>
          <button type="button" onClick={onTest} className="orion-glass-control mt-4 inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs text-foreground"><FlaskConical className="h-4 w-4" aria-hidden="true" />Test it</button>
        </div>
      </div>
    );
  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(260px,360px)_minmax(0,1fr)]">
      <ul className="orion-panel max-h-[70dvh] overflow-y-auto p-1.5" aria-label="Runs">
        {runs.map((r) => (
          <li key={r.id}>
            <button type="button" onClick={() => setPicked(r.id)} aria-current={r.id === run.id || undefined} className={cn("flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition", r.id === run.id ? "bg-primary/10" : "hover:bg-foreground/[0.04]")}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-foreground">{r.triggerRecord}</span>
                <span className="text-xs text-muted-foreground">{at(r.startedAt)}{r.mode === "test" ? " · Test" : ""}</span>
              </span>
              <RunBadge status={r.status} />
            </button>
          </li>
        ))}
      </ul>
      <section className="orion-panel p-4 sm:p-5" aria-label="What it did">
        <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0"><h3 className="truncate text-sm font-semibold text-foreground">{run.triggerRecord}</h3><p className="text-xs text-muted-foreground">{run.mode === "test" ? "Test: nothing was changed or sent" : at(run.startedAt)}</p></div>
          <RunBadge status={run.status} />
        </header>
        <RunSteps run={run} />
      </section>
    </div>
  );
}
