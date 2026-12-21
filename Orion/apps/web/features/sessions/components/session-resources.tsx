"use client";

import { useMemo, useRef, useState, type DragEvent, type FormEvent } from "react";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  File as FileIcon,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Link2,
  Lock,
  MessageCircleQuestion,
  MessageSquare,
  Plus,
  RotateCcw,
  ShieldCheck,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";

import { useConfirm } from "@/shared/components/ui/confirm-dialog";
import { ApiError } from "@/shared/lib/api-client";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";
import {
  downloadSessionFile,
  useResourceMutations,
  useResources,
  type SessionFile,
  type SessionQuery,
} from "../api";
import { DocumentViewer } from "./document-viewer";

const input =
  "orion-glass-control h-9 w-full rounded-lg px-3 text-sm text-foreground outline-none placeholder:text-muted-foreground/70 focus-visible:ring-2 focus-visible:ring-primary";
const ghost =
  "orion-glass-control inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-foreground transition hover:border-white/20 disabled:opacity-50";
const primary =
  "orion-add-widget inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold disabled:opacity-60";

function size(bytes: number | null): string {
  if (bytes == null) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  const mb = bytes / 1024 / 1024;
  return `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
}

function ago(iso: string | null): string {
  if (!iso) return "";
  const at = new Date(iso);
  const mins = Math.round((Date.now() - at.getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return at.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: at.getFullYear() === new Date().getFullYear() ? undefined : "numeric" });
}

function kindOf(f: SessionFile): { icon: typeof FileIcon; label: string; tone: string } {
  if (f.kind === "link") {
    let host = "Link";
    try {
      host = new URL(f.url ?? "").hostname.replace(/^www\./, "");
    } catch {
      /* keep "Link" */
    }
    return { icon: Link2, label: host, tone: "text-sky-400 bg-sky-400/10" };
  }
  const ext = f.name.split(".").pop()?.toLowerCase() ?? "";
  if (["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext)) return { icon: FileImage, label: ext.toUpperCase(), tone: "text-violet-400 bg-violet-400/10" };
  if (["xls", "xlsx", "csv", "tsv"].includes(ext)) return { icon: FileSpreadsheet, label: ext.toUpperCase(), tone: "text-emerald-400 bg-emerald-400/10" };
  if (["zip", "rar", "7z", "tar", "gz"].includes(ext)) return { icon: FileArchive, label: ext.toUpperCase(), tone: "text-amber-400 bg-amber-400/10" };
  if (["pdf", "doc", "docx", "txt", "md", "ppt", "pptx"].includes(ext)) return { icon: FileText, label: ext.toUpperCase(), tone: "text-rose-400 bg-rose-400/10" };
  return { icon: FileIcon, label: ext ? ext.toUpperCase() : "File", tone: "text-muted-foreground bg-foreground/[0.06]" };
}

// ── documents ────────────────────────────────────────────────────────────────
function Documents({ sessionId, files, canAdd, maxFile, used, quota, search }: {
  sessionId: string;
  files: SessionFile[];
  canAdd: boolean;
  maxFile: number;
  used: number;
  quota: number;
  search: string;
}) {
  const m = useResourceMutations(sessionId);
  const confirm = useConfirm();
  const picker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState<string[]>([]);
  const [linkOpen, setLinkOpen] = useState(false);
  const [linkName, setLinkName] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [viewing, setViewing] = useState<string | null>(null);
  const shown = files.filter((f) => !search || `${f.name} ${f.note ?? ""} ${f.by}`.toLowerCase().includes(search));

  async function send(list: FileList | File[]) {
    for (const file of Array.from(list)) {
      if (file.size > maxFile) {
        toast.error(`${file.name} is over ${Math.round(maxFile / 1024 / 1024)} MB`);
        continue;
      }
      setUploading((u) => [...u, file.name]);
      try {
        await m.upload.mutateAsync({ file });
        toast.success(`${file.name} uploaded`);
      } catch (error) {
        toast.error(friendlyError(error));
      } finally {
        setUploading((u) => u.filter((n) => n !== file.name));
      }
    }
  }

  function drop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (canAdd && e.dataTransfer.files.length) void send(e.dataTransfer.files);
  }

  function saveLink(e: FormEvent) {
    e.preventDefault();
    const url = /^https?:\/\//i.test(linkUrl.trim()) ? linkUrl.trim() : `https://${linkUrl.trim()}`;
    m.addLink.mutate(
      { name: linkName.trim() || url.replace(/^https?:\/\//, ""), url },
      {
        onSuccess: () => { toast.success("Link saved"); setLinkOpen(false); setLinkName(""); setLinkUrl(""); },
        onError: (error) => toast.error(friendlyError(error)),
      },
    );
  }

  async function remove(f: SessionFile) {
    if (!(await confirm({ title: `Remove ${f.name}?`, description: f.kind === "file" ? "The document is deleted for everyone in this session." : "The link is removed for everyone in this session.", confirmLabel: "Remove" }))) return;
    m.removeFile.mutate(f.id, { onSuccess: () => toast.success("Removed"), onError: (error) => toast.error(friendlyError(error)) });
  }

  function open(f: SessionFile) {
    if (f.kind === "link") {
      if (f.url) window.open(f.url, "_blank", "noopener,noreferrer");
      return;
    }
    setViewing(f.id);
  }

  async function download(f: SessionFile) {
    try {
      await downloadSessionFile(sessionId, f);
    } catch (error) {
      toast.error(friendlyError(error));
    }
  }

  const share = quota ? Math.min(100, (100 * used) / quota) : 0;
  return (
    <>
    <div
      onDragOver={(e) => { if (canAdd) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={drop}
      className={cn("relative rounded-xl transition", dragging && "ring-2 ring-primary/60 ring-offset-4 ring-offset-transparent")}
    >
      {canAdd ? (
        <div className="flex flex-wrap items-center gap-2">
          <input ref={picker} type="file" multiple hidden onChange={(e) => { if (e.target.files) void send(e.target.files); e.target.value = ""; }} />
          <button type="button" onClick={() => picker.current?.click()} className={primary}><Upload className="h-3.5 w-3.5" />Upload files</button>
          <button type="button" onClick={() => setLinkOpen((v) => !v)} aria-expanded={linkOpen} className={ghost}><Link2 className="h-3.5 w-3.5" />Add link</button>
          <div className="ml-auto flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5" title="Files are encrypted at rest">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />Encrypted · up to {Math.round(maxFile / 1024 / 1024)} MB a file
            </span>
            {files.some((f) => f.kind === "file") ? (
              <span className="inline-flex items-center gap-2 tabular-nums" title="Storage used across all sessions in this workspace">
                <span className="h-1.5 w-16 overflow-hidden rounded-full bg-foreground/10"><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(3, share)}%` }} /></span>
                {size(used)} of {size(quota)}
              </span>
            ) : null}
          </div>
        </div>
      ) : null}

      {linkOpen ? (
        <form onSubmit={saveLink} className="mt-3 grid gap-2 rounded-xl border border-border bg-foreground/[0.02] p-3 sm:grid-cols-[1fr_1.4fr_auto]">
          <input aria-label="Link name" value={linkName} onChange={(e) => setLinkName(e.target.value)} maxLength={200} placeholder="Name, e.g. Design board" className={input} />
          <input aria-label="Web address" autoFocus required value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} maxLength={2000} placeholder="https://…" className={input} />
          <div className="flex gap-2">
            <button type="submit" disabled={m.addLink.isPending || !linkUrl.trim()} className={cn(primary, "h-9")}>Save</button>
            <button type="button" onClick={() => setLinkOpen(false)} className={cn(ghost, "h-9")}>Cancel</button>
          </div>
        </form>
      ) : null}

      {uploading.length ? (
        <ul className="mt-3 space-y-1.5" aria-live="polite">
          {uploading.map((name) => (
            <li key={name} className="flex items-center gap-3 rounded-lg border border-border px-3 py-2 text-xs text-muted-foreground">
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate">Uploading {name}…</span>
            </li>
          ))}
        </ul>
      ) : null}

      {!files.length && !uploading.length ? (
        <button
          type="button"
          disabled={!canAdd}
          onClick={() => picker.current?.click()}
          className="mt-3 flex w-full flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-10 text-center transition enabled:hover:border-primary/50 enabled:hover:bg-primary/[0.03]"
        >
          <span className="grid h-11 w-11 place-items-center rounded-full bg-primary/10 text-primary"><FolderOpen className="h-5 w-5" /></span>
          <span className="text-sm font-medium text-foreground">{canAdd ? "Drop files here, or browse" : "No documents were added"}</span>
          {canAdd ? <span className="text-xs text-muted-foreground">Specs, designs, meeting notes: anything the session needs. Links work too.</span> : null}
        </button>
      ) : null}

      {files.length && !shown.length ? <p className="mt-4 text-center text-xs text-muted-foreground">Nothing matches “{search}”.</p> : null}

      {shown.length ? (
        <ul className="mt-4 grid gap-2.5 sm:grid-cols-2 2xl:grid-cols-3">
          {shown.map((f) => {
            const k = kindOf(f);
            const isLink = f.kind === "link";
            const action = "grid h-8 w-8 place-items-center rounded-lg text-muted-foreground transition hover:bg-foreground/[0.07] hover:text-foreground focus-visible:opacity-100";
            return (
              <li key={f.id} className="group relative flex items-center gap-3 rounded-xl border border-border bg-foreground/[0.015] p-3 transition hover:-translate-y-px hover:border-primary/30 hover:bg-foreground/[0.035] hover:shadow-[0_8px_24px_-12px_rgba(0,0,0,0.6)]">
                <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-xl ring-1 ring-inset ring-white/[0.06]", k.tone)}><k.icon className="h-5 w-5" /></span>
                <button type="button" onClick={() => open(f)} title={isLink ? "Open link" : "Open in ORION"} className="min-w-0 flex-1 text-left after:absolute after:inset-0 after:rounded-xl after:content-['']">
                  <span className="block truncate text-sm font-medium text-foreground transition group-hover:text-primary">{f.name}</span>
                  <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="shrink-0 rounded bg-foreground/[0.06] px-1.5 py-px text-[10px] font-semibold tracking-wide text-foreground/70">{k.label}</span>
                    <span className="truncate">{[size(f.size), f.by, ago(f.at)].filter(Boolean).join(" · ")}</span>
                  </span>
                  {f.note ? <span className="mt-1 block truncate text-xs text-muted-foreground/80">{f.note}</span> : null}
                </button>
                <div className="relative z-10 flex shrink-0 items-center gap-0.5">
                  <button type="button" onClick={() => open(f)} aria-label={`Open ${f.name}`} title={isLink ? "Open link" : "Open"} className={action}>
                    {isLink ? <ExternalLink className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                  {!isLink ? (
                    <button type="button" onClick={() => download(f)} aria-label={`Download ${f.name}`} title="Download" className={action}><Download className="h-4 w-4" /></button>
                  ) : null}
                  {f.can_delete ? (
                    <button type="button" onClick={() => remove(f)} aria-label={`Remove ${f.name}`} title="Remove" className={cn(action, "opacity-0 hover:bg-destructive/10 hover:text-destructive group-hover:opacity-100")}>
                      <Trash2 className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      {dragging ? (
        <div className="pointer-events-none absolute inset-0 grid place-items-center rounded-xl border-2 border-dashed border-primary bg-background/80 backdrop-blur-sm">
          <span className="flex items-center gap-2 text-sm font-medium text-primary"><Upload className="h-4 w-4" />Drop to upload</span>
        </div>
      ) : null}
    </div>
    {viewing ? <DocumentViewer sessionId={sessionId} files={shown} startId={viewing} onClose={() => setViewing(null)} /> : null}
    </>
  );
}

// ── queries ──────────────────────────────────────────────────────────────────
function QueryCard({ sessionId, query, canAdd }: { sessionId: string; query: SessionQuery; canAdd: boolean }) {
  const m = useResourceMutations(sessionId);
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const resolved = query.status === "resolved";

  function send(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    m.reply.mutate({ id: query.id, body: text.trim() }, { onSuccess: () => setText(""), onError: (error) => toast.error(friendlyError(error)) });
  }

  function toggle() {
    m.setStatus.mutate(
      { id: query.id, status: resolved ? "open" : "resolved" },
      { onSuccess: () => toast.success(resolved ? "Reopened" : "Marked resolved"), onError: (error) => toast.error(friendlyError(error)) },
    );
  }

  async function remove() {
    if (!(await confirm({ title: "Delete this query?", description: "Its replies are deleted with it.", confirmLabel: "Delete" }))) return;
    m.removeQuery.mutate(query.id, { onError: (error) => toast.error(friendlyError(error)) });
  }

  return (
    <li className={cn("rounded-xl border transition", open ? "border-white/15 bg-foreground/[0.03]" : "border-border hover:border-white/15")}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-start gap-3 p-3 text-left">
        <span className={cn("mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full", resolved ? "bg-emerald-500/10 text-emerald-500" : "bg-amber-500/10 text-amber-500")}>
          {resolved ? <CheckCircle2 className="h-4 w-4" /> : <MessageCircleQuestion className="h-4 w-4" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className={cn("text-sm font-medium", resolved ? "text-muted-foreground" : "text-foreground")}>{query.title}</span>
            <span className={cn("rounded-full px-2 py-0.5 text-[10.5px] font-semibold", resolved ? "bg-emerald-500/10 text-emerald-500" : "bg-amber-500/10 text-amber-500")}>{resolved ? "Resolved" : "Open"}</span>
          </span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            {query.mine ? "You" : query.by} asked {ago(query.at)}
            {resolved && query.resolved_by ? ` · resolved by ${query.resolved_by}` : ""}
          </span>
          {!open && query.body ? <span className="mt-1 line-clamp-1 block text-xs text-muted-foreground/90">{query.body}</span> : null}
        </span>
        <span className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-muted-foreground"><MessageSquare className="h-3.5 w-3.5" />{query.replies.length}</span>
      </button>

      {open ? (
        <div className="border-t border-border px-3 pb-3 pt-3">
          {query.body ? <p className="whitespace-pre-wrap break-words pl-10 text-sm text-foreground/90">{query.body}</p> : null}
          {query.replies.length ? (
            <ul className="mt-3 space-y-2 pl-10">
              {query.replies.map((r) => (
                <li key={r.id} className="group rounded-lg bg-foreground/[0.04] px-3 py-2">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold text-foreground">{r.mine ? "You" : r.by}</span>
                    <span className="text-muted-foreground">{ago(r.at)}</span>
                    {r.can_delete ? (
                      <button type="button" onClick={() => m.removeReply.mutate({ queryId: query.id, id: r.id }, { onError: (error) => toast.error(friendlyError(error)) })} aria-label="Delete reply" className="ml-auto text-muted-foreground opacity-0 transition hover:text-destructive focus-visible:opacity-100 group-hover:opacity-100"><Trash2 className="h-3.5 w-3.5" /></button>
                    ) : null}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-sm text-foreground/90">{r.body}</p>
                </li>
              ))}
            </ul>
          ) : <p className="mt-3 pl-10 text-xs text-muted-foreground">No replies yet.</p>}

          {canAdd ? (
            <form onSubmit={send} className="mt-3 flex gap-2 pl-10">
              <textarea
                aria-label="Reply"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) send(e); }}
                maxLength={5000}
                rows={1}
                placeholder="Write a reply… (Ctrl + Enter to send)"
                className="orion-glass-control min-h-9 flex-1 resize-y rounded-lg px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground/70 focus-visible:ring-2 focus-visible:ring-primary"
              />
              <button type="submit" disabled={m.reply.isPending || !text.trim()} className={cn(primary, "h-9 self-end")}>Reply</button>
            </form>
          ) : null}

          {query.can_manage ? (
            <div className="mt-3 flex flex-wrap gap-2 pl-10">
              <button type="button" onClick={toggle} disabled={m.setStatus.isPending} className={ghost}>
                {resolved ? <><RotateCcw className="h-3.5 w-3.5" />Reopen</> : <><CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />Mark resolved</>}
              </button>
              <button type="button" onClick={remove} className={cn(ghost, "text-destructive")}><Trash2 className="h-3.5 w-3.5" />Delete</button>
            </div>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function Queries({ sessionId, queries, canAdd, search }: { sessionId: string; queries: SessionQuery[]; canAdd: boolean; search: string }) {
  const m = useResourceMutations(sessionId);
  const [filter, setFilter] = useState<"open" | "resolved" | "all">("open");
  const [asking, setAsking] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const counts = { open: queries.filter((q) => q.status === "open").length, resolved: queries.filter((q) => q.status === "resolved").length, all: queries.length };
  const shown = queries.filter(
    (q) => (filter === "all" || q.status === filter) && (!search || `${q.title} ${q.body ?? ""} ${q.by} ${q.replies.map((r) => r.body).join(" ")}`.toLowerCase().includes(search)),
  );

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    m.ask.mutate(
      { title: title.trim(), body: body.trim() || null },
      {
        onSuccess: () => { toast.success("Query posted"); setAsking(false); setTitle(""); setBody(""); setFilter("open"); },
        onError: (error) => toast.error(friendlyError(error)),
      },
    );
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Show queries" className="inline-flex rounded-lg border border-border p-0.5">
          {(["open", "resolved", "all"] as const).map((key) => (
            <button key={key} type="button" role="tab" aria-selected={filter === key} onClick={() => setFilter(key)} className={cn("h-7 rounded-md px-2.5 text-xs font-medium capitalize transition", filter === key ? "bg-foreground/[0.08] text-foreground" : "text-muted-foreground hover:text-foreground")}>
              {key} <span className="tabular-nums opacity-70">{counts[key]}</span>
            </button>
          ))}
        </div>
        {canAdd ? <button type="button" onClick={() => setAsking((v) => !v)} aria-expanded={asking} className={cn(primary, "ml-auto")}><Plus className="h-3.5 w-3.5" />Ask a query</button> : null}
      </div>

      {asking ? (
        <form onSubmit={submit} className="mt-3 space-y-2 rounded-xl border border-border bg-foreground/[0.02] p-3">
          <input aria-label="Question" autoFocus required value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="What do you need answered?" className={input} />
          <textarea aria-label="Details" value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} rows={3} placeholder="Details, context or links (optional)" className="orion-glass-control w-full resize-y rounded-lg px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground/70 focus-visible:ring-2 focus-visible:ring-primary" />
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-muted-foreground">Whoever runs the session is notified.</span>
            <div className="flex gap-2">
              <button type="button" onClick={() => setAsking(false)} className={ghost}>Cancel</button>
              <button type="submit" disabled={m.ask.isPending || !title.trim()} className={primary}>Post query</button>
            </div>
          </div>
        </form>
      ) : null}

      {shown.length ? (
        <ul className="mt-3 space-y-2">{shown.map((q) => <QueryCard key={q.id} sessionId={sessionId} query={q} canAdd={canAdd} />)}</ul>
      ) : (
        <div className="mt-3 flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-10 text-center">
          <span className="grid h-11 w-11 place-items-center rounded-full bg-primary/10 text-primary"><MessageCircleQuestion className="h-5 w-5" /></span>
          <span className="text-sm font-medium text-foreground">
            {search ? `Nothing matches “${search}”` : filter === "open" && counts.all ? "No open queries. Everything is answered." : filter === "resolved" ? "Nothing resolved yet" : "No queries yet"}
          </span>
          {!search && !counts.all && canAdd ? <span className="text-xs text-muted-foreground">Blocked or unsure about something? Ask here so the whole session sees the answer.</span> : null}
        </div>
      )}
    </div>
  );
}

// ── panel ────────────────────────────────────────────────────────────────────
export function SessionResources({ sessionId }: { sessionId: string }) {
  const { data, isLoading, isError, error, refetch } = useResources(sessionId);
  const [tab, setTab] = useState<"documents" | "queries">("documents");
  const [search, setSearch] = useState("");
  const needle = search.trim().toLowerCase();
  const openCount = useMemo(() => data?.queries.filter((q) => q.status === "open").length ?? 0, [data]);
  const forbidden = error instanceof ApiError && error.status === 403;

  return (
    <section className="orion-panel p-5" aria-labelledby="resources-title">
      <header className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary ring-1 ring-inset ring-primary/20"><FolderOpen className="h-[18px] w-[18px]" /></span>
          <div className="min-w-0">
            <h2 id="resources-title" className="text-sm font-semibold text-foreground">Resources</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">Documents, links and questions for this session, in one place.</p>
          </div>
        </div>
        <div className={cn("ml-auto flex flex-wrap items-center gap-2", forbidden && "hidden")}>
          <label className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tab === "documents" ? "Search documents" : "Search queries"} aria-label="Search resources" className="orion-glass-control h-8 w-44 rounded-lg pl-8 pr-3 text-xs text-foreground outline-none placeholder:text-muted-foreground/70 focus-visible:ring-2 focus-visible:ring-primary" />
          </label>
          <div role="tablist" aria-label="Resources" className="inline-flex rounded-lg border border-border p-0.5">
            {([["documents", "Documents", data?.files.length ?? 0], ["queries", "Queries", openCount]] as const).map(([key, label, n]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={cn("inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-xs font-medium transition", tab === key ? "bg-foreground/[0.08] text-foreground" : "text-muted-foreground hover:text-foreground")}>
                {label}
                {n ? <span className={cn("rounded-full px-1.5 text-[10px] font-semibold tabular-nums", key === "queries" ? "bg-amber-500/15 text-amber-500" : "bg-foreground/10 text-foreground")}>{n}</span> : null}
              </button>
            ))}
          </div>
        </div>
      </header>

      {data && !data.can_add ? (
        <p className="mt-3 flex items-center gap-2 rounded-lg bg-foreground/[0.04] px-3 py-2 text-xs text-muted-foreground"><Lock className="h-3.5 w-3.5" />This session is closed. Its documents and queries are kept as a record and can&apos;t be changed.</p>
      ) : null}

      <div className="mt-4">
        {isLoading ? (
          <div className="space-y-2" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="h-12 animate-pulse rounded-xl bg-foreground/[0.04]" />)}</div>
        ) : forbidden ? (
          <div className="flex items-center gap-3 rounded-xl border border-border bg-foreground/[0.02] px-4 py-5">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-foreground/[0.05] text-muted-foreground"><Lock className="h-[18px] w-[18px]" /></span>
            <div className="min-w-0">
              <p className="text-sm font-medium text-foreground">Only this session&apos;s team can see its documents</p>
              <p className="mt-0.5 text-xs text-muted-foreground">Documents, links and queries are shared with the team&apos;s members, Owners and Admins. Ask the session&apos;s team lead if you need something from it.</p>
            </div>
          </div>
        ) : isError || !data ? (
          <p role="alert" className="text-center text-sm text-muted-foreground">{friendlyError(error)} <button type="button" onClick={() => refetch()} className="text-primary">Try again</button></p>
        ) : tab === "documents" ? (
          <Documents sessionId={sessionId} files={data.files} canAdd={data.can_add} maxFile={data.max_file} used={data.used} quota={data.quota} search={needle} />
        ) : (
          <Queries sessionId={sessionId} queries={data.queries} canAdd={data.can_add} search={needle} />
        )}
      </div>
    </section>
  );
}
