"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Loader2, MoveRight, Pencil, Plus, Sparkles, Square, Trash2, X } from "lucide-react";

import { friendlyError } from "@/shared/lib/friendly-error";
import { stream } from "@/features/nova/api";
import { cn } from "@/shared/lib/utils";
import type { Automation, AutomationEdge, AutomationNode } from "../types";

type Change = "added" | "changed" | "moved" | "removed" | "named";

type BuildEvent = {
  // building a new one: a step at a time
  node?: AutomationNode;
  edge?: AutomationEdge;
  name?: string;
  description?: string;
  // improving: what was done to which step, and the whole flow after it
  did?: Change;
  id?: string;
  title?: string;
  nodes?: AutomationNode[];
  edges?: AutomationEdge[];
  done?: boolean;
  changed?: boolean;
  note?: string;
  error?: string;
};

export type NovaTurn = {
  asked: string;
  improving: boolean;
  did: { id: string; title: string; did: Change }[];
  state: "working" | "done" | "stopped" | "failed";
  note: string;
};

export type NovaFlow = { nodes: AutomationNode[]; edges: AutomationEdge[]; id?: string; name?: string; description?: string };

const IDEAS = [
  "When a lead with a score over 70 arrives, create a task to call them today",
  "If a new lead is still untouched after two days, remind its owner",
  "When a deal is won, create a kickoff task and book a meeting",
];
const IMPROVEMENTS = [
  "Wait one day before the last step",
  "Add a reminder task two days later",
  "Make the task high priority",
];
const PACE = 650; // ms between steps, so each one can be followed on the canvas
const MARK = {
  added: [Plus, "Added", "bg-success/10 text-success"],
  changed: [Pencil, "Changed", "bg-primary/10 text-primary"],
  moved: [MoveRight, "Moved", "bg-primary/10 text-primary"],
  removed: [Trash2, "Removed", "bg-destructive/10 text-destructive"],
  named: [Pencil, "Updated", "bg-primary/10 text-primary"],
} as const;

/**
 * Nova at work, docked on the canvas. The first request builds; each one after it
 * improves what's on the canvas, unless the person asks to start over. Changes are
 * drawn as they arrive, and the requests stay listed so the next can follow on.
 */
