"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { ArrowUpRight, Bot, Send, Sparkles, Square, SquarePen, TriangleAlert, X } from "lucide-react";

import { useCan } from "@/features/access/api";
import { useNova } from "@/features/nova/api";
import { Answer } from "@/features/nova/components/answer";
import { AskCard } from "@/features/nova/components/ask-card";
import { PlanCard } from "@/features/nova/components/plan-card";
import { SourceGraph } from "@/features/nova/components/source-graph";
import { useNovaRun } from "@/features/nova/run-store";
import { novaSources, playbooks } from "@/features/nova/sources";
import { useNovaChat } from "@/features/nova/use-chat";
import { cn } from "@/shared/lib/utils";

/** Questions about the page someone is on. Nova can answer each from ORION's data. */
const pageContext: Record<string, { label: string; prompts: string[] }> = {
  "/leads": { label: "Leads", prompts: ["Which leads should I call first?", "How many new leads are there, and from where?"] },
  "/deals": { label: "Deals", prompts: ["Which open deals have gone quiet?", "Summarise the pipeline by stage"] },
  "/contacts": { label: "Contacts", prompts: ["Which contacts have no company?", "Find contacts by company"] },
  "/tasks": { label: "Tasks", prompts: ["What is late, and who has it?", "What is due this week?"] },
  "/calendar": { label: "Calendar", prompts: ["What meetings are there this week?", "What is on tomorrow?"] },
  "/sessions": { label: "Sessions", prompts: ["Which sessions are at risk?", "What is late in the running sessions?"] },
  "/team": { label: "Team", prompts: ["Who has the most open work?", "Who has room for more work?"] },
};
const fallback = { label: "your workspace", prompts: ["What needs my attention today?", "What is late, and who has it?"] };
/** Building an automation happens in the builder, with Nova beside it. */
const wantsAutomation = (text: string) => /\b(automat\w*|workflow)\b/i.test(text) && /\b(build|create|make|set ?up|add|design)\b/i.test(text);

/** True while a record panel or dialog (other than Nova's own) is open, so the
 *  floating button never sits on top of its buttons (QA ORN-32). */
function useOverlayOpen(own: React.RefObject<HTMLElement | null>) {
  const [covered, setCovered] = useState(false);
  useEffect(() => {
    let frame = 0;
    const check = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const open = [...document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"], aside[aria-label$=" details"]')]
          .some((el) => !own.current?.contains(el) && el.getClientRects().length > 0);
        setCovered(open);
      });
    };
    check();
    const watcher = new MutationObserver(check);
    watcher.observe(document.body, { childList: true, subtree: true });
    return () => { watcher.disconnect(); cancelAnimationFrame(frame); };
  }, [own]);
  return covered;
}

