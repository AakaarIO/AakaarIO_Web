"use client";

/**
 * Small shared pieces for the platform pages (Storage, Semantic Layer,
 * APIs & Integrations, Monitoring, Settings): stat tiles, status pills, tabs,
 * "measured at" stamps and a typed-confirmation dialog for destructive work.
 * Visual language follows the existing Data Belt pages (orion-panel, muted
 * labels, amber primary).
 */

import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangle, Loader2, X } from "lucide-react";

import { cn } from "@/shared/lib/utils";

export const label = "text-xs font-medium text-muted-foreground";
export const field = "orion-glass-control rounded-lg px-2.5 py-1.5 text-xs text-foreground outline-none";

export function formatBytes(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v < 10 ? 1 : 0)} ${units[i]}`;
}

export function formatMs(ms: number | null | undefined): string {
  if (ms === null || ms === undefined) return "—";
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
}

export function when(iso: string | null | undefined): string {
  return iso ? new Date(iso).toLocaleString() : "—";
}

export function ago(iso: string | null | undefined): string {
  if (!iso) return "never";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return `${Math.round(s)} s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

/**
 * One bar per day for the last `days` days, oldest first, from a list that only
 * has the days something happened. Days with nothing are kept as zero: a chart
 * of only the busy days stretches one bar across the whole box.
 */
export function dailyBars(growth: { day: string; rows_written: number; commits: number }[], asOf: string | null | undefined, days = 30) {
  const byDay = new Map(growth.map((g) => [g.day.slice(0, 10), g]));
  const end = asOf ? new Date(asOf) : new Date(growth.at(-1)?.day ?? 0);
  const last = Date.UTC(end.getUTCFullYear(), end.getUTCMonth(), end.getUTCDate());
  return Array.from({ length: days }, (_, i) => {
    const day = new Date(last - (days - 1 - i) * 86_400_000);
    const hit = byDay.get(day.toISOString().slice(0, 10));
    return {
      label: day.toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" }),
      title: day.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }),
      value: hit?.rows_written ?? 0,
      note: `${hit?.commits ?? 0} ${hit?.commits === 1 ? "commit" : "commits"}`,
    };
  });
}

/** "12.4K", "1.2M": a row count short enough for a chart axis. */
export const compactCount = (n: number) => new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(n);

export function Stat({ title, value, note, tone }: { title: string; value: React.ReactNode; note?: React.ReactNode; tone?: "warn" | "bad" | "good" }) {
  return (
    <div className="orion-panel flex min-w-0 flex-col gap-1 rounded-[20px] p-4">
      <span className="truncate text-sm font-medium text-foreground">{title}</span>
      <span className={cn("truncate text-[26px] font-semibold leading-8 tracking-tight tabular-nums text-foreground",
        tone === "warn" && "text-warning", tone === "bad" && "text-destructive", tone === "good" && "text-success")}>{value}</span>
      {note ? <span className="truncate text-xs text-muted-foreground">{note}</span> : null}
    </div>
  );
}

const PILL: Record<string, string> = {
  ok: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
  success: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
  connected: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
  degraded: "border-amber-400/30 bg-amber-400/10 text-amber-300",
  warning: "border-amber-400/30 bg-amber-400/10 text-amber-300",
  running: "border-sky-400/30 bg-sky-400/10 text-sky-300",
  queued: "border-slate-400/30 bg-slate-400/10 text-slate-300",
  unconfigured: "border-slate-400/30 bg-slate-400/10 text-slate-300",
  unknown: "border-slate-400/30 bg-slate-400/10 text-slate-300",
  down: "border-red-400/30 bg-red-400/10 text-red-300",
  failed: "border-red-400/30 bg-red-400/10 text-red-300",
  error: "border-red-400/30 bg-red-400/10 text-red-300",
};

export function Pill({ status, children }: { status: string; children?: React.ReactNode }) {
  const s = status.toLowerCase();
  return <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold", PILL[s] ?? PILL.unknown)}>{children ?? s.replace("_", " ")}</span>;
}

export function Tabs<T extends string>({ tabs, value, onChange, label: aria }: {
  tabs: { id: T; label: string; icon?: React.ComponentType<{ className?: string }>; badge?: React.ReactNode }[]; value: T; onChange: (t: T) => void; label: string;
}) {
  return (
    <nav className="flex gap-1 overflow-x-auto rounded-2xl border border-border/70 bg-foreground/[0.02] p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label={aria}>
      {tabs.map((t) => (
        <button key={t.id} type="button" role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={cn("flex h-8 shrink-0 items-center gap-1.5 rounded-xl px-3.5 text-sm font-medium transition focus-visible:outline-2 focus-visible:outline-primary",
            value === t.id ? "bg-primary/12 text-primary ring-1 ring-primary/25" : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground")}>
          {t.icon ? <t.icon className="h-4 w-4" /> : null} {t.label} {t.badge}
        </button>
      ))}
    </nav>
  );
}

export function Measured({ at, onRefresh, busy }: { at?: string | null; onRefresh?: () => void; busy?: boolean }) {
  return (
    <span className="flex items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
      {at ? <>Measured {ago(at)}</> : "Not measured yet"}
      {onRefresh ? (
        <button type="button" onClick={onRefresh} disabled={busy} className="rounded px-1.5 py-0.5 text-primary hover:bg-primary/10 disabled:opacity-50">
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : "Refresh"}
        </button>
      ) : null}
    </span>
  );
}

export function Unavailable({ children }: { children: React.ReactNode }) {
  return <p className="rounded-md border border-dashed border-border px-2.5 py-2 text-xs text-muted-foreground">{children}</p>;
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <p role="alert" className="flex items-start gap-1.5 text-xs text-destructive">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {error instanceof Error ? error.message : String(error)}
    </p>
  );
}

/** A modal that only enables its action once the exact phrase is typed. */
export function ConfirmTyped({ open, title, body, phrase, action, busy, onConfirm, onClose }: {
  open: boolean; title: string; body: React.ReactNode; phrase: string; action: string; busy?: boolean; onConfirm: () => void; onClose: () => void;
}) {
  const [typed, setTyped] = useState("");
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => input.current?.focus(), 0);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => { clearTimeout(t); window.removeEventListener("keydown", onKey); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4" role="presentation" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby={`${id}-t`} className="orion-panel w-full max-w-md p-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <h2 id={`${id}-t`} className="text-[14px] font-semibold text-foreground">{title}</h2>
          <button type="button" aria-label="Close" onClick={onClose} className="text-muted-foreground hover:text-foreground"><X className="h-4 w-4" /></button>
        </div>
        <div className="mt-2 text-xs leading-relaxed text-muted-foreground">{body}</div>
        <label className="mt-3 flex flex-col gap-1">
          <span className={label}>Type <span className="font-mono normal-case text-foreground">{phrase}</span> to confirm</span>
          <input ref={input} value={typed} onChange={(e) => setTyped(e.target.value)} className={cn(field, "font-mono")} aria-label={`Type ${phrase} to confirm`} />
        </label>
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-8 rounded-lg px-3 text-sm text-muted-foreground hover:text-foreground">Cancel</button>
          <button type="button" onClick={onConfirm} disabled={typed !== phrase || busy}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-red-400/40 bg-red-500/15 px-3 text-sm font-semibold text-red-200 disabled:opacity-40">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} {action}
          </button>
        </div>
      </div>
    </div>
  );
}