export function NovaBuildPanel({ current, turns, onTurns, initial = "", onStart, onStep, onFlow, onClose }: {
  current: Pick<Automation, "name" | "description" | "nodes" | "edges" | "status">;
  /** Kept by the builder: this panel goes away while a step is open. */
  turns: NovaTurn[];
  onTurns: (change: (turns: NovaTurn[]) => NovaTurn[]) => void;
  initial?: string;
  /** Called once before the first change, so that one Undo takes it all back. */
  onStart: (clear: boolean) => void;
  onStep: (node: AutomationNode, edge?: AutomationEdge, named?: { name: string; description: string }) => void;
  onFlow: (flow: NovaFlow) => void;
  onClose: () => void;
}) {
  const [asked, setAsked] = useState(turns.length ? "" : initial);
  const [fresh, setFresh] = useState(false);
  const control = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const begin = useRef<() => void>(() => undefined);
  const auto = initial.trim() && !turns.length;
  const autoStart = useRef(Boolean(auto));

  const building = turns.at(-1)?.state === "working";
  const improving = current.nodes.length > 0 && !fresh;
  const edit = (change: (turn: NovaTurn) => NovaTurn) =>
    onTurns((all) => all.map((turn, i) => (i === all.length - 1 ? change(turn) : turn)));
  const stop = () => {
    control.current?.abort();
    edit((turn) => (turn.state === "working" ? { ...turn, state: "stopped" } : turn));
  };
  const leave = useRef(stop);

  useEffect(() => {
    begin.current = () => void build();
    leave.current = stop;
  });
  useEffect(() => {
    // Asked for on Nova's page: start at once.
    const t = autoStart.current ? setTimeout(() => { autoStart.current = false; begin.current(); }, 400) : undefined;
    return () => {
      clearTimeout(t);
      if (control.current && !control.current.signal.aborted) leave.current();
    };
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [turns]);

  async function build() {
    const text = asked.trim();
    if (text.length < 5 || building) return;
    const abort = new AbortController();
    control.current = abort;
    const last = turns.map((turn) => turn.improving).lastIndexOf(false);
    const earlier = turns.slice(Math.max(last, 0)).filter((turn) => turn.state === "done").map((turn) => turn.asked).slice(-5);
    onTurns((all) => [...all, { asked: text, improving, did: [], state: "working", note: "" }]);
    setAsked("");
    const queue: BuildEvent[] = [];
    let open = true;
    const show = (async () => {
      let first = true;
      while (open || queue.length) {
        if (abort.signal.aborted) return;
        const event = queue.shift();
        if (!event) { await new Promise((r) => setTimeout(r, 60)); continue; }
        if (event.node || event.nodes) {
          if (first) { onStart(!improving); first = false; }
          let row: NovaTurn["did"][number];
          if (event.node) {
            const { node } = event;
            onStep(node, event.edge, event.name ? { name: event.name, description: event.description ?? "" } : undefined);
            row = { id: node.id, title: node.title, did: "added" };
          } else {
            onFlow({ nodes: event.nodes ?? [], edges: event.edges ?? [], id: event.id, name: event.name, description: event.description });
            row = { id: event.id ?? "", title: event.did === "named" ? "the name or description" : event.title ?? "", did: event.did ?? "changed" };
          }
          edit((turn) => {
            const before = turn.did.find((x) => x.id === row.id);
            // Added and then adjusted is still added.
            const kept = before?.did === "added" && row.did !== "removed" ? { ...row, did: before.did } : row;
            return { ...turn, did: [...turn.did.filter((x) => x.id !== row.id), kept] };
          });
          await new Promise((r) => setTimeout(r, PACE));
        }
        if (event.error) { edit((turn) => ({ ...turn, state: "failed", note: event.error ?? "" })); setAsked((now) => now || text); }
        if (event.done) { edit((turn) => ({ ...turn, state: "done", note: event.note ?? "" })); setFresh(false); }
      }
    })();
    try {
      const { name, description, nodes, edges } = current;
      await stream<BuildEvent>(
        "/api/v1/nova/build",
        improving ? { text, earlier, current: { name, description, nodes, edges } } : { text },
        (event) => queue.push(event),
        abort.signal,
      );
    } catch (problem) {
      queue.push({ error: friendlyError(problem) });
    }
    open = false;
    await show;
    // The connection ended without a last word.
    if (!abort.signal.aborted) edit((turn) => (turn.state === "working" ? { ...turn, state: "failed", note: "Nova stopped before it finished. Please try again." } : turn));
  }

  const ideas = improving ? IMPROVEMENTS : IDEAS;
  return (
    <section aria-label="Build with Nova" className="orion-solid absolute bottom-3 right-3 top-3 z-40 flex w-[340px] max-w-[calc(100%-1.5rem)] flex-col rounded-2xl shadow-floating">
      <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-3">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground"><Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />Build with Nova</h2>
        <button type="button" onClick={() => { if (building) stop(); onClose(); }} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/5 hover:text-foreground"><X className="h-4 w-4" /></button>
      </header>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-4" aria-live="polite" aria-busy={building}>
        {turns.length ? turns.map((turn, i) => {
          const latest = i === turns.length - 1;
          return (
            <div key={i}>
              <p className="rounded-xl bg-primary/10 px-3 py-2 text-sm text-foreground">{turn.asked}</p>
              <ol className="mt-3 space-y-2.5">
                {turn.did.map((step) => {
                  const [Icon, word, tone] = turn.improving ? MARK[step.did] : ([Check, "", "bg-success/10 text-success"] as const);
                  return <li key={step.id} className="flex items-start gap-2.5 text-sm text-foreground"><span className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-full", tone)}><Icon className="h-3 w-3" aria-hidden="true" /></span><span className="min-w-0">{word ? <span className="text-muted-foreground">{word} </span> : null}{step.title}</span></li>;
                })}
                {turn.state === "working" ? <li className="flex items-center gap-2.5 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 shrink-0 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />{turn.improving ? (turn.did.length ? "Checking the flow…" : "Reading the flow…") : turn.did.length ? "Adding the next step…" : "Working out the steps…"}</li> : null}
              </ol>
              {turn.note ? <p role={turn.state === "failed" ? "alert" : "status"} className={cn("mt-3 rounded-xl border px-3 py-2.5 text-sm text-foreground", turn.state === "failed" ? "border-amber-500/25 bg-amber-500/10" : "border-border bg-foreground/[0.03]")}>{turn.note}</p> : null}
              {turn.state === "stopped" ? <p className="mt-3 text-sm text-muted-foreground">Stopped.</p> : null}
              {latest && turn.state !== "working" && turn.did.length ? <p className="mt-3 text-sm text-muted-foreground">{turn.improving ? "Everything else is as it was. " : "It’s a draft. "}Ask for another change below, or press <b className="font-semibold text-foreground">Test</b>, then <b className="font-semibold text-foreground">Activate</b>. Undo takes {turn.improving ? "this change" : "it"} back.</p> : null}
            </div>
          );
        }) : (
          <div className="space-y-2">
            <p className="text-sm text-muted-foreground">{improving ? "Say what to add or change. Nova reads the flow first and leaves the rest alone." : "Say what should start it and what should happen. You’ll see each step appear on the canvas."}</p>
            {ideas.map((idea) => <button key={idea} type="button" onClick={() => setAsked(idea)} className="orion-glass-control block w-full rounded-xl px-3 py-2.5 text-left text-sm text-foreground">{idea}</button>)}
          </div>
        )}
        <div ref={end} />
      </div>

      <form onSubmit={(e) => { e.preventDefault(); void build(); }} className="border-t border-border p-3">
        {current.nodes.length && !building ? (
          <div role="group" aria-label="What Nova should do" className="mb-2 grid grid-cols-2 gap-1 rounded-lg bg-foreground/[0.04] p-1">
            {([[false, "Improve this one"], [true, "Start over"]] as const).map(([value, label]) => (
              <button key={label} type="button" aria-pressed={fresh === value} onClick={() => setFresh(value)} className={cn("h-7 rounded-md text-xs", fresh === value ? "bg-primary/15 font-semibold text-primary" : "text-muted-foreground hover:text-foreground")}>{label}</button>
            ))}
          </div>
        ) : null}
        <textarea
          value={asked}
          onChange={(e) => setAsked(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void build(); } }}
          disabled={building}
          rows={3}
          maxLength={2000}
          aria-label={improving ? "What should change?" : "What should it do?"}
          placeholder={improving ? "Also email the lead, then wait two days…" : "When a lead arrives from the website…"}
          className="orion-glass-control w-full resize-none rounded-xl p-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/50"
        />
        {!building && current.nodes.length && (fresh || current.status === "Active") ? <p className="mt-1.5 text-xs text-muted-foreground">{fresh ? "This replaces what’s on the canvas. Undo brings it back." : "It’s on now. A change turns it off until you activate it again."}</p> : null}
        <div className="mt-2 flex justify-end gap-2">
          {building ? <button type="button" onClick={stop} className="orion-glass-control inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs text-foreground"><Square className="h-3 w-3 fill-current" aria-hidden="true" />Stop</button>
            : <button type="submit" disabled={asked.trim().length < 5} className="orion-add-widget inline-flex h-9 items-center gap-2 rounded-lg px-4 text-xs font-semibold disabled:opacity-50"><Sparkles className="h-3.5 w-3.5" aria-hidden="true" />{improving ? "Improve it" : "Build it"}</button>}
        </div>
      </form>
    </section>
  );
}
