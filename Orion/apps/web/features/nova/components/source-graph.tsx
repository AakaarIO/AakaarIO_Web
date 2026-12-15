import { Sparkles } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import type { NovaSource } from "../sources";

const places = ["float-soft left-0 top-0", "float-soft-delay right-0 top-2", "float-soft bottom-0 left-0", "float-soft-delay bottom-0 right-0"];

/** Nova in the middle, what it can look in around it. Every part is a button. */
export function SourceGraph({ sources, selected, stats, busy, compact = false, onSelect, onAsk }: {
  sources: NovaSource[];
  selected: string;
  stats: { value: string | number; label: string }[];
  busy: boolean;
  /** In the pop-up. */
  compact?: boolean;
  onSelect: (id: string) => void;
  onAsk: () => void;
}) {
  const order = ["tasks", "deals", "calendar", "github"];
  const around = order.map((id) => sources.find((s) => s.id === id)).filter((s): s is NovaSource => Boolean(s));
  return (
    <div className={cn("relative flex w-full flex-col gap-3 overflow-hidden rounded-[24px] border border-white/10 bg-background/50 p-3.5 shadow-inner shadow-white/5", compact ? "min-h-[214px]" : "min-h-[260px] lg:w-80")}>
      <div className="relative flex-1">
        <div className={cn("absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-primary/30 bg-primary/10 shadow-glow", compact ? "h-20 w-20" : "h-24 w-24")} />
        <button type="button" onClick={onAsk} disabled={busy} title="Brief me" aria-label="Ask Nova for a brief across everything it can read" className="absolute left-1/2 top-1/2 flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-2xl bg-background/85 ring-1 ring-white/10 transition hover:scale-105 hover:ring-primary/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60">
          <Sparkles className={cn("h-6 w-6 text-primary", busy && "animate-pulse motion-reduce:animate-none")} aria-hidden="true" />
        </button>
        {around.map((s, i) => (
          <button key={s.id} type="button" onClick={() => onSelect(s.id)} className={cn("absolute flex items-center gap-1.5 whitespace-nowrap rounded-xl border px-2.5 py-1.5 text-xs font-medium transition hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary", places[i], selected === s.id && "ring-1 ring-primary/60", s.state === "connected" ? "border-primary/35 bg-primary/15 text-foreground" : "border-white/10 bg-white/[0.08] text-muted-foreground")}>
            <s.icon className={cn("h-3.5 w-3.5 shrink-0", s.state === "connected" ? "text-primary" : "text-muted-foreground")} aria-hidden="true" />{s.name}
          </button>
        ))}
      </div>
      <dl className="grid grid-cols-3 gap-2 rounded-2xl border border-white/10 bg-background/70 p-2.5">
        {stats.map((s) => <div key={s.label} className="flex flex-col-reverse text-center"><dt className="text-xs text-muted-foreground">{s.label}</dt><dd className="text-lg font-bold text-foreground">{s.value}</dd></div>)}
      </dl>
    </div>
  );
}
