"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Download, FileQuestion, Loader2, X, ZoomIn, ZoomOut } from "lucide-react";
import { toast } from "sonner";

import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";
import { downloadSessionFile, fetchSessionFile, type SessionFile } from "../api";
import { readXlsx, type Sheet } from "./read-xlsx";

/**
 * Opens a session document inside ORION instead of downloading it.
 *
 * The API always answers with application/octet-stream (so a document can never
 * run as a page on the API's origin). Here the bytes are re-typed from the file
 * extension and shown with the browser's own viewers. Anything that could carry
 * script is kept inert: SVG only ever goes in an <img>, HTML is shown as text,
 * and Word documents are converted to plain markup and rendered in a sandboxed
 * frame with scripts off.
 */

type Kind = "pdf" | "image" | "video" | "audio" | "text" | "table" | "sheet" | "word" | "none";

const MIME: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  bmp: "image/bmp", avif: "image/avif", svg: "image/svg+xml",
  mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", m4v: "video/mp4",
  mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4", aac: "audio/aac",
};
const TEXT = new Set([
  "txt", "md", "markdown", "log", "json", "xml", "yaml", "yml", "toml", "ini", "env", "html", "htm", "css",
  "js", "jsx", "ts", "tsx", "py", "rb", "go", "rs", "java", "kt", "c", "h", "cpp", "cs", "php", "sh", "sql", "graphql",
]);

const ext = (name: string) => (name.includes(".") ? name.split(".").pop()!.toLowerCase() : "");

export function previewKind(name: string): Kind {
  const e = ext(name);
  if (e === "pdf") return "pdf";
  if (MIME[e]?.startsWith("image/")) return "image";
  if (MIME[e]?.startsWith("video/")) return "video";
  if (MIME[e]?.startsWith("audio/")) return "audio";
  if (e === "csv" || e === "tsv") return "table";
  if (e === "xlsx" || e === "xlsm") return "sheet";
  if (e === "docx") return "word";
  if (TEXT.has(e)) return "text";
  return "none";
}

/** RFC 4180-ish: quoted fields, doubled quotes, newlines inside quotes. */
function parseDelimited(src: string, sep: string, maxRows: number): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length && rows.length < maxRows; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if ((cell || row.length) && rows.length < maxRows) { row.push(cell); rows.push(row); }
  return rows;
}

const PAPER_CSS = `
  :root { color-scheme: light; }
  body { margin: 0; background: #e9eaee; font: 15px/1.6 "Segoe UI", system-ui, -apple-system, sans-serif; color: #1f2328; }
  .page { box-sizing: border-box; max-width: 816px; min-height: 100vh; margin: 24px auto; padding: 72px 80px;
          background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.12), 0 8px 24px rgba(0,0,0,.08); border-radius: 4px; }
  h1, h2, h3, h4 { line-height: 1.25; margin: 1.4em 0 .5em; } h1 { font-size: 1.9em; } h2 { font-size: 1.45em; }
  p { margin: 0 0 .8em; } img { max-width: 100%; height: auto; }
  table { border-collapse: collapse; margin: 1em 0; width: 100%; } td, th { border: 1px solid #d0d7de; padding: 6px 10px; vertical-align: top; }
  a { color: #0969da; } ul, ol { padding-left: 1.6em; }
  @media (max-width: 700px) { .page { margin: 0; padding: 28px 22px; border-radius: 0; } }
`;

type Loaded =
  | { kind: "pdf" | "image" | "video" | "audio"; url: string }
  | { kind: "text"; text: string; cut: boolean }
  | { kind: "table"; rows: string[][]; cut: boolean }
  | { kind: "sheet"; sheets: Sheet[] }
  | { kind: "word"; html: string }
  | { kind: "none" };

const MAX_TEXT = 1_000_000;
const MAX_ROWS = 2_000;

