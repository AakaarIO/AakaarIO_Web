"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowUpRight, Bot, CalendarDays, Check, CheckCircle2, ChevronDown, ExternalLink, History, ListTodo, Plug, Search, Send, Sparkles, Square, Trash2, TriangleAlert, User, Workflow, Zap } from "lucide-react";
import { toast } from "sonner";

import { ADMIN, useCan, useMe } from "@/features/access/api";
import { BrandLogo } from "@/shared/components/ui/brand-logo";
import { useConfirm } from "@/shared/components/ui/confirm-dialog";
import { friendlyError } from "@/shared/lib/friendly-error";
import { readScoped, writeScoped } from "@/shared/lib/session-scope";
import { cn } from "@/shared/lib/utils";
import { ask, cancelPlan, loadChat, useChats, useNova, useNovaMutations, type NovaMessage, type Plan, type Source, type TaskDraft } from "../api";
import { useNovaRun } from "../run-store";
import { novaSources, playbooks, type NovaSource } from "../sources";
import { Answer } from "./answer";
import { AskCard } from "./ask-card";
import { PlanSteps } from "./plan-steps";
import { SourceGraph } from "./source-graph";
import { NovaUsageCard } from "./usage-card";

/** The conversation this person had open, so it is still there after a visit to another page. */
const OPEN_CHAT = "nova:open-chat";
const quiet = "orion-glass-control inline-flex min-h-9 items-center gap-2 rounded-lg px-3 text-xs text-foreground disabled:opacity-60";
const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
const CREATED = "orion:nova-created"; // drafts already turned into tasks, so a reload doesn't offer them twice

const created = () => {
  try {
    return JSON.parse(localStorage.getItem(CREATED) ?? "[]") as string[];
  } catch {
    return [];
  }
};

/** A task Nova filled in. Nothing exists until someone presses Create. */
function Draft({ draft, id }: { draft: TaskDraft; id: string }) {
  const { createTask } = useNovaMutations();
  const [done, setDone] = useState(() => created().includes(id));
  function create() {
    createTask.mutate(draft, {
      onSuccess: () => {
        setDone(true);
        try {
          localStorage.setItem(CREATED, JSON.stringify([...created().slice(-200), id]));
        } catch {
          /* storage blocked: only the reload reminder is lost */
        }
        toast.success("Task created");
      },
      onError: (error) => toast.error(friendlyError(error)),
    });
  }
  return (
    <section aria-label={`Task draft: ${draft.title}`} className="rounded-xl border border-primary/25 bg-primary/[0.05] p-3.5">
      <p className="flex items-start gap-2 text-sm font-semibold text-foreground"><ListTodo className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />{draft.title}</p>
      {draft.description ? <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{draft.description}</p> : null}
      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-1"><User className="h-3.5 w-3.5" aria-hidden="true" />{draft.assignee ?? "Unassigned"}</span>
        <span className="flex items-center gap-1"><CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />{draft.due_date ? day(draft.due_date) : "No due date"}</span>
        <span className="capitalize">{draft.priority} priority</span>
        {draft.kind === "bug" ? <span>Bug</span> : null}
      </p>
      <div className="mt-3">
        {done ? <Link href="/tasks" className="inline-flex items-center gap-1.5 text-xs font-medium text-success"><Check className="h-3.5 w-3.5" aria-hidden="true" />Created. See it in Tasks</Link>
          : <button type="button" disabled={createTask.isPending} onClick={create} className="orion-add-widget inline-flex h-9 items-center rounded-lg px-4 text-xs font-semibold disabled:opacity-60">{createTask.isPending ? "Creating…" : "Create task"}</button>}
      </div>
    </section>
  );
}

const ENDED: Partial<Record<Plan["state"], string>> = {
  done: "Done. Every step ran.",
  failed: "Stopped at a step that couldn't be done. The steps before it stayed done.",
  cancelled: "Cancelled. Nothing was changed.",
  stopped: "Stopped partway. The steps marked done stayed done.",
  replaced: "A newer plan below replaced this one.",
};

/** The changes Nova planned. Nothing happens until Run; then the runner opens each
 *  page and does the steps one by one. */
