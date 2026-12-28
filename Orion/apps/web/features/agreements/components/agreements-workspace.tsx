"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Ban, CheckCircle2, Clock3, Download, Eraser, FileSignature, Loader2, Lock, PenLine, Pencil, ShieldCheck, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";

import { usePeople, useTeams } from "@/features/team/api";
import { useConfirm } from "@/shared/components/ui/confirm-dialog";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";
import { downloadSignedCopy, useAgreement, useAgreementFile, useAgreementMutations, useAgreements, useSignatureImages, type Agreement, type AgreementDetail, type Audience, type Signer } from "../api";

const field = "orion-glass-control h-10 w-full rounded-lg px-3 text-sm text-foreground outline-none focus:border-primary/45";
const HAND = '"Segoe Script", "Brush Script MT", "Lucida Handwriting", cursive';
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** "5 h 12 min left", recounted every half minute. */
function useTimeLeft(closesAt: string | undefined, open: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, [open]);
  if (!closesAt || !open) return "";
  const mins = Math.max(0, Math.round((new Date(closesAt).getTime() - now) / 60_000));
  return mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min left` : `${mins} min left`;
}

/** Makes a block reach the bottom of the window, whatever sits above it, at any zoom or window size. */
function useFillHeight<T extends HTMLElement>(gap = 16, least = 300) {
  const [el, ref] = useState<T | null>(null);
  const [fit, setFit] = useState<{ height?: number; marginBottom?: number }>({});
  useEffect(() => {
    if (!el) return;
    const measure = () => {
      const box = el.getBoundingClientRect();
      // The app can be drawn smaller or larger than life (its density setting): work in the block's own units.
      const scale = el.offsetHeight ? box.height / el.offsetHeight : 1;
      // The page keeps empty space under its content. The block reaches down into it (a negative
      // margin of the same size), so there is no dead band below and still nothing for the page to scroll.
      let under = 0;
      for (let up = el.parentElement; up && up !== document.documentElement; up = up.parentElement) {
        const style = getComputedStyle(up);
        under += ((parseFloat(style.paddingBottom) || 0) + (parseFloat(style.borderBottomWidth) || 0)) * (scale || 1);
      }
      setFit({ height: Math.max(least, Math.floor((window.innerHeight - box.top - gap) / (scale || 1))), marginBottom: -Math.floor(under / (scale || 1)) });
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [el, gap, least]);
  return [ref, fit] as const;
}

function StateBadge({ a }: { a: Agreement }) {
  const [label, cls] = a.state === "complete" ? ["Everyone signed", "bg-success/10 text-success"] : a.state === "open" ? ["Open for signing", "bg-primary/10 text-primary"] : ["Closed", "bg-foreground/10 text-muted-foreground"];
  return <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-xs font-medium", cls)}>{label}</span>;
}

function Progress({ signed, total }: { signed: number; total: number }) {
  return (
    <div>
      <div className="flex items-baseline justify-between text-xs text-muted-foreground"><span><b className="text-sm text-foreground">{signed}</b> of {total} signed</span><span>{total ? Math.round((signed / total) * 100) : 0}%</span></div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-foreground/10" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={signed}><div className="h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${total ? (signed / total) * 100 : 0}%` }} /></div>
    </div>
  );
}

