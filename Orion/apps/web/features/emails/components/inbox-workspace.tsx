"use client";

import { useState, type FormEvent } from "react";
import { Inbox, MailCheck, MailWarning, PenLine, RefreshCw, Search, Send, Settings2, ShieldAlert, Sparkles, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";

import { useMe, MANAGER } from "@/features/access/api";
import { Button } from "@/shared/components/ui/button";
import { useConfirm } from "@/shared/components/ui/confirm-dialog";
import { EmptyState } from "@/shared/components/ui/empty-state";
import { Input } from "@/shared/components/ui/input";
import { PillTabs, StatusPill } from "@/shared/components/insights";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn, getInitials } from "@/shared/lib/utils";
import {
  useMailActions,
  useMailbox,
  useMessage,
  useMessages,
  useReplies,
  type MailboxInput,
  type MailboxStatus,
  type MailMessage,
  type MailReply,
  type MailTag,
} from "../api";

type View = "inbox" | "hidden" | "waiting" | "sent";

const when = (iso: string) => {
  const at = new Date(iso);
  const today = new Date().toDateString() === at.toDateString();
  return at.toLocaleString(undefined, today ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
const TAG_LABEL: Record<MailTag, string> = { inbox: "Inbox", spam: "Spam", dummy: "Dummy" };
const BY: Record<MailMessage["tagged_by"], string> = { rule: "ORION's check", nova: "Nova", automation: "an automation", person: "a person" };
const WRITTEN: Record<MailReply["written_by"], string> = { nova: "Written by Nova", automation: "From an automation", person: "Written by a person" };

/** Server names for the common providers, so most people only type an address and a password. */
const PROVIDERS: { name: string; match: RegExp; imap: string; smtp: string; port: number; help: string }[] = [
  { name: "Gmail / Google Workspace", match: /@(gmail|googlemail)\.com$/i, imap: "imap.gmail.com", smtp: "smtp.gmail.com", port: 465, help: "Use an app password: Google Account → Security → 2-Step Verification → App passwords. Your normal password won't work." },
  { name: "Outlook / Microsoft 365", match: /@(outlook|hotmail|live)\.com$/i, imap: "outlook.office365.com", smtp: "smtp.office365.com", port: 587, help: "Use an app password from your Microsoft account's security settings. IMAP must be allowed for the mailbox." },
  { name: "Zoho Mail", match: /@zoho(mail)?\.(com|in)$/i, imap: "imap.zoho.com", smtp: "smtp.zoho.com", port: 465, help: "Turn on IMAP in Zoho Mail settings and create an app-specific password." },
  { name: "Another provider", match: /^$/, imap: "", smtp: "", port: 465, help: "Ask your mail provider for its IMAP and SMTP server names, and create an app password if it offers one." },
];

function ConnectCard({ box, onDone }: { box: MailboxStatus; onDone?: () => void }) {
  const { connect } = useMailActions();
  const [provider, setProvider] = useState(box.connected ? 3 : 0);
  const [form, setForm] = useState<MailboxInput>({
    address: box.address ?? "", display_name: box.display_name ?? "", imap_host: box.imap_host ?? PROVIDERS[0].imap, imap_port: box.imap_port ?? 993,
    smtp_host: box.smtp_host ?? PROVIDERS[0].smtp, smtp_port: box.smtp_port ?? PROVIDERS[0].port, password: "",
  });
  const set = <K extends keyof MailboxInput>(k: K, v: MailboxInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const pick = (i: number) => {
    setProvider(i);
    if (PROVIDERS[i].imap) setForm((f) => ({ ...f, imap_host: PROVIDERS[i].imap, smtp_host: PROVIDERS[i].smtp, imap_port: 993, smtp_port: PROVIDERS[i].port }));
  };
  function submit(event: FormEvent) {
    event.preventDefault();
    connect.mutate(
      { ...form, display_name: form.display_name?.trim() || undefined, password: form.password || undefined },
      { onSuccess: () => { toast.success(box.connected ? "Mailbox updated" : "Mailbox connected. Reading recent mail…"); onDone?.(); }, onError: (e) => toast.error(friendlyError(e)) },
    );
  }
  const label = "block space-y-1 text-sm";
  const hint = "text-xs text-muted-foreground";
  return (
    <form onSubmit={submit} className="orion-panel mx-auto max-w-2xl space-y-4 p-5">
      <div>
        <h2 className="text-base font-semibold text-foreground">{box.connected ? "Mailbox settings" : "Connect the company inbox"}</h2>
        <p className={cn(hint, "mt-1")}>One shared address, such as support@ or hello@. ORION only reads it: nothing in the mailbox is marked, moved or deleted, and no reply is sent until someone presses Send.</p>
      </div>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Mail provider">
        {PROVIDERS.map((p, i) => (
          <button key={p.name} type="button" role="radio" aria-checked={provider === i} onClick={() => pick(i)}
            className={cn("min-h-8 rounded-full border px-3 text-xs transition", provider === i ? "border-primary bg-primary/15 font-semibold text-foreground" : "border-border text-foreground hover:border-primary/50")}>
            {p.name}
          </button>
        ))}
      </div>
      <p className="rounded-lg border border-border bg-foreground/[0.03] px-3 py-2 text-xs text-muted-foreground">{PROVIDERS[provider].help}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={label}><span className={hint}>Email address</span>
          <Input type="email" required value={form.address} onChange={(e) => { set("address", e.target.value); const i = PROVIDERS.findIndex((p) => p.match.test(e.target.value)); if (i >= 0 && i !== provider && !box.connected) pick(i); }} placeholder="support@yourcompany.com" autoComplete="off" />
        </label>
        <label className={label}><span className={hint}>Name people see on replies (optional)</span>
          <Input value={form.display_name ?? ""} onChange={(e) => set("display_name", e.target.value)} maxLength={120} placeholder="Your Company Support" />
        </label>
        <label className={cn(label, "sm:col-span-2")}><span className={hint}>App password{box.connected ? " (leave empty to keep the saved one)" : ""}</span>
          <Input type="password" required={!box.connected} value={form.password ?? ""} onChange={(e) => set("password", e.target.value)} autoComplete="new-password" />
          <span className={hint}>Kept encrypted on the server. It is never shown again, here or anywhere else.</span>
        </label>
        <label className={label}><span className={hint}>Server for reading (IMAP)</span>
          <Input required value={form.imap_host} onChange={(e) => set("imap_host", e.target.value)} placeholder="imap.yourprovider.com" />
        </label>
        <label className={label}><span className={hint}>Port</span>
          <Input type="number" min={1} max={65535} required value={form.imap_port} onChange={(e) => set("imap_port", Number(e.target.value))} />
        </label>
        <label className={label}><span className={hint}>Server for sending (SMTP)</span>
          <Input required value={form.smtp_host} onChange={(e) => set("smtp_host", e.target.value)} placeholder="smtp.yourprovider.com" />
        </label>
        <label className={label}><span className={hint}>Port (465, or 587)</span>
          <Input type="number" min={1} max={65535} required value={form.smtp_port} onChange={(e) => set("smtp_port", Number(e.target.value))} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" loading={connect.isPending}>{box.connected ? "Save" : "Connect and read mail"}</Button>
        {onDone ? <Button type="button" variant="outline" onClick={onDone}>Cancel</Button> : null}
        <span className={hint}>ORION signs in first to check it works. A mailbox it can&apos;t read is not saved.</span>
      </div>
    </form>
  );
}

function TagChip({ tag }: { tag: MailTag }) {
  return <StatusPill tone={tag === "inbox" ? "good" : tag === "spam" ? "bad" : "warn"}>{TAG_LABEL[tag]}</StatusPill>;
}

function ReplyBox({ message }: { message: MailMessage }) {
  const { draft, edit, send, discard } = useMailActions();
  const confirm = useConfirm();
  const reply = message.reply;
  const [text, setText] = useState<string | null>(null); // null: showing what is saved
  const [guidance, setGuidance] = useState("");
  const [mine, setMine] = useState<string | null>(null); // typing a reply by hand
  const fail = (e: unknown) => toast.error(friendlyError(e));
  const busy = draft.isPending || edit.isPending || send.isPending || discard.isPending;

  if (reply?.status === "sent") {
    return (
      <section className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3.5" aria-label="Reply sent">
        <p className="flex items-center gap-2 text-sm font-semibold text-foreground"><MailCheck className="h-4 w-4 text-emerald-500" aria-hidden="true" />Reply sent{reply.sent_by ? ` by ${reply.sent_by}` : ""}{reply.sent_at ? ` · ${when(reply.sent_at)}` : ""}</p>
        <p className="mt-2 whitespace-pre-wrap break-words text-sm text-foreground/90">{reply.body}</p>
      </section>
    );
  }
  if (reply?.status === "draft") {
    const body = text ?? reply.body;
    const changed = text !== null && text !== reply.body;
    async function sendNow() {
      if (!reply) return;
      if (!(await confirm({ title: `Send this reply to ${message.from_email}?`, description: "It goes out from the company mailbox now and can't be taken back.", confirmLabel: "Send", destructive: false }))) return;
      const go = () => send.mutate(reply.id, { onSuccess: () => { toast.success("Reply sent"); setText(null); }, onError: fail });
      if (changed) edit.mutate({ id: reply.id, body }, { onSuccess: go, onError: fail });
      else go();
    }
    return (
      <section className="space-y-2.5 rounded-xl border border-primary/25 bg-primary/[0.04] p-3.5" aria-label="Reply waiting to be sent">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
          <PenLine className="h-4 w-4 text-primary" aria-hidden="true" />Reply waiting for you
          <span className="text-xs font-normal text-muted-foreground">{WRITTEN[reply.written_by]}{reply.automation_name ? ` · ${reply.automation_name}` : ""}</span>
        </p>
        <p className="text-xs text-muted-foreground">To {message.from_email} · {reply.subject}</p>
        <textarea value={body} onChange={(e) => setText(e.target.value)} rows={9} maxLength={20000} aria-label="Reply text" className="orion-glass-control w-full resize-y rounded-lg px-3 py-2 text-sm text-foreground outline-none focus:border-primary/45" />
        {/\[[^\]\n]{2,}\]/.test(body) ? <p className="flex items-center gap-2 text-xs text-amber-500"><MailWarning className="h-3.5 w-3.5" aria-hidden="true" />There is a [note in brackets] to fill in before sending.</p> : null}
        {reply.error ? <p role="alert" className="text-xs text-destructive">Not sent last time: {reply.error}</p> : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => void sendNow()} loading={send.isPending} disabled={busy || !body.trim()}><Send className="h-3.5 w-3.5" />Send reply</Button>
          {changed ? <Button variant="outline" disabled={busy} onClick={() => edit.mutate({ id: reply.id, body }, { onSuccess: () => { toast.success("Draft saved"); setText(null); }, onError: fail })}>Save draft</Button> : null}
          <Button variant="ghost" disabled={busy} onClick={() => discard.mutate(reply.id, { onSuccess: () => { toast.success("Draft discarded"); setText(null); }, onError: fail })}><Trash2 className="h-3.5 w-3.5" />Discard</Button>
          <span className="text-xs text-muted-foreground">Nothing is sent until you press Send.</span>
        </div>
      </section>
    );
  }
  if (message.tag !== "inbox") return <p className="text-xs text-muted-foreground">No reply is offered for mail set aside as {TAG_LABEL[message.tag].toLowerCase()}. Move it back to the inbox to reply.</p>;
  return (
    <section className="space-y-2.5 rounded-xl border border-border p-3.5" aria-label="Write a reply">
      <p className="text-sm font-semibold text-foreground">Reply</p>
      {mine === null ? (
        <>
          <Input value={guidance} onChange={(e) => setGuidance(e.target.value)} maxLength={1000} placeholder="What should the reply say? (optional) e.g. we'll call tomorrow at 11" />
          <div className="flex flex-wrap items-center gap-2">
            <Button loading={draft.isPending} onClick={() => draft.mutate({ id: message.id, guidance }, { onSuccess: () => toast.success("Nova wrote a draft. Read it, then send."), onError: fail })}><Sparkles className="h-3.5 w-3.5" />Write with Nova</Button>
            <Button variant="outline" disabled={draft.isPending} onClick={() => setMine("")}>Write it myself</Button>
            <span className="text-xs text-muted-foreground">Either way it stays a draft until you send it.</span>
          </div>
        </>
      ) : (
        <>
          <textarea value={mine} onChange={(e) => setMine(e.target.value)} rows={7} maxLength={20000} autoFocus aria-label="Your reply" className="orion-glass-control w-full resize-y rounded-lg px-3 py-2 text-sm text-foreground outline-none focus:border-primary/45" />
          <div className="flex flex-wrap gap-2">
            <Button disabled={!mine.trim()} loading={draft.isPending} onClick={() => draft.mutate({ id: message.id, body: mine }, { onSuccess: () => { setMine(null); toast.success("Draft saved. Check it, then send."); }, onError: fail })}>Save as draft</Button>
            <Button variant="ghost" onClick={() => setMine(null)}>Cancel</Button>
          </div>
        </>
      )}
    </section>
  );
}

function Reader({ id }: { id: string }) {
  const { data: m, isLoading, isError, error } = useMessage(id);
  const { tag } = useMailActions();
  if (isLoading) return <div className="h-64 animate-pulse rounded-xl bg-foreground/[0.04]" aria-busy="true" />;
  if (isError || !m) return <p role="alert" className="text-sm text-muted-foreground">{friendlyError(error)}</p>;
  const mark = (to: MailTag) => tag.mutate({ id: m.id, tag: to }, { onSuccess: () => toast.success(to === "inbox" ? "Moved back to the inbox" : `Marked as ${TAG_LABEL[to].toLowerCase()}`), onError: (e) => toast.error(friendlyError(e)) });
  return (
    <article className="space-y-4">
      <header className="space-y-2">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 className="min-w-0 flex-1 break-words text-lg font-semibold text-foreground">{m.subject}</h2>
          <TagChip tag={m.tag} />
        </div>
        <p className="text-sm text-muted-foreground"><span className="font-medium text-foreground">{m.from_name || m.from_email}</span>{m.from_name ? ` · ${m.from_email}` : ""} · {when(m.received_at)}</p>
        {m.tag !== "inbox" ? <p className="flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-xs text-foreground"><ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" aria-hidden="true" /><span>Set aside by {BY[m.tagged_by]}{m.tag_reason ? `: ${m.tag_reason}` : ""}. The email is still in the mailbox, untouched.</span></p> : null}
        <div className="flex flex-wrap gap-2">
          {m.tag !== "inbox" ? <Button size="sm" variant="outline" disabled={tag.isPending} onClick={() => mark("inbox")}><Undo2 className="h-3.5 w-3.5" />Not {TAG_LABEL[m.tag].toLowerCase()}: move to inbox</Button> : null}
          {m.tag !== "spam" ? <Button size="sm" variant="ghost" disabled={tag.isPending} onClick={() => mark("spam")}>Mark as spam</Button> : null}
          {m.tag !== "dummy" ? <Button size="sm" variant="ghost" disabled={tag.isPending} onClick={() => mark("dummy")}>Mark as dummy</Button> : null}
        </div>
      </header>
      <div className="max-h-[420px] overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-border bg-foreground/[0.02] p-4 text-sm leading-relaxed text-foreground/90">{m.body || "This email has no text."}</div>
      <ReplyBox key={`${m.id}:${m.reply?.id ?? "none"}:${m.reply?.status ?? ""}`} message={m} />
    </article>
  );
}

export function InboxWorkspace() {
  const level = useMe().data?.level ?? 1;
  const allowed = level >= MANAGER;
  const box = useMailbox(allowed);
  const { sync, disconnect } = useMailActions();
  const confirm = useConfirm();
  const [view, setView] = useState<View>(() => (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("view") === "waiting" ? "waiting" : "inbox"));
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);
  const connected = Boolean(box.data?.connected);
  const mail = useMessages(view === "hidden" ? "hidden" : "inbox", q, connected && (view === "inbox" || view === "hidden"));
  const counts = useMessages("inbox", "", connected).data?.counts;
  const replies = useReplies(view === "sent" ? "sent" : "draft", connected && (view === "waiting" || view === "sent"));

  if (!allowed) return <EmptyState icon={Inbox} title="The company inbox is for Managers and above" description="Ask a Manager, Admin or Owner if you need something from it." />;
  if (box.isLoading) return <div className="orion-panel h-72 animate-pulse" aria-busy="true" aria-label="Loading the inbox" />;
  if (box.isError || !box.data) return <div role="alert" className="orion-panel p-6 text-center text-sm text-muted-foreground">{friendlyError(box.error)} <button type="button" onClick={() => box.refetch()} className="text-primary">Try again</button></div>;
  const b = box.data;

  if (!b.connected) {
    return (
      <div className="space-y-5">
        <header><h1 className="text-2xl font-semibold tracking-tight text-foreground">Inbox</h1><p className="mt-1 text-sm text-muted-foreground">Read the company&apos;s email here, set spam aside, and send replies you have checked.</p></header>
        {b.can_connect ? <ConnectCard box={b} /> : <EmptyState icon={Inbox} title="No mailbox is connected yet" description="An Admin or Owner connects the company inbox. Once it is, new email shows up here." />}
      </div>
    );
  }

  const rows = mail.data?.messages ?? [];
  const waitingRows = replies.data?.replies ?? [];
  const tabs = [
    { label: `Inbox${counts ? ` · ${counts.inbox}` : ""}`, value: "inbox" as const },
    { label: `Replies waiting${counts?.waiting ? ` · ${counts.waiting}` : ""}`, value: "waiting" as const },
    { label: `Set aside${counts ? ` · ${counts.spam + counts.dummy}` : ""}`, value: "hidden" as const },
    { label: "Sent", value: "sent" as const },
  ];
  async function remove() {
    if (!(await confirm({ title: "Disconnect the mailbox?", description: "ORION stops reading it and forgets the email, tags and drafts it kept. Nothing in the mailbox itself changes.", confirmLabel: "Disconnect" }))) return;
    disconnect.mutate(undefined, { onSuccess: () => { toast.success("Mailbox disconnected"); setSettings(false); setOpen(null); }, onError: (e) => toast.error(friendlyError(e)) });
  }
  const list = view === "inbox" || view === "hidden";

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Inbox</h1>
          <p className="mt-1 truncate text-sm text-muted-foreground">
            {b.address}{b.last_check_at ? ` · checked ${when(b.last_check_at)}` : ""}
            {b.last_error ? <span className="text-destructive"> · {b.last_error}</span> : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" loading={sync.isPending} onClick={() => sync.mutate(undefined, { onSuccess: (r) => toast.success(r.new ? `${r.new} new ${r.new === 1 ? "email" : "emails"}` : "Nothing new"), onError: (e) => toast.error(friendlyError(e)) })}><RefreshCw className="h-3.5 w-3.5" />Check now</Button>
          {b.can_connect ? <Button variant="outline" onClick={() => setSettings((v) => !v)} aria-expanded={settings}><Settings2 className="h-3.5 w-3.5" />Mailbox</Button> : null}
        </div>
      </header>

      {settings && b.can_connect ? (
        <div className="space-y-3">
          <ConnectCard box={b} onDone={() => setSettings(false)} />
          <p className="mx-auto max-w-2xl text-right"><button type="button" onClick={() => void remove()} className="text-xs text-destructive hover:underline">Disconnect this mailbox</button></p>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <PillTabs tabs={tabs} value={view} onChange={(v) => { setView(v); setOpen(null); }} label="Inbox views" />
        {list ? (
          <label className="orion-glass-control ml-auto flex h-9 min-w-0 items-center gap-2 rounded-lg px-3 sm:w-72">
            <Search className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search sender, subject or text" aria-label="Search email" className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none" />
          </label>
        ) : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(280px,380px)_minmax(0,1fr)]">
        <section className="orion-panel max-h-[720px] overflow-y-auto" aria-label={list ? "Emails" : "Replies"}>
          {list ? (
            mail.isLoading ? <div className="h-40 animate-pulse" aria-busy="true" /> : rows.length === 0 ? (
              <p className="p-5 text-sm text-muted-foreground">{q ? "Nothing matches that search." : view === "inbox" ? "No email here yet. New mail is read every couple of minutes." : "Nothing has been set aside as spam or dummy."}</p>
            ) : (
              <ul className="divide-y divide-border">
                {rows.map((m) => (
                  <li key={m.id}>
                    <button type="button" onClick={() => setOpen(m.id)} aria-current={open === m.id || undefined} className={cn("flex w-full gap-3 px-4 py-3 text-left transition hover:bg-foreground/[0.04]", open === m.id && "bg-primary/[0.08]")}>
                      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-foreground/[0.07] text-xs font-semibold text-foreground">{getInitials(m.from_name || m.from_email)}</span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2"><span className="truncate text-sm font-medium text-foreground">{m.from_name || m.from_email}</span><span className="shrink-0 text-xs tabular-nums text-muted-foreground">{when(m.received_at)}</span></span>
                        <span className="block truncate text-sm text-foreground/90">{m.subject}</span>
                        <span className="block truncate text-xs text-muted-foreground">{m.preview}</span>
                        <span className="mt-1 flex flex-wrap items-center gap-1.5">
                          {m.tag !== "inbox" ? <TagChip tag={m.tag} /> : null}
                          {m.reply?.status === "draft" ? <StatusPill tone="warn">Reply waiting</StatusPill> : m.reply?.status === "sent" ? <StatusPill tone="good">Replied</StatusPill> : null}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          ) : replies.isLoading ? <div className="h-40 animate-pulse" aria-busy="true" /> : waitingRows.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">{view === "waiting" ? "No reply is waiting. Drafts written by you, Nova or an automation appear here to be checked and sent." : "No reply has been sent from ORION yet."}</p>
          ) : (
            <ul className="divide-y divide-border">
              {waitingRows.map((r) => (
                <li key={r.id}>
                  <button type="button" onClick={() => setOpen(r.message_id)} aria-current={open === r.message_id || undefined} className={cn("block w-full px-4 py-3 text-left transition hover:bg-foreground/[0.04]", open === r.message_id && "bg-primary/[0.08]")}>
                    <span className="block truncate text-sm font-medium text-foreground">To {r.to_name || r.to}</span>
                    <span className="block truncate text-sm text-foreground/90">{r.subject}</span>
                    <span className="block truncate text-xs text-muted-foreground">{WRITTEN[r.written_by]}{r.automation_name ? ` · ${r.automation_name}` : ""}{r.sent_at ? ` · sent ${when(r.sent_at)}` : ""}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="orion-panel min-w-0 p-5" aria-label="Email">
          {open ? <Reader key={open} id={open} /> : <EmptyState variant="inline" icon={Inbox} title="Pick an email" description="Its text and reply appear here." />}
        </section>
      </div>
    </div>
  );
}