function PlanCard({ plan, message, chat }: { plan: Plan; message: string; chat: string | null }) {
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

function Sources({ sources }: { sources: Source[] }) {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <span>From</span>
      {sources.map((s) => s.href.startsWith("/")
        ? <Link key={s.href} href={s.href} className="text-foreground/80 underline-offset-2 hover:underline">{s.label}</Link>
        : <a key={s.href} href={s.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-foreground/80 underline-offset-2 hover:underline">{s.label}<ExternalLink className="h-3 w-3" aria-hidden="true" /></a>)}
    </p>
  );
}

const card = "orion-panel rounded-2xl";
const chip = "rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground";
const stateText = { connected: "Connected", available: "Not connected", soon: "Not available yet" };
const stateTone = { connected: "border-success/20 bg-success/10 text-success", available: "border-border text-foreground", soon: "border-border text-muted-foreground" };
// "Build an automation that…" belongs on the canvas, where it can be watched.
const wantsAutomation = (text: string) => /\b(automat\w*|workflow)\b/i.test(text) && /\b(build|create|make|set ?up|add|design)\b/i.test(text);

function SourceTile({ source, size }: { source: NovaSource; size: string }) {
  return source.group === "orion"
    ? <span className={cn("grid shrink-0 place-items-center rounded-xl bg-primary/10 text-primary", size)}><source.icon className="h-5 w-5" aria-hidden="true" /></span>
    : <BrandLogo id={source.id} name={source.name} gradient={source.gradient} className={cn("rounded-xl", size, source.state === "soon" && "opacity-60")} imgSize={20} />;
}

export function NovaWorkspace() {
  const router = useRouter();
  const params = useSearchParams();
  const confirm = useConfirm();
  const level = useMe().data?.level ?? 1;
  const can = useCan();
  const [picked, setPicked] = useState("tasks");
  const [find, setFind] = useState("");
  const [group, setGroup] = useState<"all" | NovaSource["group"]>("all");
  const [historyOpen, setHistoryOpen] = useState(false);
  const { data: nova, isError, error, refetch } = useNova();
  const { data: chats } = useChats();
  const { refresh, remove } = useNovaMutations();
  const [chatId, setChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<NovaMessage[]>([]);
  const [doing, setDoing] = useState<string | null>(null); // null: not answering
  const [problem, setProblem] = useState<{ text: string; question: string } | null>(null);
  const [input, setInput] = useState("");
  const control = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  // Leaving the page does not stop an answer: it finishes and is saved, and is
  // there on the way back. Only Stop, a new chat or another conversation ends it.
  const waiting = useRef(0);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [messages, doing, problem]);

  const send = useCallback(async (question: string, chat: string | null) => {
    const text = question.trim();
    if (!text || control.current) return;
    if (wantsAutomation(text) && can("automations:write|automations:own")) {
      router.push(`/automations/new?nova=${encodeURIComponent(text)}`);
      return;
    }
    const abort = new AbortController();
    control.current = abort;
    const mine = `new-${Date.now()}`;
    setInput("");
    setProblem(null);
    setDoing("Thinking");
    setMessages((all) => [...all, { id: `${mine}-q`, role: "user", text }, { id: mine, role: "nova", text: "" }]);
    const change = (next: (m: NovaMessage) => NovaMessage) => setMessages((all) => all.map((m) => (m.id === mine ? next(m) : m)));
    const fail = (message: string) => {
      setProblem({ text: message, question: text });
      setMessages((all) => all.filter((m) => m.id !== mine || m.text)); // keep what was already written
    };
    try {
      await ask({ text, ...(chat ? { chat_id: chat } : {}) }, (event) => {
        if (abort.signal.aborted) return;
        if (event.chat_id) { setChatId(event.chat_id); writeScoped(OPEN_CHAT, event.chat_id); }
        if (event.doing?.length) setDoing(event.doing.join(", "));
        if (event.clear) { setDoing("Thinking"); change((m) => ({ ...m, text: "" })); }
        if (event.text) { setDoing("Writing"); change((m) => ({ ...m, text: m.text + event.text })); }
        if (event.done) change((m) => ({ ...m, id: event.id ?? m.id, sources: event.sources, drafts: event.drafts, plan: event.plan, asked: event.asked, choices: event.choices }));
        if (event.error) fail(event.error);
      }, abort.signal);
    } catch (problemFound) {
      fail(friendlyError(problemFound));
    }
    if (control.current === abort) { control.current = null; setDoing(null); }
    void refresh();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `can` only reads the latest permissions
  }, [refresh, router]);

  // Back from a plan Nova carried out: reopen that conversation.
  const reopen = params.get("chat");
  useEffect(() => {
    if (!reopen) return;
    const t = setTimeout(() => { router.replace("/ai"); void open(reopen); }, 0);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `open` is recreated each render; only the id matters
  }, [reopen, router]);

  // Back on this page with nothing else asked for: the conversation that was open.
  useEffect(() => {
    const saved = reopen || params.get("prompt") ? null : readScoped<string | null>(OPEN_CHAT, null);
    if (!saved) return;
    const t = setTimeout(() => void open(saved, true), 0);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the page opens
  }, []);

  // Asked from the dashboard or the round button on another page.
  const asked = params.get("prompt");
  useEffect(() => {
    if (!asked || !nova?.ready) return;
    const t = setTimeout(() => { router.replace("/ai"); void send(asked, null); }, 0);
    return () => clearTimeout(t);
  }, [asked, nova?.ready, router, send]);

  function stop() {
    waiting.current += 1;
    control.current?.abort();
    control.current = null;
    setDoing(null);
    setMessages((all) => all.filter((m) => m.role === "user" || m.text));
  }
  function fresh() {
    stop();
    setChatId(null);
    writeScoped(OPEN_CHAT, null);
    setMessages([]);
    setProblem(null);
    setHistoryOpen(false);
    box.current?.focus();
  }
  /** `restoring`: reopening what was open before; if it is gone, start fresh without a fuss. */
  async function open(id: string, restoring = false) {
    stop();
    const mine = waiting.current;
    setHistoryOpen(false);
    setProblem(null);
    try {
      let chat = await loadChat(id);
      if (mine !== waiting.current) return;
      setChatId(chat.id);
      writeScoped(OPEN_CHAT, chat.id);
      setMessages(chat.messages);
      // Its last question is still being answered (they left while Nova was
      // working): wait for the answer here instead of showing a dead end.
      for (let tries = 0; chat.messages.at(-1)?.role === "user" && tries < 30; tries += 1) {
        setDoing("Thinking");
        await new Promise((done) => setTimeout(done, 2500));
        if (mine !== waiting.current) return;
        chat = await loadChat(id);
        if (mine !== waiting.current) return;
        setMessages(chat.messages);
      }
      setDoing(null);
    } catch (failed) {
      if (mine !== waiting.current) return;
      setDoing(null);
      if (restoring) writeScoped(OPEN_CHAT, null);
      else toast.error(friendlyError(failed));
    }
  }
  async function onDelete(id: string, title: string) {
    if (!(await confirm({ title: "Delete this conversation?", description: `“${title}” will be gone for good.`, confirmLabel: "Delete" }))) return;
    remove.mutate(id, { onSuccess: () => { if (id === chatId) fresh(); }, onError: (failed) => toast.error(friendlyError(failed)) });
  }
  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void send(input, chatId);
  }

  if (isError) return <div role="alert" className="orion-panel p-6 text-center text-sm text-muted-foreground">{friendlyError(error)} <button type="button" onClick={() => refetch()} className="text-primary">Try again</button></div>;
  if (!nova) return <div className="orion-panel h-64 animate-pulse" aria-busy="true" aria-label="Loading Nova" />;
  const left = nova.limit === null ? null : Math.max(0, nova.limit - nova.used);
  const busy = doing !== null;

  const off = !nova.ready || left === 0;
  const sources = novaSources(nova, can);
  const connected = sources.filter((s) => s.state === "connected");
  const chosen = sources.find((s) => s.id === picked) ?? sources[0];
  const shown = sources.filter((s) => (group === "all" || s.group === group) && `${s.name} ${s.description}`.toLowerCase().includes(find.trim().toLowerCase()));
  const starters = [
    level >= 2 ? { text: "Who is behind, and on what?", icon: User } : { text: "What should I work on first today?", icon: User },
    { text: "What is due this week?", icon: CalendarDays },
    level >= 3 ? { text: "How is each session going?", icon: ListTodo } : { text: "What meetings do I have this week?", icon: CalendarDays },
    can("automations:write|automations:own") ? { text: "Build an automation that follows up every new lead", icon: Workflow } : { text: "Which open deals have gone quiet?", icon: Zap },
  ];
  const pose = (text: string) => { document.getElementById("nova-chat")?.scrollIntoView({ behavior: "smooth", block: "nearest" }); void send(text, chatId); };

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-primary/10 shadow-glow"><Sparkles className="h-5 w-5 text-primary" aria-hidden="true" /></span>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-foreground">Nova</h1>
            <p className="text-sm text-muted-foreground">Answers from your company’s ORION, and does what you ask once you approve. It sees only what you can see.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {nova.ready ? <span className="inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-1 text-foreground"><Plug className="h-3 w-3" aria-hidden="true" />{connected.length} connected</span> : <span className="rounded-full border border-border px-2.5 py-1 text-muted-foreground">Coming soon</span>}
          {left !== null ? <span className={cn("rounded-full border px-2.5 py-1", left === 0 ? "border-warning/25 bg-warning/10 text-warning" : "border-border text-foreground")} title="Shared by your company. Starts again on the 1st">{left.toLocaleString("en-IN")} of {nova.limit!.toLocaleString("en-IN")} questions left this month</span> : null}
        </div>
      </header>

      <div className="grid gap-5 xl:grid-cols-12">
        <div className="space-y-5 xl:col-span-7">
          <section className={cn(card, "connector-orbit overflow-hidden border-primary/20 p-5")}>
            <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
              <div className="max-w-md">
                <h2 className="text-2xl font-bold tracking-tight text-foreground">Ask one question. Nova looks everywhere it can.</h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">It checks your tasks, sales, calendar and code each time, says where the answer came from, and can prepare the next task for you.</p>
              </div>
              <SourceGraph sources={sources} selected={chosen.id} busy={busy} onSelect={setPicked} onAsk={() => { if (!off) pose(playbooks[0].ask); }}
                stats={[{ value: connected.length, label: "Connected" }, { value: nova.repositories.length, label: nova.repositories.length === 1 ? "Repository" : "Repositories" }, { value: nova.used.toLocaleString("en-IN"), label: "Asked" }]} />
            </div>
          </section>

          <section id="nova-chat" aria-label="Chat with Nova" className={cn(card, "flex h-[min(680px,80dvh)] flex-col")}>
            <div className="relative flex items-center justify-between gap-3 border-b border-border px-5 py-3">
              <h2 className="text-sm font-semibold text-foreground">Chat with Nova</h2>
              <div className="flex gap-2">
                {chats?.length ? <button type="button" aria-expanded={historyOpen} onClick={() => setHistoryOpen((v) => !v)} className={quiet}><History className="h-3.5 w-3.5" aria-hidden="true" />Earlier<ChevronDown className="h-3 w-3" aria-hidden="true" /></button> : null}
                <button type="button" onClick={fresh} className={quiet}>New chat</button>
              </div>
              {historyOpen ? (
                <nav aria-label="Conversations" className="orion-solid absolute right-5 top-[calc(100%-4px)] z-20 max-h-80 w-80 max-w-[calc(100%-2.5rem)] overflow-y-auto rounded-xl p-1.5 shadow-floating">
                  <ul>
                    {chats?.map((c) => (
                      <li key={c.id} className={cn("flex items-center rounded-lg", c.id === chatId ? "bg-primary/10" : "hover:bg-foreground/[0.05]")}>
                        <button type="button" onClick={() => void open(c.id)} aria-current={c.id === chatId || undefined} className="min-h-10 min-w-0 flex-1 truncate px-2.5 text-left text-sm text-foreground">{c.title}</button>
                        <button type="button" onClick={() => void onDelete(c.id, c.title)} aria-label={`Delete ${c.title}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted-foreground hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button>
                      </li>
                    ))}
                  </ul>
                </nav>
              ) : null}
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5" aria-live="polite" aria-busy={busy}>
              {messages.length === 0 ? (
                <div className="m-auto max-w-sm text-center">
                  {nova.ready ? <><h3 className="text-base font-semibold text-foreground">What do you want to know?</h3><p className="mt-1 text-sm text-muted-foreground">Pick a question below, or type your own.</p></>
                    : <><h3 className="text-base font-semibold text-foreground">Nova isn’t set up on this server yet</h3><p className="mt-1 text-sm text-muted-foreground">Whoever runs this server needs to add an AI key once. The steps are in docs/NOVA_SETUP.md.</p></>}
                </div>
              ) : null}
              {messages.map((m, at) => m.role === "user"
                ? <p key={m.id} className="max-w-[86%] self-end whitespace-pre-wrap break-words rounded-2xl rounded-br-md bg-primary/20 px-4 py-2.5 text-sm text-foreground">{m.text}</p>
                : m.text ? (
                  <div key={m.id} className="flex gap-3">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary/10 text-primary"><Bot className="h-3.5 w-3.5" aria-hidden="true" /></span>
                    <div className="min-w-0 flex-1 space-y-3 rounded-2xl rounded-tl-md bg-foreground/[0.04] px-4 py-3">
                      <Answer text={m.text} />
                      {m.drafts?.map((d, i) => <Draft key={i} draft={d} id={`${m.id}:${i}`} />)}
                      {m.asked?.length ? (at === messages.length - 1
                        ? <AskCard questions={m.asked} choices={m.choices ?? []} disabled={busy || off} onSend={(reply) => void send(reply, chatId)} />
                        : <ol className="list-decimal space-y-1 pl-5 text-sm text-foreground/90 marker:text-muted-foreground">{m.asked.map((q) => <li key={q}>{q}</li>)}</ol>) : null}
                      {m.plan ? <PlanCard plan={m.plan} message={m.id} chat={chatId} /> : null}
                      {m.sources?.length ? <div className="border-t border-border pt-2.5"><Sources sources={m.sources} /></div> : null}
                    </div>
                  </div>
                ) : null)}
              {doing && doing !== "Writing" ? <p className="flex items-center gap-3 text-sm text-muted-foreground"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary/10"><Sparkles className="h-3.5 w-3.5 animate-pulse text-primary motion-reduce:animate-none" aria-hidden="true" /></span>{doing}…</p> : null}
              {problem ? (
                <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/25 bg-amber-500/10 px-4 py-3 text-sm text-foreground">
                  <TriangleAlert className="h-4 w-4 shrink-0 text-amber-500" aria-hidden="true" /><span className="min-w-0 flex-1">{problem.text}</span>
                  <button type="button" className={quiet} onClick={() => void send(problem.question, chatId)}>Ask again</button>
                </div>
              ) : null}
              <div ref={end} />
            </div>

            <form onSubmit={onSubmit} className="border-t border-border p-4">
              {messages.length === 0 ? (
                <div className="mb-3 grid gap-2 md:grid-cols-2">
                  {starters.map((s) => <button key={s.text} type="button" disabled={off && !wantsAutomation(s.text)} onClick={() => void send(s.text, null)} className="orion-glass-control flex min-h-10 items-center gap-2 rounded-xl px-3 py-2 text-left text-sm text-foreground disabled:opacity-50"><s.icon className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />{s.text}</button>)}
                </div>
              ) : null}
              <div className="orion-glass-control flex items-end gap-2 rounded-xl p-2 focus-within:border-primary/50">
                <textarea
                  ref={box}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }}
                  rows={1}
                  maxLength={2000}
                  aria-label="Ask Nova"
                  placeholder={!nova.ready ? "Nova isn’t set up yet" : left === 0 ? "No questions left this month" : "Ask a question, or tell Nova what to do"}
                  disabled={off}
                  className="max-h-40 min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-sm text-foreground outline-none [field-sizing:content] placeholder:text-muted-foreground"
                />
                {busy ? <button type="button" onClick={stop} aria-label="Stop" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-border text-foreground"><Square className="h-3.5 w-3.5 fill-current" /></button>
                  : <button type="submit" disabled={!input.trim() || off} aria-label="Send" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-primary text-primary-foreground disabled:opacity-40"><Send className="h-4 w-4" /></button>}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">Nova can make mistakes. Check anything important. Only you can see your conversations.</p>
            </form>
          </section>
        </div>

        {/* The list scrolls inside its card, so it never makes the row taller than the chat. */}
        <section aria-label="What Nova can read" className={cn(card, "flex min-h-[480px] flex-col p-5 xl:col-span-5")}>
          <h2 className="text-sm font-semibold text-foreground">What Nova can read</h2>
          <label className="orion-glass-control mt-3 flex h-10 items-center gap-2 rounded-xl px-3"><Search className="h-4 w-4 text-muted-foreground" aria-hidden="true" /><input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search" aria-label="Search sources" className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground" /></label>
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Show">
            {([["all", "All"], ["orion", "In ORION"], ["code", "Code"], ["later", "Not yet"]] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={group === id} onClick={() => setGroup(id)} className={cn("rounded-full border px-3 py-1.5 text-xs font-medium", group === id ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground hover:text-foreground")}>{label}</button>)}
          </div>
          <div className="relative mt-4 min-h-[320px] flex-1">
            <ul className="absolute inset-0 space-y-2.5 overflow-y-auto pr-1">
              {shown.map((s) => (
                <li key={s.id}>
                  <button type="button" onClick={() => setPicked(s.id)} aria-pressed={chosen.id === s.id} className={cn("flex w-full items-start gap-3 rounded-2xl border p-3 text-left transition", chosen.id === s.id ? "border-primary/50 bg-primary/[0.04]" : "border-border hover:border-foreground/25")}>
                    <SourceTile source={s} size="h-10 w-10" />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center justify-between gap-2"><span className="truncate text-sm font-semibold text-foreground">{s.name}</span><span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-xs", stateTone[s.state])}>{stateText[s.state]}</span></span>
                      <span className="mt-1 line-clamp-2 block text-xs leading-relaxed text-muted-foreground">{s.description}</span>
                      {s.items.length ? <span className="mt-2 flex flex-wrap gap-1.5">{s.items.map((x) => <span key={x} className={chip}>{x}</span>)}</span> : null}
                    </span>
                  </button>
                </li>
              ))}
              {shown.length === 0 ? <li className="py-10 text-center text-sm text-muted-foreground">Nothing matches.</li> : null}
            </ul>
          </div>
        </section>
      </div>

      {/* A bento row: the two short boxes stack on the left and together match
          the height of Playbooks on the right, so no box leaves a gap under it. */}
      <div className="grid items-stretch gap-5 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-5">
        <section aria-label="Selected source" className={cn(card, "p-5")}>
          <div className="flex items-center gap-3"><SourceTile source={chosen} size="h-11 w-11" /><div className="min-w-0"><h2 className="truncate text-sm font-semibold text-foreground">{chosen.name}</h2><p className="text-xs text-muted-foreground">{stateText[chosen.state]}</p></div></div>
          <p className="mt-3 text-sm text-muted-foreground">{chosen.description}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {chosen.ask ? <button type="button" disabled={off} onClick={() => pose(chosen.ask!)} className={quiet}>{chosen.ask}</button> : null}
            {chosen.id === "github" ? (level >= ADMIN ? <Link href="/connectors/github" className={quiet}>{nova.github_connected ? "Choose repositories" : "Connect GitHub"}<ArrowUpRight className="h-3 w-3" aria-hidden="true" /></Link> : chosen.state !== "connected" ? <p className="text-xs text-muted-foreground">An Admin can connect it.</p> : null) : chosen.href ? <Link href={chosen.href} className={quiet}>Open<ArrowUpRight className="h-3 w-3" aria-hidden="true" /></Link> : null}
          </div>
        </section>

        <section aria-label="How Nova answers" className={cn(card, "flex-1 p-5")}>
          <h2 className="text-sm font-semibold text-foreground">How Nova answers</h2>
          <ul className="mt-3 space-y-2.5 text-sm leading-relaxed text-muted-foreground">
            {["It looks things up again for every question, so answers are current.", "It has your access and no more. Ask about someone you can’t see, and it says no.", "Ask it to do something, such as making a team and giving out tasks: it shows the plan, and does it step by step only when you press Run.", "It can’t open the Secure Vault."].map((x) => <li key={x} className="flex gap-2.5"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" aria-hidden="true" />{x}</li>)}
          </ul>
        </section>
        </div>

        <section aria-label="Playbooks" className={cn(card, "flex flex-col p-5 lg:col-span-2")}>
          <h2 className="text-sm font-semibold text-foreground">Playbooks</h2>
          <ul className="mt-3 grid flex-1 auto-rows-fr gap-2.5">
            {playbooks.filter((b) => !b.github || nova.repositories.length).map((b) => (
              <li key={b.title}>
                <button type="button" disabled={off} onClick={() => pose(b.ask)} className="orion-glass-control flex h-full w-full items-center gap-3 rounded-2xl px-4 py-3 text-left transition hover:border-primary/40 disabled:opacity-50">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><Zap className="h-4 w-4" aria-hidden="true" /></span>
                  <span className="min-w-0"><span className="block text-sm font-semibold text-foreground">{b.title}</span><span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{b.description}</span></span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {level >= ADMIN && nova.ready ? <NovaUsageCard className={cn(card, "p-5")} /> : null}
    </div>
  );
}