export function AgreementsWorkspace() {
  const router = useRouter();
  const openId = useSearchParams().get("open");
  const list = useAgreements();
  const [uploading, setUploading] = useState(false);
  const open = (id: string | null) => router.push(id ? `/agreements?open=${id}` : "/agreements");

  if (openId) return <AgreementView id={openId} onBack={() => open(null)} />;
  const items = list.data?.items ?? [];
  const mine = items.filter((a) => a.asked_me && !a.my_signed_at && a.state === "open").length;
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Agreements</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Documents to sign. Each is open for 24 hours, and a signature can’t be changed once made.</p>
        </div>
        {list.data?.can_upload ? <button type="button" onClick={() => setUploading(true)} className="orion-add-widget inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold"><Upload className="h-4 w-4" aria-hidden="true" />Upload an agreement</button> : null}
      </header>
      {mine ? <p role="status" className="flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-4 py-3 text-sm text-foreground"><PenLine className="h-4 w-4 text-primary" aria-hidden="true" />{mine === 1 ? "One agreement is waiting for your signature." : `${mine} agreements are waiting for your signature.`}</p> : null}
      {list.error ? <p role="alert" className="orion-panel p-6 text-center text-sm text-muted-foreground">{friendlyError(list.error)}</p> : null}
      {list.isLoading ? <div className="orion-panel h-40 animate-pulse" aria-busy="true" aria-label="Loading agreements" /> : null}
      {list.data && !items.length ? (
        <div className="orion-panel grid min-h-56 place-items-center p-6 text-center">
          <div className="max-w-sm"><FileSignature className="mx-auto h-7 w-7 text-primary" aria-hidden="true" /><h2 className="mt-3 text-sm font-semibold text-foreground">No agreements yet</h2><p className="mt-1 text-sm text-muted-foreground">{list.data.can_upload ? "Upload a Word document and choose who signs it. They are told at once." : "When you are asked to sign one, it shows here."}</p></div>
        </div>
      ) : null}
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {items.map((a) => <li key={a.id}><AgreementCard a={a} manages={Boolean(list.data?.can_upload)} onOpen={() => open(a.id)} /></li>)}
      </ul>
      {uploading ? <UploadDialog onClose={() => setUploading(false)} onDone={(id) => { setUploading(false); open(id); }} /> : null}
    </div>
  );
}

function AgreementCard({ a, manages, onOpen }: { a: Agreement; manages: boolean; onOpen: () => void }) {
  const left = useTimeLeft(a.closes_at, a.state === "open");
  const waiting = a.asked_me && !a.my_signed_at && a.state === "open";
  const locked = Boolean(a.my_signed_at) && !manages;
  return (
    <button type="button" onClick={onOpen} className={cn("orion-panel flex h-full w-full flex-col gap-3 p-4 text-left transition hover:border-primary/40", waiting && "border-primary/40", locked && "opacity-55 saturate-50 hover:border-border")}>
      <span className="flex items-start justify-between gap-2"><span className="min-w-0"><b className="block truncate text-sm text-foreground">{a.title}</b><span className="block truncate text-xs text-muted-foreground">{a.audience} · {when(a.created_at)}</span></span><StateBadge a={a} /></span>
      <Progress signed={a.signed} total={a.total} />
      <span className="mt-auto flex items-center justify-between text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">{a.state === "open" ? <><Clock3 className="h-3.5 w-3.5" aria-hidden="true" />{left}</> : a.state === "complete" ? <><CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />All signatures in</> : <><Lock className="h-3.5 w-3.5" aria-hidden="true" />Signing closed</>}</span>
        {waiting ? <span className="rounded-full bg-primary px-2.5 py-1 font-semibold text-primary-foreground">Sign now</span> : a.my_signed_at ? <span className="flex items-center gap-1 text-success">{locked ? <Lock className="h-3.5 w-3.5" aria-hidden="true" /> : <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />}{locked ? "Signed · locked" : "You signed"}</span> : null}
      </span>
    </button>
  );
}

