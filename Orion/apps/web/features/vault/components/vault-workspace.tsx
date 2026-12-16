"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Crown, Download, FileText, Folder as FolderIcon, FolderPlus, History, Lock, Pencil, RotateCcw, ShieldCheck, Trash2, Upload, Users, X } from "lucide-react";
import { toast } from "sonner";

import { OWNER, useMe } from "@/features/access/api";
import { useConfirm } from "@/shared/components/ui/confirm-dialog";
import { EmptyState } from "@/shared/components/ui/empty-state";
import { aakaarioUrl } from "@/shared/lib/aakaario";
import { ApiError } from "@/shared/lib/api-client";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";
import { ACTIVITY_PAGE, downloadFile, fileSize, unlock, useActivity, useBin, useFiles, useTicket, useVault, useVaultMutations, useVaultStatus, type Activity, type Folder, type Vault, type VaultFile } from "../api";

const field = "orion-glass-control h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary";
const icon = "grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-foreground/5 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-40";
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const failed = (error: unknown) => toast.error(friendlyError(error));

// ── the door ─────────────────────────────────────────────────────────────────
function Locked() {
  const status = useVaultStatus();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ran = useRef(false);

  async function open(proof: { token?: string; password?: string }) {
    setBusy(true);
    setError(null);
    try {
      await unlock(proof);
    } catch (caught) {
      setError(friendlyError(caught));
      setPassword("");
    } finally {
      setBusy(false);
    }
  }

  // Back from AakaarIO with the proof in the fragment: read once, then wiped.
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    const token = new URLSearchParams(window.location.hash.slice(1)).get("verified");
    if (!token) return;
    window.history.replaceState(null, "", window.location.pathname);
    queueMicrotask(() => void open({ token }));
  }, []);

  if (status.error instanceof ApiError && status.error.status === 404) {
    return <EmptyState icon={Lock} title="Page not found" description="There's nothing here for your account." />;
  }
  return (
    <section className="orion-panel mx-auto mt-10 max-w-md p-6 text-center">
      <span className="mx-auto grid h-12 w-12 place-items-center rounded-full border border-primary/25 bg-primary/10 text-primary"><Lock className="h-5 w-5" aria-hidden="true" /></span>
      <h1 className="mt-4 text-lg font-semibold text-foreground">The vault is locked</h1>
      <p className="mt-1.5 text-sm text-muted-foreground">Confirm it&apos;s you to open it for {status.data?.minutes ?? 15} minutes. Every visit and download is recorded.</p>
      {error ? <p role="alert" className="mt-4 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</p> : null}
      {status.error ? <p role="alert" className="mt-4 text-xs text-destructive">{friendlyError(status.error)}</p> : null}
      {status.data?.method === "aakaario" ? (
        <a href={aakaarioUrl("/workspace/verify")} aria-disabled={busy} className="orion-add-widget mt-5 flex h-10 items-center justify-center gap-2 rounded-lg text-sm font-semibold">
          <ShieldCheck className="h-4 w-4" />{busy ? "Opening…" : "Confirm with your 2FA code"}
        </a>
      ) : status.data?.method === "password" ? (
        <form onSubmit={(event) => { event.preventDefault(); void open({ password }); }} className="mt-5 space-y-3 text-left">
          <label className="block text-xs text-muted-foreground">Your ORION password<input autoFocus type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className={cn(field, "mt-1.5")} /></label>
          <button type="submit" disabled={busy} className="orion-add-widget h-10 w-full rounded-lg text-sm font-semibold disabled:opacity-60">{busy ? "Opening…" : "Open the vault"}</button>
        </form>
      ) : null}
    </section>
  );
}

// ── dialogs ──────────────────────────────────────────────────────────────────
function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-label={title} onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <button type="button" aria-label="Close" tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <div className="neon-panel relative z-10 max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto rounded-2xl p-5 shadow-floating">
        <header className="mb-4 flex items-start justify-between gap-3"><h2 className="text-base font-semibold text-foreground">{title}</h2><button type="button" aria-label="Close" onClick={onClose} className="text-muted-foreground"><X className="h-4 w-4" /></button></header>
        {children}
      </div>
    </div>
  );
}

function Buttons({ onClose, busy, label }: { onClose: () => void; busy: boolean; label: string }) {
  return (
    <footer className="mt-5 flex justify-end gap-2">
      <button type="button" onClick={onClose} className="rounded-lg border border-border px-4 py-2 text-xs text-muted-foreground">Cancel</button>
      <button type="submit" disabled={busy} className="orion-add-widget rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60">{busy ? "Saving…" : label}</button>
    </footer>
  );
}

