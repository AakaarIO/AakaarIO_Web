"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { MessageSquare, Sparkles, Square, X } from "lucide-react";

import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";
import { cancelPlan, runStep } from "../api";
import { useNovaRun } from "../run-store";
import { PlanSteps } from "./plan-steps";

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const calm = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Find the card a step made, bring it into view and outline it for a moment. */
async function spotlight(ref: string | null | undefined) {
  if (!ref) return;
  for (let waited = 0; waited < 3500; waited += 150) {
    // The same card can be in more than one view (week grid, day list): take the one on screen.
    const card = [...document.querySelectorAll<HTMLElement>(`[data-nova-id="${CSS.escape(ref)}"]`)].find((el) => el.getClientRects().length > 0);
    if (card) {
      card.scrollIntoView({ block: "center", behavior: calm() ? "auto" : "smooth" });
      card.classList.add("nova-spotlight");
      setTimeout(() => card.classList.remove("nova-spotlight"), 2400);
      return;
    }
    await pause(150);
  }
}

/** Carries out the plan the person pressed Run on, one step at a time: opens the
 *  page the step belongs to, runs it on the server, then opens what it made. Lives
 *  in the dashboard shell, so it keeps going from page to page. */
export function NovaRunner() {
  const router = useRouter();
  const client = useQueryClient();
  const run = useNovaRun((s) => s.run);
  const going = useRef<string | null>(null);

  useEffect(() => {
    if (!run || run.state !== "running" || going.current === run.message) return;
    const message = run.message;
    going.current = message;
    const { patch, setStep } = useNovaRun.getState();
    void (async () => {
      const slow = !calm();
      for (let i = 0; i < run.steps.length; i++) {
        const now = useNovaRun.getState().run;
        if (!now || now.message !== message) return; // closed
        if (now.steps[i].state !== "waiting") continue;
        if (now.stopping) {
          try {
            const plan = await cancelPlan(message);
            patch({ steps: plan.steps, state: plan.state, current: null });
          } catch {
            patch({ state: "stopped", current: null });
          }
          going.current = null;
          return;
        }
        patch({ current: i });
        setStep(i, { state: "running" });
        router.push(now.steps[i].page);
        if (slow) await pause(900); // let the page open before the change lands on it
        try {
          const done = await runStep(message, i);
          setStep(i, done.step);
          patch({ state: done.state });
          await client.invalidateQueries(); // the new card shows on the page
          if (done.step.state === "failed") break;
          if (done.step.href) {
            router.push(done.step.href);
            await spotlight(done.step.ref);
            if (slow) await pause(1100);
          }
        } catch (problem) {
          setStep(i, { state: "failed", note: friendlyError(problem) });
          patch({ state: "failed" });
          break;
        }
      }
      patch({ current: null });
      going.current = null;
    })();
  }, [run, router, client]);

  if (!run) return null;
  const done = run.steps.filter((s) => s.state === "done").length;
  const working = run.state === "running";
  const heading = working ? (run.stopping ? "Stopping after this step" : "Nova is working") : run.state === "done" ? "All done" : run.state === "failed" ? "Nova couldn't finish" : "Stopped";
  const chat = run.chat ? `/ai?chat=${run.chat}` : "/ai";

  return (
    <section
      aria-label="Nova carrying out a plan"
      aria-live="polite"
      className="orion-solid fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom))] left-3 z-50 flex max-h-[min(70dvh,560px)] w-[380px] max-w-[calc(100vw-1.5rem)] flex-col rounded-2xl border border-primary/25 shadow-floating sm:left-5"
    >
      <header className="flex items-center gap-3 border-b border-border px-4 py-3">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary/10"><Sparkles className={cn("h-4 w-4 text-primary", working && "animate-pulse motion-reduce:animate-none")} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold text-foreground">{heading}</h2>
          <p className="text-xs text-muted-foreground">{done} of {run.steps.length} steps done</p>
        </div>
        {working ? (
          <button type="button" onClick={() => useNovaRun.getState().stop()} disabled={run.stopping} className="orion-glass-control inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs text-foreground disabled:opacity-60">
            <Square className="h-3 w-3 fill-current" aria-hidden="true" />Stop
          </button>
        ) : (
          <button type="button" onClick={() => useNovaRun.getState().close()} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
        )}
      </header>
      <div className="h-1 bg-foreground/[0.06]" aria-hidden="true">
        <div className="h-full bg-primary transition-[width] duration-500" style={{ width: `${(done / Math.max(1, run.steps.length)) * 100}%` }} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        <PlanSteps steps={run.steps} compact />
      </div>
      <footer className="flex items-center justify-between gap-2 border-t border-border px-4 py-2.5">
        <p className="text-xs text-muted-foreground">{working ? "Each step runs with your access." : "You can check every change on its page."}</p>
        <Link href={chat} className="inline-flex shrink-0 items-center gap-1.5 text-xs font-medium text-primary underline-offset-2 hover:underline"><MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />Back to chat</Link>
      </footer>
    </section>
  );
}