function UploadDialog({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const { upload } = useAgreementMutations();
  const teams = useTeams().data ?? [];
  const people = usePeople().data ?? [];
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<Audience["kind"]>("everyone");
  const [teamId, setTeamId] = useState("");
  const [ids, setIds] = useState<string[]>([]);
  const audience: Audience | null = kind === "everyone" ? { kind } : kind === "team" ? (teamId ? { kind, teamId } : null) : ids.length ? { kind, ids } : null;
  const bad = file && !/\.docx$/i.test(file.name) ? "Only Word documents (.docx) can be used" : file && file.size > 10 * 1024 * 1024 ? "Agreements can be up to 10 MB" : "";
  const ready = Boolean(file && !bad && title.trim() && audience && !upload.isPending);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="agreement-upload-title">
      <form onSubmit={(e) => { e.preventDefault(); if (ready && file && audience) upload.mutate({ file, title: title.trim(), audience }, { onSuccess: (made) => { toast.success(`Uploaded. The document names ${made.named ?? 0} of the ${made.total} asked; only they can sign`); onDone(made.id); }, onError: (error) => toast.error(friendlyError(error)) }); }} className="orion-solid flex max-h-[90dvh] w-full max-w-lg flex-col rounded-2xl shadow-floating">
        <header className="flex items-center justify-between border-b border-border px-5 py-4"><h2 id="agreement-upload-title" className="text-sm font-semibold text-foreground">Upload an agreement</h2><button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/5"><X className="h-4 w-4" /></button></header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          <label className="block text-xs text-muted-foreground">Word document (.docx)
            <input type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" onChange={(e) => { const f = e.target.files?.[0] ?? null; setFile(f); if (f && !title) setTitle(f.name.replace(/\.docx$/i, "")); }} className="mt-1.5 block w-full text-sm text-foreground file:mr-3 file:rounded-lg file:border-0 file:bg-primary/15 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-primary" />
            {bad ? <span role="alert" className="mt-1 block text-destructive">{bad}</span> : null}
          </label>
          <label className="block text-xs text-muted-foreground">Title<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} placeholder="Employment agreement 2027" className={cn(field, "mt-1.5")} /></label>
          <fieldset>
            <legend className="text-xs text-muted-foreground">Who signs it</legend>
            <div role="group" className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg bg-foreground/[0.04] p-1">
              {([["everyone", "Everyone"], ["team", "A team"], ["people", "Chosen people"]] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={kind === value} onClick={() => setKind(value)} className={cn("h-8 rounded-md text-xs", kind === value ? "bg-primary/15 font-semibold text-primary" : "text-muted-foreground hover:text-foreground")}>{label}</button>)}
            </div>
            {kind === "team" ? <select value={teamId} onChange={(e) => setTeamId(e.target.value)} aria-label="Team" className={cn(field, "mt-2")}><option value="">Choose a team</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name} · {t.members.length}</option>)}</select> : null}
            {kind === "people" ? (
              <ul className="mt-2 max-h-48 space-y-0.5 overflow-y-auto rounded-lg border border-border p-1.5">
                {people.map((person) => <li key={person.id}><label className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-foreground hover:bg-foreground/[0.04]"><input type="checkbox" checked={ids.includes(person.id)} onChange={(e) => setIds((all) => (e.target.checked ? [...all, person.id] : all.filter((x) => x !== person.id)))} className="h-4 w-4 accent-[var(--color-primary)]" />{person.name}</label></li>)}
              </ul>
            ) : null}
          </fieldset>
          <p className="rounded-lg border border-border bg-foreground/[0.03] px-3 py-2.5 text-xs text-muted-foreground">They are told at once, in ORION and by email, and have <b className="text-foreground">24 hours</b> to sign. After upload the document can’t be edited or replaced by anyone: the only thing that can be added is each person’s own signature. <b className="text-foreground">Only people the document names can sign</b>, and each signature goes beside that person’s name.</p>
        </div>
        <footer className="flex justify-end gap-2 border-t border-border p-4"><button type="button" onClick={onClose} className="orion-glass-control h-10 rounded-lg px-4 text-sm text-foreground">Cancel</button><button type="submit" disabled={!ready} className="orion-add-widget inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold disabled:opacity-50">{upload.isPending ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Upload className="h-4 w-4" aria-hidden="true" />}Upload and ask them to sign</button></footer>
      </form>
    </div>
  );
}

const squash = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

/**
 * The document, drawn as Word lays it out, to read: nothing in it can be typed
 * into or changed. Each signature is shown beside the signer's name where the
 * document writes it. That is drawn on this page only; the file is not touched.
 */
