"use client";

import { useState } from "react";
import { Sparkles, Workflow } from "lucide-react";
import { toast } from "sonner";

import { friendlyError } from "@/shared/lib/friendly-error";
import { cancelPlan, type Plan } from "../api";
import { useNovaRun } from "../run-store";
import { PlanSteps } from "./plan-steps";

const quiet = "orion-glass-control inline-flex min-h-9 items-center gap-2 rounded-lg px-3 text-xs text-foreground disabled:opacity-60";

const ENDED: Partial<Record<Plan["state"], string>> = {
  done: "Done. Every step ran.",
  failed: "Stopped at a step that couldn't be done. The steps before it stayed done.",
  cancelled: "Cancelled. Nothing was changed.",
  stopped: "Stopped partway. The steps marked done stayed done.",
  replaced: "A newer plan below replaced this one.",
};

/** The changes Nova planned. Nothing happens until Run; then the runner opens each
 *  page and does the steps one by one. */
export function PlanCard({ plan, message, chat }: { plan: Plan; message: string; chat: string | null }) {
  const run = useNovaRun((s) => (s.run?.message === message ? s.run : null));
  const start = useNovaRun((s) => s.start);
  const busy = useNovaRun((s) => s.run?.state === "running");
  const [ended, setEnded] = useState<Plan | null>(null);
  const shown = run ?? ended ?? plan;
  const saved = message.startsWith("new-") ? null : message; // the id arrives when the answer is saved
  async function cancel() {
    if (!saved) return;
    try {
      setEnded(await cancelPlan(saved));
    } catch (problem) {
      toast.error(friendlyError(problem));
    }
  }
  const n = shown.steps.length;
  return (
    <section aria-label="Nova's plan" className="rounded-xl border border-primary/25 bg-primary/[0.04] p-3.5">
      <p className="mb-2.5 flex items-center gap-2 text-sm font-semibold text-foreground"><Workflow className="h-4 w-4 text-primary" aria-hidden="true" />{n === 1 ? "1 step" : `${n} steps`} to run</p>
      <PlanSteps steps={shown.steps} />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {shown.state === "proposed" ? (
          <>
            <button type="button" disabled={!saved || busy} onClick={() => saved && start({ message: saved, chat, steps: shown.steps })} className="orion-add-widget inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-xs font-semibold disabled:opacity-60">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />Run {n === 1 ? "it" : `all ${n}`}
            </button>
            <button type="button" disabled={!saved} onClick={() => void cancel()} className={quiet}>Cancel</button>
            <p className="w-full text-xs text-muted-foreground">Nova opens each page and does the steps in order, with your access. You can stop it between steps.</p>
          </>
        ) : shown.state === "running" ? <p className="text-xs text-muted-foreground">Nova is doing this now. Follow along in the panel at the bottom.</p>
          : <p className="text-xs text-muted-foreground">{ENDED[shown.state]}</p>}
      </div>
    </section>
  );
}