function FolderDialog({ folder, isOwner, onClose, onMade }: { folder?: Folder; isOwner: boolean; onClose: () => void; onMade?: (id: string) => void }) {
  const { createFolder, renameFolder } = useVaultMutations();
  const [name, setName] = useState(folder?.name ?? "");
  const [ownerOnly, setOwnerOnly] = useState(false);
  const run = folder ? renameFolder : createFolder;
  function submit(event: FormEvent) {
    event.preventDefault();
    if (folder) renameFolder.mutate({ id: folder.id, name }, { onSuccess: onClose });
    else createFolder.mutate({ name, owner_only: ownerOnly }, { onSuccess: (made) => { onMade?.(made.id); onClose(); } });
  }
  return (
    <Dialog title={folder ? "Rename folder" : "New folder"} onClose={onClose}>
      <form onSubmit={submit}>
        <label className="block text-xs text-muted-foreground">Folder name<input autoFocus required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Contracts" className={cn(field, "mt-1.5")} /></label>
        {!folder && isOwner ? (
          <label className="mt-4 flex items-start gap-2.5 text-sm text-foreground"><input type="checkbox" checked={ownerOnly} onChange={(e) => setOwnerOnly(e.target.checked)} className="mt-0.5 h-4 w-4 accent-primary" />
            <span>Owners only<span className="block text-xs text-muted-foreground">Admins won&apos;t see this folder or know it exists. It can&apos;t be shared or changed later.</span></span></label>
        ) : null}
        {run.error ? <p role="alert" className="mt-3 text-xs text-destructive">{friendlyError(run.error)}</p> : null}
        <Buttons onClose={onClose} busy={run.isPending} label={folder ? "Rename" : "Create folder"} />
      </form>
    </Dialog>
  );
}