async function load(file: SessionFile, blob: Blob): Promise<Loaded> {
  const kind = previewKind(file.name);
  if (kind === "pdf" || kind === "image" || kind === "video" || kind === "audio") {
    return { kind, url: URL.createObjectURL(new Blob([blob], { type: MIME[ext(file.name)] })) };
  }
  if (kind === "text") {
    const text = await blob.text();
    return { kind, text: text.slice(0, MAX_TEXT), cut: text.length > MAX_TEXT };
  }
  if (kind === "table") {
    const rows = parseDelimited(await blob.text(), ext(file.name) === "tsv" ? "\t" : ",", MAX_ROWS + 1);
    return { kind, rows: rows.slice(0, MAX_ROWS), cut: rows.length > MAX_ROWS };
  }
  if (kind === "sheet") return { kind, sheets: await readXlsx(await blob.arrayBuffer()) };
  if (kind === "word") {
    const mammoth = await import("mammoth");
    const { value } = await mammoth.convertToHtml({ arrayBuffer: await blob.arrayBuffer() });
    return { kind, html: value };
  }
  return { kind: "none" };
}

function Body({ file, state, zoom, onFrameLoad }: { file: SessionFile; state: Loaded; zoom: number; onFrameLoad: () => void }) {
  switch (state.kind) {
    case "pdf":
      return <iframe title={file.name} src={`${state.url}#view=FitH`} onLoad={onFrameLoad} className="h-full w-full rounded-lg bg-white" />;
    case "image":
      return (
        <div className="grid h-full w-full place-items-center overflow-auto p-4">
          {/* eslint-disable-next-line @next/next/no-img-element -- a local blob, not an optimisable asset */}
          <img src={state.url} alt={file.name} style={{ transform: `scale(${zoom})` }} className="max-h-full max-w-full origin-center rounded-md object-contain shadow-2xl transition-transform" />
        </div>
      );
    case "video":
      return <div className="grid h-full place-items-center p-4"><video src={state.url} controls autoPlay={false} className="max-h-full max-w-full rounded-lg bg-black" /></div>;
    case "audio":
      return <div className="grid h-full place-items-center p-4"><audio src={state.url} controls className="w-full max-w-lg" /></div>;
    case "text":
      return (
        <div className="h-full overflow-auto p-4">
          <pre style={{ fontSize: `${13 * zoom}px` }} className="min-h-full whitespace-pre-wrap break-words rounded-lg border border-border bg-black/30 p-5 font-mono leading-relaxed text-foreground/90">
            {state.text}
          </pre>
          {state.cut ? <p className="mt-2 text-center text-xs text-muted-foreground">Showing the first 1 MB. Download the file to see all of it.</p> : null}
        </div>
      );
    case "table": {
      const [head = [], ...rest] = state.rows;
      return <Grid head={head} rows={rest} zoom={zoom} note={state.cut ? `Showing the first ${MAX_ROWS.toLocaleString()} rows. Download the file to see all of it.` : null} />;
    }
    case "sheet":
      return <Workbook sheets={state.sheets} zoom={zoom} />;
    case "word":
      return (
        <iframe
          title={file.name}
          sandbox=""
          srcDoc={`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${PAPER_CSS}</style></head><body><div class="page" style="zoom:${zoom}">${state.html || "<p><em>This document has no text.</em></p>"}</div></body></html>`}
          className="h-full w-full rounded-lg"
        />
      );
    default:
      return null;
  }
}