export function AssistantOrb() {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const can = useCan();
  const { data: nova } = useNova();
  const sources = nova ? novaSources(nova, can) : [];
  const connected = sources.filter((s) => s.state === "connected").length;
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const covered = useOverlayOpen(panelRef);
  const running = useNovaRun((s) => s.run?.state === "running");

  const context = useMemo(() => {
    const key = Object.keys(pageContext).find((route) => pathname === route || pathname.startsWith(`${route}/`));
    return key ? pageContext[key] : fallback;
  }, [pathname]);

  // Cmd/Ctrl+J toggles the assistant. The command palette already owns K.
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "j") {
        event.preventDefault();
        setOpen((value) => !value);
      }
      if (event.key === "Escape") setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The assistant is an overlay, not a destination: clicking the page behind it
  // should dismiss it rather than trap the user.
  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!panelRef.current?.contains(event.target as Node)) setOpen(false);
    }
    window.addEventListener("pointerdown", onPointerDown);
    return () => window.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  // The conversation happens here, on the page they are on. It is the same one
  // Nova's own page shows, so it can be picked up in either place.
  const chat = useNovaChat(context.label);
  const { restore } = chat;
  const talking = chat.messages.length > 0;

  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    void restore();
  }, [open, restore]);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [chat.messages, chat.doing, chat.problem]);
  // A plan is being carried out: Nova opens each page, so get out of its way.
  useEffect(() => {
    if (!running) return;
    const t = setTimeout(() => setOpen(false), 0);
    return () => clearTimeout(t);
  }, [running]);

  function go(prompt?: string) {
    const text = (prompt ?? "").trim();
    if (!text) return;
    setInput("");
    if (wantsAutomation(text) && can("automations:write|automations:own")) {
      setOpen(false);
      router.push(`/automations/new?nova=${encodeURIComponent(text)}`);
      return;
    }
    void chat.send(text);
  }
  function fullPage() {
    setOpen(false);
    router.push(chat.chatId ? `/ai?chat=${chat.chatId}` : "/ai");
  }
  const left = nova?.limit == null ? null : Math.max(0, nova.limit - nova.used);
  const off = !nova?.ready || left === 0;

  // Nova is already there: its own page, and the automation builder (whose
  // corner this button would cover).
  if (pathname === "/ai" || /^\/automations\/(?!templates$)[^/]+$/.test(pathname)) return null;
  // Not set up on this server: no button that leads to an assistant that can't answer.
  if (nova && !nova.ready) return null;
  // a panel or dialog is open: stay out of the way of its buttons
  if (covered && !open) return null;

  return (
    <>
      {open ? (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Nova assistant"
          className={cn(
            "orion-solid fixed bottom-[calc(6rem+env(safe-area-inset-bottom)+var(--keyboard-inset))] right-5 z-50 flex max-h-[calc(100dvh-8rem-var(--keyboard-inset))] max-w-[calc(100vw-2.5rem)] flex-col gap-3 rounded-3xl p-4 shadow-floating",
            talking ? "h-[640px] w-[440px]" : "w-[360px] overflow-y-auto",
          )}
        >
          <header className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground"><Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />Nova</p>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">{!nova ? "Connecting…" : !nova.ready ? "Not set up on this server yet" : `${connected} connected · looking at ${context.label}`}</p>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {talking ? <button type="button" onClick={chat.fresh} aria-label="New chat" title="New chat" className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground transition hover:bg-foreground/[0.08] hover:text-foreground"><SquarePen className="h-4 w-4" /></button> : null}
              <button type="button" onClick={() => setOpen(false)} aria-label="Close assistant" className="grid h-9 w-9 place-items-center rounded-lg text-muted-foreground transition hover:bg-foreground/[0.08] hover:text-foreground"><X className="h-4 w-4" /></button>
            </div>
          </header>

          {talking ? (
            <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-1" aria-live="polite" aria-busy={chat.busy}>
              {chat.messages.map((m, at) => m.role === "user"
                ? <p key={m.id} className="max-w-[88%] self-end whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-primary/20 px-3 py-2 text-sm text-foreground">{m.text}</p>
                : m.text ? (
                  <div key={m.id} className="flex gap-2">
                    <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"><Bot className="h-3 w-3" aria-hidden="true" /></span>
                    <div className="min-w-0 flex-1 space-y-2.5 rounded-2xl rounded-tl-md bg-foreground/[0.04] px-3 py-2.5">
                      <Answer text={m.text} />
                      {m.asked?.length ? (at === chat.messages.length - 1
                        ? <AskCard questions={m.asked} choices={m.choices ?? []} disabled={chat.busy || off} onSend={(reply) => void chat.send(reply)} />
                        : <ol className="list-decimal space-y-1 pl-5 text-sm text-foreground/90 marker:text-muted-foreground">{m.asked.map((q) => <li key={q}>{q}</li>)}</ol>) : null}
                      {m.plan ? <PlanCard plan={m.plan} message={m.id} chat={chat.chatId} /> : null}
                    </div>
                  </div>
                ) : null)}
              {chat.doing && chat.doing !== "Writing" ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-primary/10"><Sparkles className="h-3 w-3 animate-pulse text-primary motion-reduce:animate-none" aria-hidden="true" /></span>{chat.doing}…</p> : null}
              {chat.problem ? (
                <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-sm text-foreground">
                  <TriangleAlert className="h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" /><span className="min-w-0 flex-1">{chat.problem.text}</span>
                  <button type="button" className="text-xs font-medium text-primary" onClick={() => void chat.send(chat.problem!.question)}>Ask again</button>
                </div>
              ) : null}
              <div ref={end} />
            </div>
          ) : null}

          {nova && !talking ? (
            <SourceGraph compact sources={sources} selected="" busy={false}
              stats={[{ value: connected, label: "Connected" }, { value: nova.repositories.length, label: nova.repositories.length === 1 ? "Repository" : "Repositories" }, { value: nova.limit === null ? nova.used : Math.max(0, nova.limit - nova.used).toLocaleString("en-IN"), label: nova.limit === null ? "Asked" : "Left" }]}
              onAsk={() => go(playbooks[0].ask)}
              onSelect={(id) => { const s = sources.find((x) => x.id === id); go(s?.ask); }} />
          ) : null}

          {talking ? null : <div className="flex flex-col gap-1.5">
            {context.prompts.map((prompt) => (
              <button key={prompt} type="button" onClick={() => go(prompt)} className="flex min-h-10 items-center gap-2 rounded-xl border border-border bg-foreground/[0.03] px-3 py-2 text-left text-sm text-foreground/90 transition hover:border-primary/40"><Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />{prompt}</button>
            ))}
          </div>}

          <form onSubmit={(event) => { event.preventDefault(); if (input.trim() && !chat.busy) go(input.trim()); }} className="orion-glass-control flex items-center gap-2 rounded-xl px-3 py-2 transition">
            <input ref={inputRef} value={input} onChange={(event) => setInput(event.target.value)} maxLength={2000} aria-label="Ask Nova" placeholder={talking ? "Reply, or ask something else" : `Ask about ${context.label.toLowerCase()}, or tell Nova what to do`} className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground" />
            {chat.busy
              ? <button type="button" aria-label="Stop" onClick={chat.stop} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-foreground/10 text-foreground transition hover:bg-foreground/15"><Square className="h-3 w-3" /></button>
              : <button type="submit" aria-label="Send to Nova" disabled={!input.trim() || off} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground transition hover:brightness-110 disabled:opacity-40"><Send className="h-3.5 w-3.5" /></button>}
          </form>

          <button type="button" onClick={fullPage} className="flex shrink-0 items-center justify-center gap-1.5 border-t border-border pt-3 text-xs text-primary transition hover:text-primary/80">{talking ? "Open this in the full assistant" : "Open full assistant"}<ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" /></button>
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-label={open ? "Close Nova assistant" : "Open Nova assistant"}
        aria-expanded={open}
        title="Nova assistant (Ctrl+J)"
        className={cn(
          "fixed bottom-[calc(1.25rem+env(safe-area-inset-bottom)+var(--keyboard-inset))] right-5 z-50 grid h-14 w-14 place-items-center rounded-full border border-primary/40 bg-background/80 shadow-floating backdrop-blur-xl transition hover:scale-105 active:scale-95",
          open && "ring-2 ring-primary/60",
        )}
      >
        <span className="absolute inset-0 rounded-full bg-primary/15 blur-md" />
        <Sparkles className="relative h-6 w-6 text-primary" />
      </button>
    </>
  );
}