function Paper({ id, signers, images }: { id: string; signers: Signer[]; images: Record<string, string> }) {
  const file = useAgreementFile(id);
  const host = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState<"no" | "yes" | "failed">("no");
  useEffect(() => {
    const el = host.current;
    if (!file.data || !el) return;
    let live = true;
    void import("docx-preview")
      .then(({ renderAsync }) => renderAsync(file.data.slice(0), el, undefined, { className: "docx", inWrapper: true, ignoreLastRenderedPageBreak: true, useBase64URL: true, renderComments: false, renderChanges: false }))
      .then(() => {
        if (!live) return;
        el.querySelectorAll("a").forEach((link) => link.removeAttribute("href")); // to read, not to follow
        el.querySelectorAll("script, iframe, object, embed, form, input, textarea, button").forEach((node) => node.remove());
        setDrawn("yes");
      })
      .catch(() => { if (live) setDrawn("failed"); });
    return () => { live = false; el.replaceChildren(); setDrawn("no"); };
  }, [file.data]);
  useEffect(() => {
    const el = host.current;
    if (drawn !== "yes" || !el) return;
    el.querySelectorAll("[data-orion-signature]").forEach((node) => node.remove());
    const lines = Array.from(el.querySelectorAll<HTMLElement>("p"));
    for (const s of signers) {
      if (!s.signed_at || !s.mention) continue;
      const want = squash(s.mention);
      const line = lines.findLast((p) => squash(p.textContent ?? "").includes(want));
      if (!line) continue;
      const mark = document.createElement("span");
      mark.dataset.orionSignature = s.user_id;
      mark.title = `Signed by ${s.name}`;
      mark.style.cssText = "display:inline-block;margin-left:14px;vertical-align:middle;line-height:1;white-space:nowrap;";
      const image = images[s.user_id];
      if (s.kind === "drawn" && image?.startsWith("data:image/png;base64,")) {
        const img = document.createElement("img");
        img.src = image;
        img.alt = `Signature of ${s.name}`;
        img.style.cssText = "height:38px;width:auto;vertical-align:middle;mix-blend-mode:multiply;";
        mark.append(img);
      } else if (s.kind === "typed") {
        mark.textContent = s.typed_name ?? s.name;
        mark.style.cssText += `font-family:${HAND};font-size:24px;font-style:italic;color:#1f3a8a;`;
      } else continue;
      line.append(mark);
    }
  }, [drawn, signers, images]);
  if (file.error) return <div role="alert" className="grid h-full place-items-center p-6 text-center text-sm text-muted-foreground">{friendlyError(file.error)}</div>;
  return (
    <div className="relative h-full">
      {drawn === "no" ? <div className="absolute inset-0 animate-pulse bg-foreground/[0.04]" aria-busy="true" aria-label="Opening the document" /> : null}
      {drawn === "failed" ? <div role="alert" className="absolute inset-0 grid place-items-center p-6 text-center text-sm text-muted-foreground">This document couldn’t be shown here. Its text and signatures are unaffected.</div> : null}
      <div ref={host} aria-label="The agreement, to read" className="h-full select-text overflow-auto [&_.docx-wrapper]:min-h-full [&_.docx-wrapper]:!bg-[#e9eaee] [&_.docx-wrapper]:!p-5 [&_section.docx]:!shadow-md" />
    </div>
  );
}

