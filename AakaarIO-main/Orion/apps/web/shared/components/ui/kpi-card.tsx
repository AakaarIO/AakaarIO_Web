import type { LucideIcon } from "lucide-react";
import { cn } from "@/shared/lib/utils";

/**
 * One stat card for every CRM screen. The screens used to hand-roll these
 * with 8–10px text and a trend line squeezed beside a sparkline, which wrapped
 * into a narrow column at laptop widths. Here the label, value and note each
 * get their own line, and the sparkline sits under the value at full width.
 */
export function KpiCard({
  label,
  value,
  note,
  icon: Icon,
  tone = "",
  color,
  spark,
  active,
  onClick,
  className: extra,
}: {
  label: string;
  value: string;
  note?: string;
  icon: LucideIcon;
  /** Tailwind classes for the icon chip and sparkline colour, e.g. "text-primary bg-primary/10 border-primary/25". */
  tone?: string;
  /** Alternative to `tone` for a runtime colour (hex). */
  color?: string;
  spark?: number[];
  active?: boolean;
  onClick?: () => void;
  className?: string;
}) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 truncate text-xs font-medium text-muted-foreground">{label}</p>
        <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full border", tone || "border-border")}
          style={color ? { color, backgroundColor: `${color}16` } : undefined}>
          <Icon className="h-4 w-4" aria-hidden="true" />
        </span>
      </div>
      <p className="mt-1 text-2xl font-semibold leading-tight tracking-tight text-foreground tabular-nums">{value}</p>
      {spark && spark.some((v) => v > 0) && <Sparkline values={spark} className={tone.split(" ")[0]} color={color} />}
      {note && <p className="mt-1.5 truncate text-[11.5px] text-muted-foreground">{note}</p>}
    </>
  );
  const className = cn("orion-panel min-w-0 p-4 text-left", onClick && "orion-panel-hover transition", active && "border-primary/35", extra);
  return onClick ? (
    <button type="button" onClick={onClick} aria-pressed={active} className={className}>
      {body}
    </button>
  ) : (
    <article className={className}>{body}</article>
  );
}

function Sparkline({ values, className, color }: { values: number[]; className: string; color?: string }) {
  const max = Math.max(...values);
  const min = Math.min(...values);
  const points = values
    .map((v, i) => `${(i / Math.max(values.length - 1, 1)) * 100},${22 - ((v - min) / Math.max(max - min, 1)) * 18}`)
    .join(" ");
  return (
    <svg viewBox="0 0 100 24" preserveAspectRatio="none" className={cn("mt-2 h-6 w-full", className)} style={color ? { color } : undefined} aria-hidden="true">
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke"
        strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Items per week for the last `weeks` weeks (oldest first), from ISO dates. */
export function weeklyCounts(dates: Array<string | null | undefined>, weeks = 8): number[] {
  const buckets = new Array<number>(weeks).fill(0);
  const now = Date.now();
  for (const d of dates) {
    if (!d) continue;
    const age = Math.floor((now - new Date(d).getTime()) / (7 * 86_400_000));
    if (age >= 0 && age < weeks) buckets[weeks - 1 - age] += 1;
  }
  return buckets;
}

/** "+N this month" from ISO dates (calendar month), or a fallback when none. */
export function thisMonthNote(dates: Array<string | null | undefined>, empty = "None yet"): string {
  const now = new Date();
  const n = dates.filter((d) => {
    if (!d) return false;
    const t = new Date(d);
    return t.getFullYear() === now.getFullYear() && t.getMonth() === now.getMonth();
  }).length;
  return dates.length === 0 ? empty : `+${n.toLocaleString()} this month`;
}