export function DocumentViewer({ sessionId, files, startId, onClose }: {
  sessionId: string;
  /** The session's documents (links are skipped), in list order, for previous / next. */
  files: SessionFile[];
  startId: string;
  onClose: () => void;
}) {
  const docs = files.filter((f) => f.kind === "file");
  const [index, setIndex] = useState(() => Math.max(0, docs.findIndex((f) => f.id === startId)));
  const file = docs[index];
  const [result, setResult] = useState<{ id: string; blob: Blob; state: Loaded } | { id: string; error: unknown } | null>(null);
  const [zoom, setZoom] = useState(1);
  const closeRef = useRef<HTMLButtonElement>(null);

  // Fetch and prepare the current document; free its object URL when moving on.
  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    let url: string | null = null;
    (async () => {
      try {
        const blob = await fetchSessionFile(sessionId, file);
        const state = await load(file, blob);
        if ("url" in state) url = state.url;
        if (cancelled) { if (url) URL.revokeObjectURL(url); return; }
        setResult({ id: file.id, blob, state });
      } catch (error) {
        if (!cancelled) setResult({ id: file.id, error });
      }
    })();
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
    // Keyed on the id: a background refetch of the list mustn't re-download the open document.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, file?.id]);

  const go = (step: number) => {
    if (docs.length < 2) return;
    setIndex((i) => (i + step + docs.length) % docs.length);
    setZoom(1);
  };

  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

  useEffect(() => {
    closeRef.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `go` only reads state through setters
  }, [docs.length]);

  if (!file) return null;
  const current = result?.id === file.id ? result : null;
  const ready = current && "state" in current ? current : null;
  const kind = previewKind(file.name);
  const zoomable = kind !== "pdf" && kind !== "video" && kind !== "audio" && kind !== "none";

  async function download() {
    try {
      await downloadSessionFile(sessionId, file, ready?.blob);
    } catch (error) {
      toast.error(friendlyError(error));
    }
  }

  const iconBtn = "grid h-9 w-9 place-items-center rounded-lg text-muted-foreground transition hover:bg-white/[0.08] hover:text-foreground disabled:opacity-40";

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label={`Viewing ${file.name}`} className="fixed inset-0 z-[100] flex flex-col bg-[#0b0c10]/[0.97] backdrop-blur-xl">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-white/[0.07] px-4">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">{file.name}</p>
          <p className="truncate text-xs text-muted-foreground">
            {[ext(file.name).toUpperCase(), file.by, docs.length > 1 ? `${index + 1} of ${docs.length}` : null].filter(Boolean).join(" · ")}
          </p>
        </div>
        {zoomable ? (
          <div className="hidden items-center gap-0.5 rounded-lg border border-white/[0.07] p-0.5 sm:flex">
            <button type="button" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))} disabled={zoom <= 0.5} aria-label="Zoom out" className={cn(iconBtn, "h-8 w-8")}><ZoomOut className="h-4 w-4" /></button>
            <button type="button" onClick={() => setZoom(1)} className="h-8 w-12 rounded-md text-xs tabular-nums text-muted-foreground hover:text-foreground" title="Reset zoom">{Math.round(zoom * 100)}%</button>
            <button type="button" onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))} disabled={zoom >= 3} aria-label="Zoom in" className={cn(iconBtn, "h-8 w-8")}><ZoomIn className="h-4 w-4" /></button>
          </div>
        ) : null}
        <button type="button" onClick={download} className="orion-glass-control inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-foreground hover:border-white/20">
          <Download className="h-4 w-4" /><span className="hidden sm:inline">Download</span>
        </button>
        <button ref={closeRef} type="button" onClick={onClose} aria-label="Close viewer" title="Close (Esc)" className={iconBtn}><X className="h-5 w-5" /></button>
      </header>

      <div className="relative min-h-0 flex-1 p-3 sm:px-16 sm:py-4">
        {docs.length > 1 ? (
          <>
            <button type="button" onClick={() => go(-1)} aria-label="Previous document" className="absolute left-3 top-1/2 z-10 hidden h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-white/10 bg-black/40 text-foreground/80 backdrop-blur transition hover:bg-black/60 hover:text-foreground sm:grid"><ChevronLeft className="h-5 w-5" /></button>
            <button type="button" onClick={() => go(1)} aria-label="Next document" className="absolute right-3 top-1/2 z-10 hidden h-10 w-10 -translate-y-1/2 place-items-center rounded-full border border-white/10 bg-black/40 text-foreground/80 backdrop-blur transition hover:bg-black/60 hover:text-foreground sm:grid"><ChevronRight className="h-5 w-5" /></button>
          </>
        ) : null}

        <div className="mx-auto h-full max-w-6xl">
          {kind === "none" ? (
            <Unsupported name={file.name} onDownload={download} />
          ) : current && "error" in current ? (
            <div className="grid h-full place-items-center text-center">
              <div>
                <p className="text-sm text-foreground">This document couldn&apos;t be opened.</p>
                <p className="mt-1 text-xs text-muted-foreground">{friendlyError(current.error)}</p>
                <button type="button" onClick={download} className="mt-4 text-xs font-medium text-primary">Try downloading it instead</button>
              </div>
            </div>
          ) : ready ? (
            <Body key={file.id} file={file} state={ready.state} zoom={zoom} onFrameLoad={() => closeRef.current?.focus()} />
          ) : (
            <div className="grid h-full place-items-center text-muted-foreground">
              <span className="inline-flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />Opening {file.name}…</span>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Unsupported({ name, onDownload }: { name: string; onDownload: () => void }) {
  return (
    <div className="grid h-full place-items-center text-center">
      <div className="max-w-sm">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-white/[0.05] text-muted-foreground"><FileQuestion className="h-7 w-7" /></span>
        <p className="mt-4 text-sm font-medium text-foreground">No preview for .{ext(name) || "this"} files</p>
        <p className="mt-1 text-xs text-muted-foreground">ORION opens PDFs, Word (.docx), Excel (.xlsx), images, video, audio, CSV and text files. Download this one to open it on your computer.</p>
        <button type="button" onClick={onDownload} className="orion-add-widget mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-xs font-semibold"><Download className="h-4 w-4" />Download</button>
      </div>
    </div>
  );
}

const letters = (n: number) => {
  let out = "";
  for (let i = n + 1; i > 0; i = Math.floor((i - 1) / 26)) out = String.fromCharCode(65 + ((i - 1) % 26)) + out;
  return out;
};

function Grid({ head, rows, zoom, note, numbered = true, className }: {
  head: string[];
  rows: string[][];
  zoom: number;
  note?: string | null;
  numbered?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("h-full overflow-auto p-4", className)}>
      <div className="overflow-auto rounded-lg border border-border">
        <table style={{ fontSize: `${12.5 * zoom}px` }} className="w-max min-w-full border-collapse">
          <thead className="sticky top-0 z-10 bg-[#16181d]">
            <tr>
              {numbered ? <th className="border-b border-border px-3 py-2 text-right font-mono text-[11px] font-normal text-muted-foreground/60">#</th> : null}
              {head.map((h, i) => <th key={i} className="border-b border-l border-border px-3 py-2 text-left font-semibold text-foreground">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="odd:bg-foreground/[0.02] hover:bg-primary/[0.05]">
                {numbered ? <td className="border-t border-border px-3 py-1.5 text-right font-mono text-[11px] text-muted-foreground/60">{i + 1}</td> : null}
                {r.map((c, j) => <td key={j} className="max-w-[28rem] truncate border-l border-t border-border px-3 py-1.5 text-foreground/90" title={c}>{c}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {note ? <p className="mt-2 text-center text-xs text-muted-foreground">{note}</p> : null}
    </div>
  );
}

function Workbook({ sheets, zoom }: { sheets: Sheet[]; zoom: number }) {
  const [active, setActive] = useState(0);
  const sheet = sheets[active];
  if (!sheet) return <div className="grid h-full place-items-center text-sm text-muted-foreground">This workbook has no sheets.</div>;
  const width = Math.max(1, ...sheet.rows.map((r) => r.length));
  return (
    <div className="flex h-full flex-col">
      {sheet.rows.length ? (
        <Grid
          className="min-h-0 flex-1"
          head={Array.from({ length: width }, (_, i) => letters(i))}
          rows={sheet.rows}
          zoom={zoom}
          note={sheet.cut ? "Showing the first 2,000 rows and 100 columns. Download the file to see all of it." : null}
        />
      ) : (
        <div className="grid min-h-0 flex-1 place-items-center text-sm text-muted-foreground">This sheet is empty.</div>
      )}
      {sheets.length > 1 ? (
        <div role="tablist" aria-label="Sheets" className="mx-4 mb-1 flex shrink-0 gap-1 overflow-x-auto border-t border-border pt-2">
          {sheets.map((s, i) => (
            <button key={i} type="button" role="tab" aria-selected={i === active} onClick={() => setActive(i)} className={cn("h-7 shrink-0 rounded-md px-3 text-xs font-medium transition", i === active ? "bg-emerald-400/15 text-emerald-300" : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground")}>
              {s.name}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
