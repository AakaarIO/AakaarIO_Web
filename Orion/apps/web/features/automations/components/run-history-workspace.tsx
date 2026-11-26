"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, Check, ChevronRight, Clock3, FlaskConical, Play, RefreshCw, StopCircle, X } from "lucide-react";
import { toast } from "sonner";
import { fetchAutomation, fetchRuns, runAutomation } from "../api";
import type { Automation, AutomationRun, AutomationRunStatus } from "../types";
import { cn } from "@/shared/lib/utils";
import { Skeleton, SkeletonCard, SkeletonTable } from "@/shared/components/ui/skeleton";

const runTone: Record<AutomationRunStatus, string> = {
  Success: "bg-success/10 text-success border-success/20",
  Running: "bg-primary/10 text-primary border-primary/20",
  Waiting: "bg-warning/10 text-warning border-warning/20",
  Failed: "bg-destructive/10 text-destructive border-destructive/20",
  Cancelled: "bg-muted text-muted-foreground border-border",
};

export function RunHistoryWorkspace({ automationId }: { automationId: string }) {
  const [automation, setAutomation] = useState<Automation | null>(null);
  const [runs, setRuns] = useState<AutomationRun[]>([]);
  const [selected, setSelected] = useState<AutomationRun | null>(null);
  const [loading, setLoading] = useState(true);
  const load = async () => {
    try { const [automationResult, runsResult] = await Promise.all([fetchAutomation(automationId), fetchRuns(automationId)]); setAutomation(automationResult.automation); setRuns(runsResult.runs); setSelected((current) => current ?? runsResult.runs[0] ?? null); }
    catch (error) { toast.error(error instanceof Error ? error.message : "Could not load run history"); }
    finally { setLoading(false); }
  };
  useEffect(() => {
    let active = true;
    void Promise.all([fetchAutomation(automationId), fetchRuns(automationId)])
      .then(([automationResult, runsResult]) => {
        if (!active) return;
        setAutomation(automationResult.automation);
        setRuns(runsResult.runs);
        setSelected(runsResult.runs[0] ?? null);
      })
      .catch((error) => { if (active) toast.error(error instanceof Error ? error.message : "Could not load run history"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [automationId]);
  const summary = useMemo(() => ({ success: runs.filter((run) => run.status === "Success").length, failed: runs.filter((run) => run.status === "Failed").length, average: runs.length ? Math.round(runs.reduce((sum, run) => sum + run.durationMs, 0) / runs.length) : 0 }), [runs]);
  const retry = async (mode: "test" | "live") => { try { const { run } = await runAutomation(automationId, mode); toast.success(`${mode === "test" ? "Test" : "Retry"} completed`); await load(); setSelected(run); } catch (error) { toast.error(error instanceof Error ? error.message : "Run failed"); } };
  if (loading) return <div className="space-y-4 pb-5" role="status" aria-label="Loading run history"><div className="flex items-start gap-3"><Skeleton className="h-9 w-9" /><div className="space-y-2"><Skeleton className="h-3 w-28" /><Skeleton className="h-6 w-56" /></div></div><div className="grid grid-cols-2 gap-3 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <SkeletonCard key={i} lines={1} />)}</div><div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_380px]"><div className="orion-panel px-4"><SkeletonTable rows={8} columns={5} /></div><SkeletonCard lines={8} /></div></div>;
  if (!automation) return null;
  return <div className="space-y-4 pb-5"><header className="flex flex-wrap items-end justify-between gap-3"><div className="flex items-start gap-3"><Link href={`/automations/${automation.id}`} className="grid h-9 w-9 place-items-center rounded-lg border border-border text-muted-foreground"><ArrowLeft className="h-4 w-4" /></Link><div><span className="text-xs uppercase tracking-[.16em] text-primary">Automation runs</span><h1 className="mt-1 text-xl font-semibold">{automation.name}</h1><p className="mt-1 text-xs text-muted-foreground">Monitor execution, inspect every step, and retry recoverable failures.</p></div></div><div className="flex gap-2"><button onClick={() => void retry("test")} className="orion-glass-control flex h-9 items-center gap-2 rounded-lg px-3 text-xs"><FlaskConical className="h-4 w-4" />Run test</button><button disabled={automation.status !== "Active"} onClick={() => void retry("live")} className="flex h-9 items-center gap-2 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-40"><Play className="h-4 w-4" />Run now</button></div></header>
    <section className="grid grid-cols-2 gap-3 md:grid-cols-4">{[["Total Runs", automation.totalRuns], ["Successful", summary.success], ["Failed", summary.failed], ["Average Duration", summary.average ? `${summary.average} ms` : "—"]].map(([label, value]) => <article key={label as string} className="orion-panel p-4"><span className="text-xs text-muted-foreground">{label}</span><b className="mt-2 block text-xl">{value}</b></article>)}</section>
    <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_380px]"><section className="orion-panel overflow-hidden"><div className="grid grid-cols-[1.2fr_1fr_.8fr_1.2fr_.7fr_30px] border-b border-border px-4 py-3 text-xs text-muted-foreground"><span>Run ID</span><span>Started</span><span>Duration</span><span>Trigger Record</span><span>Status</span><span /></div>{runs.length ? <div>{runs.map((run) => <button key={run.id} onClick={() => setSelected(run)} className={cn("grid w-full grid-cols-[1.2fr_1fr_.8fr_1.2fr_.7fr_30px] items-center border-b border-border/60 px-4 py-3 text-left text-xs hover:bg-foreground/[.025]", selected?.id === run.id && "bg-primary/[.035]")}><b className="truncate text-primary">{run.id}</b><span className="truncate text-muted-foreground">{new Date(run.startedAt).toLocaleString()}</span><span>{run.durationMs} ms</span><span className="truncate text-muted-foreground">{run.triggerRecord}</span><span className={cn("w-fit rounded-full border px-2 py-1 text-xs", runTone[run.status])}>{run.status}</span><ChevronRight className="h-4 w-4 text-muted-foreground" /></button>)}</div> : <div className="grid min-h-80 place-items-center text-center"><div><Clock3 className="mx-auto h-8 w-8 text-muted-foreground" /><h3 className="mt-3 text-sm font-semibold">No executions yet</h3><p className="mt-1 text-xs text-muted-foreground">Run a safe test to inspect this workflow end to end.</p><button onClick={() => void retry("test")} className="mt-4 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground">Run first test</button></div></div>}</section>
      <aside className="orion-panel min-h-[500px] p-4">{selected ? <><div className="flex items-start justify-between"><div><span className="text-xs uppercase tracking-[.15em] text-muted-foreground">Execution detail</span><h2 className="mt-1 text-sm font-semibold">{selected.id}</h2></div><span className={cn("rounded-full border px-2 py-1 text-xs", runTone[selected.status])}>{selected.status}</span></div><div className="mt-4 grid grid-cols-2 gap-2 rounded-xl border border-border p-3 text-xs"><span className="text-muted-foreground">Mode</span><b className="text-right capitalize">{selected.mode}</b><span className="text-muted-foreground">Record</span><b className="truncate text-right">{selected.triggerRecord}</b><span className="text-muted-foreground">Duration</span><b className="text-right">{selected.durationMs} ms</b></div><div className="mt-5 space-y-1">{selected.steps.map((step, index) => <div key={step.id} className="flex gap-3"><div className="flex flex-col items-center"><span className={cn("grid h-6 w-6 place-items-center rounded-full", step.status === "Failed" ? "bg-destructive/10 text-destructive" : step.status === "Waiting" ? "bg-warning/10 text-warning" : "bg-success/10 text-success")}>{step.status === "Failed" ? <X className="h-3.5 w-3.5" /> : step.status === "Waiting" ? <Clock3 className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}</span>{index < selected.steps.length - 1 ? <span className="h-9 w-px bg-border" /> : null}</div><div className="pb-3"><b className="block text-xs">{step.nodeTitle}</b><span className="text-xs leading-relaxed text-muted-foreground">{step.message}</span>{step.error ? <p className="mt-1 text-xs text-destructive">{step.error}</p> : null}</div></div>)}</div>{selected.status === "Failed" ? <div className="mt-4 rounded-xl border border-destructive/20 bg-destructive/5 p-3"><div className="flex gap-2"><AlertTriangle className="h-4 w-4 text-destructive" /><div><b className="text-xs">Automation failed</b><p className="mt-1 text-xs text-muted-foreground">{selected.error ?? "A workflow step could not be completed."}</p></div></div><div className="mt-3 grid grid-cols-2 gap-2"><button onClick={() => void retry("live")} className="flex items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 text-xs text-primary-foreground"><RefreshCw className="h-3.5 w-3.5" />Retry</button><button onClick={() => toast.info("Workflow stopped safely")} className="flex items-center justify-center gap-2 rounded-lg border border-border px-3 py-2 text-xs"><StopCircle className="h-3.5 w-3.5" />Stop</button></div></div> : null}</> : <div className="grid h-full place-items-center text-xs text-muted-foreground">Select a run to inspect its steps.</div>}</aside></div>
  </div>;
}