function ShareDialog({ folder, managers, onClose }: { folder: Folder; managers: NonNullable<Vault["managers"]>; onClose: () => void }) {
  const { share } = useVaultMutations();
  const [given, setGiven] = useState<Record<string, boolean>>(Object.fromEntries((folder.managers ?? []).map((m) => [m.user_id, m.can_upload])));
  const toggle = (id: string) => setGiven(({ [id]: had, ...rest }) => (had === undefined ? { ...rest, [id]: false } : rest));
  function submit(event: FormEvent) {
    event.preventDefault();
    share.mutate({ id: folder.id, managers: Object.entries(given).map(([user_id, can_upload]) => ({ user_id, can_upload })) }, { onSuccess: () => { toast.success("Access saved"); onClose(); } });
  }
  return (
    <Dialog title={`Who can open ${folder.name}?`} onClose={onClose}>
      <form onSubmit={submit}>
        <p className="text-xs text-muted-foreground">Owners and Admins always can. Choose any Managers who need it too.</p>
        {managers.length ? (
          <ul className="mt-3 divide-y divide-border">
            {managers.map((m) => (
              <li key={m.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <label className="flex min-w-0 items-center gap-2.5 text-foreground"><input type="checkbox" checked={m.id in given} onChange={() => toggle(m.id)} className="h-4 w-4 accent-primary" /><span className="truncate">{m.name}</span></label>
                {m.id in given ? <select aria-label={`What ${m.name} can do`} value={given[m.id] ? "add" : "read"} onChange={(e) => setGiven((g) => ({ ...g, [m.id]: e.target.value === "add" }))} className="orion-glass-control h-8 rounded-lg px-2 text-xs"><option value="read">Can open</option><option value="add">Can open and add</option></select> : null}
              </li>
            ))}
          </ul>
        ) : <p className="mt-3 text-sm text-foreground">There are no Managers yet.</p>}
        {share.error ? <p role="alert" className="mt-3 text-xs text-destructive">{friendlyError(share.error)}</p> : null}
        <Buttons onClose={onClose} busy={share.isPending} label="Save access" />
      </form>
    </Dialog>
  );
}

// ── a folder ─────────────────────────────────────────────────────────────────
function Files({ folder, vault, onGone }: { folder: Folder; vault: Vault; onGone: () => void }) {
  const files = useFiles(folder.id);
  const { upload, remove, removeFolder } = useVaultMutations();
  const confirm = useConfirm();
  const picker = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [dialog, setDialog] = useState<"rename" | "share" | null>(null);

  async function add(list: FileList | null) {
    const chosen = [...(list ?? [])];
    let added = 0;
    for (const [i, file] of chosen.entries()) {
      if (file.size > vault.max_file) {
        toast.error(`${file.name} is too big. Files can be up to ${fileSize(vault.max_file)}.`);
        continue;
      }
      setProgress(chosen.length > 1 ? `Encrypting ${i + 1} of ${chosen.length}…` : "Encrypting…");
      try {
        await upload.mutateAsync({ folder: folder.id, file });
        added += 1;
      } catch (error) {
        failed(error);
      }
    }
    setProgress(null);
    if (picker.current) picker.current.value = "";
    if (added) toast.success(added === 1 ? "File added" : `${added} files added`);
  }
  async function onDelete(file: VaultFile) {
    if (!(await confirm({ title: `Delete ${file.name}?`, description: "It goes to the bin. An Admin can restore it for 30 days, then it's gone for good.", confirmLabel: "Delete" }))) return;
    remove.mutate(file.id, { onSuccess: () => toast.success("Moved to the bin"), onError: failed });
  }
  async function onDeleteFolder() {
    if (!(await confirm({ title: `Delete the folder ${folder.name}?`, description: "Only an empty folder can be deleted.", confirmLabel: "Delete folder" }))) return;
    removeFolder.mutate(folder.id, { onSuccess: onGone, onError: failed });
  }

  return (
    <section
      className={cn("orion-panel min-w-0 p-4", dragging && "ring-2 ring-primary")}
      onDragOver={(e) => { if (folder.can_upload) { e.preventDefault(); setDragging(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={(e) => { if (folder.can_upload) { e.preventDefault(); setDragging(false); void add(e.dataTransfer.files); } }}
    >
      <header className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold text-foreground">{folder.name}</h2>
          <p className="text-xs text-muted-foreground">{folder.owner_only ? "Only Owners can see this folder" : folder.managers ? (folder.managers.length ? `Owners, Admins and ${folder.managers.map((m) => m.name).join(", ")}` : "Owners and Admins") : folder.can_upload ? "Shared with you: open and add" : "Shared with you: open only"}</p>
        </div>
        {vault.can_manage ? (
          <>
            {folder.owner_only ? null : <button type="button" className={icon} aria-label="Choose who can open this folder" title="Who can open it" onClick={() => setDialog("share")}><Users className="h-4 w-4" /></button>}
            <button type="button" className={icon} aria-label="Rename folder" title="Rename" onClick={() => setDialog("rename")}><Pencil className="h-4 w-4" /></button>
            <button type="button" className={icon} aria-label="Delete folder" title="Delete folder" onClick={onDeleteFolder}><Trash2 className="h-4 w-4" /></button>
          </>
        ) : null}
        {folder.can_upload ? <button type="button" disabled={Boolean(progress)} onClick={() => picker.current?.click()} className="orion-add-widget flex h-8 items-center gap-2 rounded-lg px-3 text-xs font-semibold disabled:opacity-60"><Upload className="h-3.5 w-3.5" />{progress ?? "Add files"}</button> : null}
        <input ref={picker} type="file" multiple hidden aria-label="Choose files" onChange={(e) => void add(e.target.files)} />
      </header>
      {files.isLoading ? <div className="mt-4 h-32 animate-pulse rounded-lg bg-foreground/5" aria-busy="true" />
        : files.isError ? <p role="alert" className="mt-4 text-xs text-destructive">{friendlyError(files.error)}</p>
        : files.data?.length ? (
          <ul className="mt-3 divide-y divide-border" aria-label={`Files in ${folder.name}`}>
            {files.data.map((file) => (
              <li key={file.id} className="flex items-center gap-3 py-2.5">
                <FileText className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <div className="min-w-0 flex-1"><p className="truncate text-sm text-foreground">{file.name}</p><p className="text-xs text-muted-foreground">{fileSize(file.size)} · {file.added_by}, {day(file.added_at)}</p></div>
                <button type="button" className={icon} aria-label={`Download ${file.name}`} title="Download" onClick={() => downloadFile(file).catch(failed)}><Download className="h-4 w-4" /></button>
                {file.can_delete ? <button type="button" className={icon} aria-label={`Delete ${file.name}`} title="Delete" onClick={() => onDelete(file)}><Trash2 className="h-4 w-4" /></button> : null}
              </li>
            ))}
          </ul>
        ) : <p className="mt-4 rounded-lg border border-dashed border-border px-4 py-8 text-center text-xs text-muted-foreground">{folder.can_upload ? `No files yet. Drop some here, or choose Add files. Up to ${fileSize(vault.max_file)} each.` : "No files yet."}</p>}
      {dialog === "rename" ? <FolderDialog folder={folder} isOwner={false} onClose={() => setDialog(null)} /> : null}
      {dialog === "share" ? <ShareDialog folder={folder} managers={vault.managers ?? []} onClose={() => setDialog(null)} /> : null}
    </section>
  );
}

function Bin({ folders }: { folders: Folder[] }) {
  const bin = useBin();
  const { restore } = useVaultMutations();
  const where = new Map(folders.map((f) => [f.id, f.name]));
  return (
    <section className="orion-panel p-4"><h2 className="text-sm font-semibold text-foreground">Bin</h2><p className="text-xs text-muted-foreground">Deleted files stay here for 30 days, then they&apos;re removed for good.</p>
      {bin.isLoading ? <div className="mt-4 h-24 animate-pulse rounded-lg bg-foreground/5" aria-busy="true" /> : bin.isError ? <p role="alert" className="mt-4 text-xs text-destructive">{friendlyError(bin.error)}</p> : bin.data?.length ? (
        <ul className="mt-3 divide-y divide-border">{bin.data.map((f) => <li key={f.id} className="flex items-center gap-3 py-2.5"><div className="min-w-0 flex-1"><p className="truncate text-sm text-foreground">{f.name}</p><p className="text-xs text-muted-foreground">From {where.get(f.folder_id)} · deleted by {f.deleted_by ?? "a former member"} · gone on {f.gone_on ? day(f.gone_on) : ""}</p></div>
          <button type="button" disabled={restore.isPending} onClick={() => restore.mutate(f.id, { onSuccess: () => toast.success("Restored"), onError: failed })} className="orion-glass-control flex h-8 items-center gap-2 rounded-lg px-3 text-xs"><RotateCcw className="h-3.5 w-3.5" />Restore</button></li>)}</ul>
      ) : <p className="mt-4 text-xs text-muted-foreground">The bin is empty.</p>}
    </section>
  );
}

const ACTED: Record<string, (a: Activity) => string> = {
  unlocked: () => "opened the vault",
  unlock_failed: () => "failed to confirm who they are",
  refused: (a) => (a.about ? `was refused: ${a.about}` : "was refused entry"),
  uploaded: (a) => `added ${a.about}`,
  downloaded: (a) => `downloaded ${a.about}`,
  deleted: (a) => `deleted ${a.about}`,
  restored: (a) => `restored ${a.about}`,
  folder_created: (a) => `made the folder ${a.about}`,
  folder_renamed: (a) => `renamed the folder ${a.about}`,
  folder_deleted: () => "deleted a folder",
  shared: (a) => (a.with?.length ? `shared ${a.about} with ${a.with.join(", ")}` : `stopped sharing ${a.about}`),
};

function ActivityList() {
  const [page, setPage] = useState(0);
  const log = useActivity(page);
  const pages = Math.max(1, Math.ceil((log.data?.total ?? 0) / ACTIVITY_PAGE));
  const button = "rounded-lg border border-border px-3 py-1.5 text-foreground disabled:opacity-40";
  return (
    <section className="orion-panel p-4"><h2 className="text-sm font-semibold text-foreground">Activity</h2>
      {log.isLoading ? <div className="mt-4 h-40 animate-pulse rounded-lg bg-foreground/5" aria-busy="true" /> : log.isError ? <p role="alert" className="mt-4 text-xs text-destructive">{friendlyError(log.error)}</p> : (
        <ul className="mt-2 divide-y divide-border">{log.data?.items.map((a) => (
          <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-x-4 py-2.5 text-sm">
            <span className={cn("min-w-0 break-words text-muted-foreground", (a.action === "refused" || a.action === "unlock_failed") && "text-destructive")}><span className="font-medium text-foreground">{a.by}</span> {ACTED[a.action]?.(a) ?? a.action}</span>
            <time dateTime={a.at} className="text-xs text-muted-foreground tabular-nums">{new Date(a.at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</time>
          </li>))}</ul>
      )}
      {pages > 1 ? <footer className="mt-3 flex items-center justify-end gap-3 text-xs text-muted-foreground"><button type="button" className={button} disabled={page === 0} onClick={() => setPage(page - 1)}>Newer</button>Page {page + 1} of {pages}<button type="button" className={button} disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Older</button></footer> : null}
    </section>
  );
}

// ── inside ───────────────────────────────────────────────────────────────────
function Inside({ until }: { until: number }) {
  const vault = useVault();
  const me = useMe().data;
  const lock = useTicket((state) => state.lock);
  const [view, setView] = useState<string | null>(null); // a folder id, "bin" or "activity"
  const [creating, setCreating] = useState(false);
  const [left, setLeft] = useState(15);

  useEffect(() => {
    const tick = () => { const ms = until - Date.now(); if (ms <= 0) lock(); else setLeft(Math.ceil(ms / 60_000)); };
    tick();
    const id = window.setInterval(tick, 5_000);
    return () => window.clearInterval(id);
  }, [until, lock]);

  if (vault.isLoading) return <div className="orion-panel h-64 animate-pulse" aria-busy="true" />;
  if (vault.isError || !vault.data) return <p role="alert" className="orion-panel p-6 text-center text-sm text-muted-foreground">{friendlyError(vault.error)}</p>;
  const { folders, can_manage, used = 0, quota } = vault.data;
  const current = folders.find((f) => f.id === view) ?? (view === "bin" || view === "activity" ? null : folders[0] ?? null);
  const item = (active: boolean) => cn("flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition", active ? "bg-foreground/10 font-medium text-foreground" : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground");
  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-xl font-semibold tracking-tight text-foreground">Secure Vault</h1><p className="mt-0.5 text-xs text-muted-foreground">Every file is encrypted with its own key. Locks in {left} {left === 1 ? "minute" : "minutes"}.</p></div>
        <button type="button" onClick={lock} className="orion-glass-control flex h-8 items-center gap-2 rounded-lg px-3 text-xs"><Lock className="h-3.5 w-3.5" />Lock now</button>
      </header>
      <div className="grid gap-3 lg:grid-cols-[15rem_minmax(0,1fr)]">
        <nav aria-label="Vault" className="orion-panel self-start p-2">
          <ul>{folders.map((f) => <li key={f.id}><button type="button" aria-current={current?.id === f.id ? "page" : undefined} onClick={() => setView(f.id)} className={item(current?.id === f.id)}>{f.owner_only ? <Crown className="h-4 w-4 shrink-0 text-amber-500" aria-label="Owners only" /> : <FolderIcon className="h-4 w-4 shrink-0" aria-hidden="true" />}<span className="min-w-0 flex-1 truncate">{f.name}</span><span className="text-xs tabular-nums opacity-70">{f.files}</span></button></li>)}</ul>
          {can_manage ? (
            <>
              <button type="button" onClick={() => setCreating(true)} className={cn(item(false), "text-primary hover:text-primary")}><FolderPlus className="h-4 w-4" />New folder</button>
              <div className="my-2 h-px bg-border" />
              <button type="button" aria-current={view === "bin" ? "page" : undefined} onClick={() => setView("bin")} className={item(view === "bin")}><Trash2 className="h-4 w-4" />Bin</button>
              <button type="button" aria-current={view === "activity" ? "page" : undefined} onClick={() => setView("activity")} className={item(view === "activity")}><History className="h-4 w-4" />Activity</button>
              {quota ? <p className="px-3 pb-1 pt-3 text-xs text-muted-foreground">{fileSize(used)} of {fileSize(quota)} used<span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-foreground/10"><span className="block h-full bg-primary" style={{ width: `${Math.min(100, (100 * used) / quota)}%` }} /></span></p> : null}
            </>
          ) : null}
        </nav>
        {view === "bin" && can_manage ? <Bin folders={folders} /> : view === "activity" && can_manage ? <ActivityList />
          : current ? <Files key={current.id} folder={current} vault={vault.data} onGone={() => setView(null)} />
          : <EmptyState icon={FolderIcon} title="No folders yet" description="Make a folder for the documents only a few people should see." action={can_manage ? { label: "New folder", onClick: () => setCreating(true) } : undefined} />}
      </div>
      {creating ? <FolderDialog isOwner={me?.level === OWNER} onClose={() => setCreating(false)} onMade={setView} /> : null}
    </div>
  );
}

/** Set before sending someone here to unlock, so they go straight back afterwards. */
export const VAULT_RETURN_KEY = "orion:vault-return";

export function VaultWorkspace() {
  const { ticket, load } = useTicket();
  const router = useRouter();
  useEffect(() => { load(); }, [load]);
  // Unlocked for another page (e.g. a Vault document on the Company page): go back there.
  useEffect(() => {
    if (!ticket) return;
    let back: string | null = null;
    try {
      back = sessionStorage.getItem(VAULT_RETURN_KEY);
      sessionStorage.removeItem(VAULT_RETURN_KEY);
    } catch {
      /* storage blocked: stay here */
    }
    if (back && back.startsWith("/") && !back.startsWith("//")) router.replace(back);
  }, [ticket, router]);
  return ticket ? <Inside until={ticket.until} /> : <Locked />;
}