function AgreementView({ id, onBack }: { id: string; onBack: () => void }) {
  const one = useAgreement(id);
  const a = one.data;
  const images = useSignatureImages(id, a?.signed ?? 0).data ?? {};
  const { check, close, remove } = useAgreementMutations();
  const confirm = useConfirm();
  const [signing, setSigning] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const left = useTimeLeft(a?.closes_at, a?.state === "open");
  const [frame, fit] = useFillHeight<HTMLDivElement>();
  if (one.error) return <div role="alert" className="orion-panel mx-auto max-w-xl p-6 text-center text-sm text-muted-foreground">This agreement isn’t yours to see, or it no longer exists. <button type="button" onClick={onBack} className="text-primary">Back to agreements</button></div>;
  if (!a) return <div className="orion-panel h-72 animate-pulse" aria-busy="true" aria-label="Loading the agreement" />;
  const canSign = a.asked_me && !a.my_signed_at && a.state === "open";
  // Once someone has signed, it is done for them: faded, and locked against anything further.
  const locked = Boolean(a.my_signed_at) && !a.can_manage;
  return (
    <div ref={frame} style={fit} className="flex min-h-0 flex-col gap-3 overflow-hidden">
      <header className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={onBack} aria-label="Back to agreements" className="orion-glass-control grid h-9 w-9 place-items-center rounded-lg text-foreground"><ArrowLeft className="h-4 w-4" /></button>
        <div className="min-w-0 flex-1"><h1 className="truncate text-lg font-semibold text-foreground">{a.title}</h1><p className="truncate text-xs text-muted-foreground">Uploaded by {a.uploaded_by || "someone"} on {when(a.created_at)} · {a.audience}</p></div>
        <StateBadge a={a} />
      </header>
      <div className="grid min-h-0 flex-1 grid-rows-[minmax(0,3fr)_minmax(0,2fr)] gap-3 lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-1">
        <section aria-label="The document" className="orion-panel flex min-h-0 flex-col overflow-hidden p-0">
          {locked ? (
            <p role="status" className="flex shrink-0 items-center gap-2 border-b border-border bg-foreground/[0.04] px-4 py-2.5 text-sm text-foreground">
              <Lock className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              <span><b>Signed and locked.</b> You signed this on {when(a.my_signed_at ?? "")}. You can scroll through it and download your signed copy; nothing more can be done to it.</span>
            </p>
          ) : null}
          {/* Faded once signed, but it still scrolls: they can read it and see their signature in place. */}
          <div className={cn("min-h-0 flex-1 transition-[opacity,filter] duration-500", locked && "select-none opacity-50 grayscale-[0.7]")}><Paper id={id} signers={a.signers} images={images} /></div>
        </section>
        <aside aria-label="Signatures" className="orion-panel flex min-h-0 flex-col gap-4 overflow-hidden p-4">
          <Progress signed={a.signed} total={a.total} />
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">{a.state === "open" ? <><Clock3 className="h-3.5 w-3.5 text-primary" aria-hidden="true" />{left} · closes {when(a.closes_at)}</> : a.state === "complete" ? <><CheckCircle2 className="h-3.5 w-3.5 text-success" aria-hidden="true" />Everyone asked has signed</> : <><Lock className="h-3.5 w-3.5" aria-hidden="true" />Signing closed {when(a.closes_at)}</>}</p>
          {canSign && a.names_me !== "no" ? (
            <button
              type="button"
              disabled={check.isPending}
              onClick={() => {
                if (a.names_me === "yes") return setSigning(true);
                // The exact search didn't find their name: Nova reads the lines that come close.
                check.mutate(a.id, { onSuccess: (found) => { if (found.named) setSigning(true); }, onError: (error) => toast.error(friendlyError(error)) });
              }}
              className="orion-add-widget inline-flex h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold disabled:opacity-70"
            >{check.isPending ? <><Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />Nova is looking for your name…</> : <><PenLine className="h-4 w-4" aria-hidden="true" />Sign this agreement</>}</button>
          ) : null}
          {a.asked_me && !a.my_signed_at && a.names_me === "no" ? <p role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-foreground"><Ban className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" /><span>This agreement doesn’t name you, so you can’t sign it. Only the people it names can.</span></p> : null}
          {a.my_signed_at ? <p role="status" className="flex items-center gap-2 rounded-lg border border-success/25 bg-success/10 px-3 py-2.5 text-sm text-foreground"><CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />You signed on {when(a.my_signed_at)}.</p> : null}
          {a.asked_me && !a.my_signed_at && a.state !== "open" ? <p role="status" className="rounded-lg border border-border bg-foreground/[0.03] px-3 py-2.5 text-sm text-muted-foreground">Signing closed before you signed.</p> : null}
          <ul className={cn("-mr-2 min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain pr-2", locked && "opacity-70")} aria-live="polite" aria-label="Who signs">
            {a.signers.map((s) => (
              <li key={s.user_id} className={cn("rounded-xl border px-3 py-2.5", s.signed_at ? "border-success/25" : "border-border")}>
                <div className="flex items-center justify-between gap-2"><span className="truncate text-sm font-medium text-foreground">{s.name}{s.me ? " (you)" : ""}</span>{s.signed_at ? <span className="flex shrink-0 items-center gap-1 text-xs text-success"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />Signed</span> : <span className="shrink-0 text-xs text-muted-foreground">{s.names !== "yes" ? "Not named in it" : a.state === "open" ? "Waiting" : "Did not sign"}</span>}</div>
                {!s.signed_at && s.mention ? <p className="mt-1 truncate text-xs text-muted-foreground">Named as “{s.mention}”</p> : null}
                {s.signed_at ? (
                  <div className="mt-2 rounded-lg bg-white px-3 py-2">
                    {/* eslint-disable-next-line @next/next/no-img-element -- a signature held as data, not an optimisable asset */}
                    {s.kind === "drawn" ? (images[s.user_id]?.startsWith("data:image/png;base64,") ? <img src={images[s.user_id]} alt={`Signature of ${s.name}`} className="h-14 w-auto max-w-full object-contain" /> : <div className="h-14" />) : <p className="truncate text-2xl leading-[3.5rem] text-neutral-900" style={{ fontFamily: HAND }}>{s.typed_name}</p>}
                    <p className="border-t border-neutral-200 pt-1 text-[11px] text-neutral-500">{when(s.signed_at)}</p>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
          <div className="shrink-0 space-y-2 border-t border-border pt-3">
            <button type="button" disabled={!a.signed || saving} onClick={() => { setSaving(true); void downloadSignedCopy(a).catch((error) => toast.error(friendlyError(error))).finally(() => setSaving(false)); }} className="orion-glass-control inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg px-3 text-xs text-foreground disabled:opacity-50"><Download className="h-3.5 w-3.5" aria-hidden="true" />Download the signed copy</button>
            {a.can_manage && a.state === "open" ? <button type="button" onClick={async () => { if (await confirm({ title: "Close signing now?", description: "Nobody else will be able to sign this agreement. This can't be undone.", confirmLabel: "Close signing" })) close.mutate(a.id, { onError: (error) => toast.error(friendlyError(error)) }); }} className="orion-glass-control inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg px-3 text-xs text-foreground"><Lock className="h-3.5 w-3.5" aria-hidden="true" />Close signing now</button> : null}
            {a.can_manage ? (
              <div className="grid grid-cols-2 gap-2">
                <button type="button" onClick={() => setEditing(true)} className="orion-glass-control inline-flex h-9 items-center justify-center gap-2 rounded-lg px-3 text-xs text-foreground"><Pencil className="h-3.5 w-3.5" aria-hidden="true" />Edit</button>
                <button type="button" onClick={async () => { if (await confirm({ title: `Remove “${a.title}”?`, description: a.signed ? `${a.signed} ${a.signed === 1 ? "person has" : "people have"} signed it. Removing it deletes the document and every signature on it, for everyone. Download the signed copy first if you need it. This can't be undone.` : "The document is deleted for everyone it was sent to. This can't be undone.", confirmLabel: "Remove agreement" })) remove.mutate(a.id, { onSuccess: () => { toast.success("Agreement removed"); onBack(); }, onError: (error) => toast.error(friendlyError(error)) }); }} className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-destructive/30 px-3 text-xs text-destructive hover:bg-destructive/10"><Trash2 className="h-3.5 w-3.5" aria-hidden="true" />Remove</button>
              </div>
            ) : null}
            <p className="flex items-start gap-1.5 text-[11px] leading-snug text-muted-foreground"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span>The document can’t be edited. Fingerprint of what is being signed: <span className="break-all font-mono">{a.sha256.slice(0, 16)}…</span></span></p>
          </div>
        </aside>
      </div>
      {signing ? <SignDialog a={a} onClose={() => setSigning(false)} /> : null}
      {editing ? <EditDialog a={a} onClose={() => setEditing(false)} /> : null}
    </div>
  );
}

/** What an Admin or Owner can change: the title, who is asked, and how long it stays open. Not the document. */
function EditDialog({ a, onClose }: { a: AgreementDetail; onClose: () => void }) {
  const { edit } = useAgreementMutations();
  const people = usePeople().data ?? [];
  const [title, setTitle] = useState(a.title);
  const [off, setOff] = useState<string[]>([]);
  const [add, setAdd] = useState<string[]>([]);
  const [extend, setExtend] = useState(false);
  const asked = new Set(a.signers.map((s) => s.user_id));
  const others = people.filter((person) => !asked.has(person.id));
  const left = a.signers.length - off.length + add.length;
  const changed = title.trim() !== a.title || off.length > 0 || add.length > 0 || extend;
  const flip = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="agreement-edit-title">
      <form onSubmit={(e) => { e.preventDefault(); if (!changed || !title.trim() || left < 1 || edit.isPending) return; edit.mutate({ id: a.id, title: title.trim(), add, remove: off, extend }, { onSuccess: () => { toast.success("Saved"); onClose(); }, onError: (error) => toast.error(friendlyError(error)) }); }} className="orion-solid flex max-h-[90dvh] w-full max-w-lg flex-col rounded-2xl shadow-floating">
        <header className="flex items-center justify-between border-b border-border px-5 py-4"><h2 id="agreement-edit-title" className="text-sm font-semibold text-foreground">Edit this agreement</h2><button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/5"><X className="h-4 w-4" /></button></header>
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
          <label className="block text-xs text-muted-foreground">Title<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} className={cn(field, "mt-1.5")} /></label>
          <fieldset>
            <legend className="text-xs text-muted-foreground">Asked to sign</legend>
            <ul className="mt-1.5 max-h-44 space-y-0.5 overflow-y-auto rounded-lg border border-border p-1.5">
              {a.signers.map((s) => (
                <li key={s.user_id} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm">
                  <span className={cn("truncate text-foreground", off.includes(s.user_id) && "text-muted-foreground line-through")}>{s.name}</span>
                  {s.signed_at ? <span className="flex shrink-0 items-center gap-1 text-xs text-success"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />Signed, stays</span> : <button type="button" onClick={() => setOff((list) => flip(list, s.user_id))} className="shrink-0 text-xs text-primary hover:underline">{off.includes(s.user_id) ? "Keep" : "Take off"}</button>}
                </li>
              ))}
            </ul>
          </fieldset>
          {others.length ? (
            <fieldset>
              <legend className="text-xs text-muted-foreground">Ask these people as well</legend>
              <ul className="mt-1.5 max-h-40 space-y-0.5 overflow-y-auto rounded-lg border border-border p-1.5">
                {others.map((person) => <li key={person.id}><label className="flex cursor-pointer items-center gap-2.5 rounded-md px-2 py-1.5 text-sm text-foreground hover:bg-foreground/[0.04]"><input type="checkbox" checked={add.includes(person.id)} onChange={() => setAdd((list) => flip(list, person.id))} className="h-4 w-4 accent-[var(--color-primary)]" />{person.name}</label></li>)}
              </ul>
            </fieldset>
          ) : null}
          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border px-3 py-2.5 text-sm text-foreground"><input type="checkbox" checked={extend} onChange={(e) => setExtend(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--color-primary)]" /><span>Give 24 more hours<span className="block text-xs text-muted-foreground">{a.state === "open" ? "Signing stays open for 24 hours from now." : "Signing opens again for 24 hours from now."} Those who haven’t signed are told.</span></span></label>
          {left < 1 ? <p role="alert" className="text-xs text-destructive">At least one person has to be asked to sign.</p> : null}
          <p className="flex items-start gap-1.5 text-xs text-muted-foreground"><ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />The document itself and the signatures already on it can’t be edited. To change the document, remove this agreement and upload the new one.</p>
        </div>
        <footer className="flex justify-end gap-2 border-t border-border p-4"><button type="button" onClick={onClose} className="orion-glass-control h-10 rounded-lg px-4 text-sm text-foreground">Cancel</button><button type="submit" disabled={!changed || !title.trim() || left < 1 || edit.isPending} className="orion-add-widget inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold disabled:opacity-50">{edit.isPending ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}Save changes</button></footer>
      </form>
    </div>
  );
}

function SignDialog({ a, onClose }: { a: AgreementDetail; onClose: () => void }) {
  const { sign } = useAgreementMutations();
  const me = useMemo(() => a.signers.find((s) => s.me), [a.signers]);
  const mine = me?.name ?? "";
  const [kind, setKind] = useState<"drawn" | "typed">("drawn");
  const [name, setName] = useState(mine);
  const [agreed, setAgreed] = useState(false);
  const [drawn, setDrawn] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pen = useRef(false);

  const clear = () => {
    const c = canvas.current, ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    setDrawn(false);
  };
  useEffect(() => { if (kind === "drawn") clear(); }, [kind]);
  const at = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const c = e.currentTarget, box = c.getBoundingClientRect();
    return [((e.clientX - box.left) * c.width) / box.width, ((e.clientY - box.top) * c.height) / box.height] as const;
  };
  const down = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const ctx = e.currentTarget.getContext("2d");
    if (!ctx) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pen.current = true;
    ctx.lineWidth = 2.6; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#111827";
    ctx.beginPath();
    ctx.moveTo(...at(e));
  };
  const move = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const ctx = e.currentTarget.getContext("2d");
    if (!pen.current || !ctx) return;
    ctx.lineTo(...at(e));
    ctx.stroke();
    setDrawn(true);
  };
  const ready = agreed && !sign.isPending && (kind === "drawn" ? drawn : name.trim().length >= 2);
  const submit = () => {
    if (!ready) return;
    const image = kind === "drawn" ? canvas.current?.toDataURL("image/png") : undefined;
    sign.mutate({ id: a.id, kind, name: kind === "typed" ? name.trim() : undefined, image, agreed }, { onSuccess: () => { toast.success("Signed. It shows to everyone on this agreement now"); onClose(); }, onError: (error) => toast.error(friendlyError(error)) });
  };
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="agreement-sign-title">
      <div className="orion-solid w-full max-w-lg rounded-2xl shadow-floating">
        <header className="flex items-center justify-between border-b border-border px-5 py-4"><h2 id="agreement-sign-title" className="truncate text-sm font-semibold text-foreground">Sign “{a.title}”</h2><button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-foreground/5"><X className="h-4 w-4" /></button></header>
        <div className="space-y-4 p-5">
          <div role="group" aria-label="How to sign" className="grid grid-cols-2 gap-1 rounded-lg bg-foreground/[0.04] p-1">
            {([["drawn", "Draw it"], ["typed", "Type it"]] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={kind === value} onClick={() => setKind(value)} className={cn("h-8 rounded-md text-xs", kind === value ? "bg-primary/15 font-semibold text-primary" : "text-muted-foreground hover:text-foreground")}>{label}</button>)}
          </div>
          {kind === "drawn" ? (
            <div>
              <canvas ref={canvas} width={560} height={180} onPointerDown={down} onPointerMove={move} onPointerUp={() => { pen.current = false; }} onPointerCancel={() => { pen.current = false; }} aria-label="Draw your signature here" className="h-[180px] w-full touch-none rounded-xl border border-border bg-white" style={{ cursor: "crosshair" }} />
              <div className="mt-1.5 flex items-center justify-between text-xs text-muted-foreground"><span>Draw with your mouse, finger or pen.</span><button type="button" onClick={clear} className="inline-flex items-center gap-1 hover:text-foreground"><Eraser className="h-3.5 w-3.5" aria-hidden="true" />Clear</button></div>
            </div>
          ) : (
            <div>
              <label className="block text-xs text-muted-foreground">Your name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} className={cn(field, "mt-1.5")} /></label>
              <p className="mt-1 text-xs text-muted-foreground">Only your own name is accepted{me?.mention ? <>. The agreement writes it as “{me.mention}”</> : null}.</p>
              <p className="mt-2 truncate rounded-xl border border-border bg-white px-4 text-3xl leading-[4.5rem] text-neutral-900" style={{ fontFamily: HAND }}>{name.trim() || " "}</p>
            </div>
          )}
          <label className="flex cursor-pointer items-start gap-2.5 text-sm text-foreground"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--color-primary)]" /><span>I have read this agreement and I sign it. I understand my signature goes beside my name{me?.mention ? <> (“{me.mention}”)</> : null} and can’t be changed or taken back.</span></label>
        </div>
        <footer className="flex justify-end gap-2 border-t border-border p-4"><button type="button" onClick={onClose} className="orion-glass-control h-10 rounded-lg px-4 text-sm text-foreground">Not now</button><button type="button" disabled={!ready} onClick={submit} className="orion-add-widget inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold disabled:opacity-50">{sign.isPending ? <Loader2 className="h-4 w-4 animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <PenLine className="h-4 w-4" aria-hidden="true" />}Sign</button></footer>
      </div>
    </div>
  );
}
