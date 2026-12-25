"use client";

import { type ReactNode, useId, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Info, type LucideIcon } from "lucide-react";
import { cn } from "@/shared/lib/utils";

/**
 * The pieces the Reports and Analytics pages are drawn with: a stat card, a
 * pill bar chart, a segmented gauge, a toggle and a card to hold them.
 *
 * Colour rules they keep: one series is one hue (the brand accent), numbers and
 * labels are in the text inks, and green/red mean only "up" and "down".
 */

/** Series colours for charts that name several things (sources, stages). Checked
 *  for colour-blind separation on the dark surface; always shown with labels. */
export const SERIES = ["#f26a0f", "#2f8fe8", "#1fa97a", "#a86df0", "#c0911c", "#e2559c"];
/** Past the sixth thing, the rest are one neutral "Other". */
export const SERIES_OTHER = "#7c8594";
export const seriesColor = (index: number) => SERIES[index] ?? SERIES_OTHER;

export function InsightCard({
  title,
  subtitle,
  action,
  children,
  className,
  bodyClassName,
}: {
  title?: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={cn("orion-panel flex min-w-0 flex-col overflow-hidden rounded-[20px]", className)}>
      {title ? (
        <header className="flex min-h-[52px] items-center justify-between gap-3 px-5 pt-4">
          <div className="min-w-0">
            <h2 className="truncate text-[15px] font-semibold leading-5 text-foreground">{title}</h2>
            {subtitle ? <p className="mt-0.5 truncate text-xs text-muted-foreground">{subtitle}</p> : null}
          </div>
          {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
        </header>
      ) : null}
      <div className={cn("min-h-0 flex-1", bodyClassName)}>{children}</div>
    </section>
  );
}

/** "↑ 4.9%": change against the period before. null = nothing to compare with. */
export function Delta({ value, className }: { value: number | null; className?: string }) {
  if (value === null) return null;
  const flat = Math.abs(value) < 0.05;
  const up = value > 0;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-xs font-medium tabular-nums",
        flat ? "bg-foreground/[0.06] text-muted-foreground" : up ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive",
        className,
      )}
    >
      {flat ? null : up ? <ArrowUp className="h-3 w-3" aria-hidden="true" /> : <ArrowDown className="h-3 w-3" aria-hidden="true" />}
      <span className="sr-only">{flat ? "No change" : up ? "Up" : "Down"}</span>
      {Math.abs(value).toFixed(1)}%
    </span>
  );
}

export function StatCard({
  icon: Icon,
  label,
  value,
  delta,
  caption,
  info,
  onClick,
  active,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  /** Change against the comparison period; omit or null when there is none. */
  delta?: number | null;
  caption: string;
  /** What the number counts, shown on the ⓘ. */
  info?: string;
  onClick?: () => void;
  /** This card is the filter in force on the list below it. */
  active?: boolean;
}) {
  const body = (
    <>
      <div className="flex items-center gap-2.5">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-border/70 bg-foreground/[0.04] text-foreground">
          <Icon className="h-[18px] w-[18px]" />
        </span>
        <span className="min-w-0 flex-1 truncate text-sm font-medium text-foreground">{label}</span>
        {info ? (
          <span title={info} className="grid h-6 w-6 shrink-0 place-items-center text-muted-foreground/70">
            <Info className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only">{info}</span>
          </span>
        ) : null}
      </div>
      <p className="mt-3 truncate text-[28px] font-semibold leading-9 tracking-tight tabular-nums text-foreground">{value}</p>
      <div className="mt-2 flex min-h-6 items-center gap-2">
        <Delta value={delta ?? null} />
        <span className="min-w-0 truncate text-xs text-muted-foreground">{caption}</span>
      </div>
    </>
  );
  const shell = "orion-panel min-w-0 rounded-[20px] p-4 text-left";
  return onClick ? (
    <button type="button" onClick={onClick} aria-pressed={active} className={cn(shell, "orion-panel-hover transition", active && "border-primary/45 ring-1 ring-primary/25")}>
      {body}
    </button>
  ) : (
    <div className={shell}>{body}</div>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly T[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="flex items-center gap-1 rounded-full border border-border/70 bg-foreground/[0.03] p-1">
      {options.map((option) => (
        <button
          key={option}
          type="button"
          role="tab"
          aria-selected={value === option}
          onClick={() => onChange(option)}
          className={cn(
            "flex h-7 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition",
            value === option ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {value === option ? <span className="h-1 w-1 rounded-full bg-current" aria-hidden="true" /> : null}
          {option}
        </button>
      ))}
    </div>
  );
}

/**
 * A round axis top at or above `max` that splits into four even ticks, the
 * smallest that fits from a ladder of round steps. Counts (`whole`) never get a
 * fractional tick, so their axis reads 0, 1, 2, 3, 4 and not 1.3, 2.5, 3.8.
 */
function niceMax(max: number, whole: boolean) {
  if (max <= 0) return 4;
  for (let power = 10 ** Math.floor(Math.log10(max / 4)); ; power *= 10) {
    for (const step of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 8]) {
      const tick = step * power;
      if (whole && !Number.isInteger(tick)) continue;
      if (tick * 4 >= max) return tick * 4;
    }
  }
}

export interface BarPoint {
  label: string;
  value: number;
  /** A second line for the tooltip, such as "3 deals". */
  note?: string;
  /** The whole name when `label` is shortened for the axis. */
  title?: string;
}

/**
 * Rounded bars on a dashed grid. Every bar is the quiet hatched fill; the one
 * under the pointer (or, at rest, the highest) is the accent with its value in
 * a bubble above it. Each bar is a button: Tab reaches them, Enter opens.
 */
export function PillBars({
  data,
  format = String,
  tickFormat,
  max,
  height = 250,
  onSelect,
  empty = "Nothing to chart for this period.",
  ariaLabel,
}: {
  data: BarPoint[];
  /** The value in the bubble and for screen readers, such as "3 tasks". */
  format?: (value: number) => string;
  /** The axis numbers when they should be shorter than `format` (plain "3"). */
  tickFormat?: (value: number) => string;
  /** A fixed top for the axis, such as 100 for percentages. Without it the axis fits the data. */
  max?: number;
  height?: number;
  onSelect?: (point: BarPoint, index: number) => void;
  empty?: string;
  ariaLabel: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const total = data.reduce((sum, point) => sum + point.value, 0);
  if (!data.length || (total === 0 && max === undefined)) {
    return (
      <div className="grid place-items-center px-5 text-center text-xs text-muted-foreground" style={{ height }}>
        {empty}
      </div>
    );
  }
  // The axis tops out a little above the tallest bar, so its bubble has room inside the chart.
  const top = max ?? niceMax(Math.max(...data.map((point) => point.value)) * 1.12, data.every((point) => Number.isInteger(point.value)));
  const ticks = [1, 0.75, 0.5, 0.25, 0].map((share) => top * share);
  const peak = data.reduce((best, point, index) => (point.value > data[best].value ? index : best), 0);
  const active = hover ?? peak;
  // Past a dozen bars the axis names every nth one, and the bars go slim.
  const every = Math.ceil(data.length / 12);
  const slim = data.length > 16;
  return (
    <div role="group" aria-label={ariaLabel} className="flex gap-3 px-5 pb-4 pt-7" style={{ height }}>
      <div className="flex shrink-0 flex-col justify-between pb-7 text-right text-xs tabular-nums text-muted-foreground" aria-hidden="true">
        {ticks.map((tick) => (
          <span key={tick} className="leading-none">
            {(tickFormat ?? format)(tick)}
          </span>
        ))}
      </div>
      <div className="relative min-w-0 flex-1" onMouseLeave={() => setHover(null)}>
        <div className="pointer-events-none absolute inset-x-0 bottom-7 top-1.5 flex flex-col justify-between" aria-hidden="true">
          {ticks.map((tick, index) => (
            <span key={tick} className={cn("block border-t border-border/70", index === ticks.length - 1 ? "border-solid" : "border-dashed")} />
          ))}
        </div>
        <div className={cn("absolute inset-x-0 bottom-7 top-1.5 flex items-end", slim ? "gap-[3px]" : "gap-2 sm:gap-3")}>
          {data.map((point, index) => {
            const on = index === active;
            const share = Math.max(0, Math.min(1, point.value / top));
            return (
              <button
                key={`${point.label}-${index}`}
                type="button"
                onMouseEnter={() => setHover(index)}
                onFocus={() => setHover(index)}
                onBlur={() => setHover(null)}
                onClick={() => onSelect?.(point, index)}
                aria-label={`${point.title ?? point.label}: ${format(point.value)}${point.note ? `, ${point.note}` : ""}`}
                className={cn("group relative flex h-full min-w-0 flex-1 items-end justify-center outline-none", !onSelect && "cursor-default")}
              >
                <span
                  className={cn(
                    "relative block w-full rounded-full transition-[background-color,opacity] duration-150 group-focus-visible:ring-2 group-focus-visible:ring-primary/60",
                    slim ? "max-w-3" : "max-w-11",
                    on ? "bg-gradient-to-b from-primary to-primary/25" : "insight-hatch",
                    point.value === 0 && "opacity-50",
                  )}
                  style={{ height: point.value === 0 ? 6 : `max(${share * 100}%, 14px)` }}
                >
                  {on ? (
                    <>
                      <span className="absolute left-1/2 top-0 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-primary bg-popover" aria-hidden="true" />
                      <span
                        className={cn(
                          "pointer-events-none absolute bottom-full z-10 mb-3 whitespace-nowrap rounded-lg bg-primary px-2 py-1 text-center text-xs font-semibold leading-4 text-primary-foreground shadow-lg",
                          // It stays inside the plot: the first bar's opens to the right, the last one's to the left.
                          index === 0 && data.length > 2 ? "left-0" : index === data.length - 1 && data.length > 2 ? "right-0" : "left-1/2 -translate-x-1/2",
                        )}
                      >
                        {format(point.value)}
                        {point.note ? <span className="block font-normal opacity-90">{point.note}</span> : null}
                        <span
                          className={cn(
                            "absolute top-full h-2 w-2 -translate-y-1/2 rotate-45 bg-primary",
                            index === 0 && data.length > 2 ? "left-3" : index === data.length - 1 && data.length > 2 ? "right-3" : "left-1/2 -translate-x-1/2",
                          )}
                          aria-hidden="true"
                        />
                      </span>
                    </>
                  ) : null}
                </span>
              </button>
            );
          })}
        </div>
        <div className={cn("absolute inset-x-0 bottom-0 flex h-5 items-end", slim ? "gap-[3px]" : "gap-2 sm:gap-3")} aria-hidden="true">
          {data.map((point, index) => (
            <span
              key={`${point.label}-${index}`}
              className={cn(
                "flex min-w-0 flex-1 text-xs",
                // Dates under slim bars are wider than their bar. The first one
                // grows to the right and the last to the left, so neither is cut
                // off at the chart's edge; the rest stay centred on their bar.
                every > 1 ? (index === 0 ? "justify-start" : index === data.length - 1 ? "justify-end" : "justify-center") : "justify-center",
                index === active ? "font-medium text-foreground" : "text-muted-foreground",
              )}
            >
              {/* The highlighted bar is always named; a regular label too close to it steps aside. */}
              <span className={cn("whitespace-nowrap", every > 1 ? "shrink-0" : "truncate")}>
                {index === active || (index % every === 0 && Math.abs(index - active) >= every) ? point.label : ""}
              </span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/**
 * A half ring of blocks: the filled ones step from full accent down to a light
 * tint, the rest are the track. `share` is 0 to 1; null draws an empty track.
 */
export function Gauge({
  share,
  value,
  label,
  segments = 13,
}: {
  share: number | null;
  value: string;
  label: string;
  segments?: number;
}) {
  const id = useId();
  const filled = share === null ? 0 : Math.round(Math.max(0, Math.min(1, share)) * segments);
  const cx = 110;
  const cy = 112;
  const radius = 84;
  const depth = 34;
  const width = (Math.PI * radius) / segments - 5;
  return (
    <div className="relative mx-auto w-full max-w-[280px]">
      <svg viewBox="0 0 220 122" className="block w-full" role="img" aria-labelledby={id}>
        <title id={id}>{`${label}: ${value}`}</title>
        {Array.from({ length: segments }, (_, index) => {
          const angle = -90 + ((index + 0.5) * 180) / segments;
          const on = index < filled;
          // Full accent at the start of the filled run, easing to a tint at its end.
          const strength = on ? 1 - (index / Math.max(filled - 1, 1)) * 0.62 : 1;
          return (
            <rect
              key={index}
              x={cx - width / 2}
              y={cy - radius - depth / 2}
              width={width}
              height={depth}
              rx={5}
              transform={`rotate(${angle} ${cx} ${cy})`}
              className={on ? "fill-primary" : "fill-foreground/[0.07]"}
              fillOpacity={on ? strength : undefined}
            />
          );
        })}
      </svg>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 text-center">
        <p className="text-[26px] font-semibold leading-8 tracking-tight tabular-nums text-foreground">{value}</p>
        <p className="text-xs text-muted-foreground">{label}</p>
      </div>
    </div>
  );
}

/** "Sales $3,884 ······ Target $20,000" with the bar between them. */
export function TargetBar({
  label,
  value,
  targetLabel,
  target,
  share,
}: {
  label: string;
  value: string;
  targetLabel: string;
  target: string;
  /** 0 to 1; null when there is no target to measure against. */
  share: number | null;
}) {
  return (
    <div>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground">{label}</p>
          <p className="truncate text-sm font-semibold tabular-nums text-foreground">{value}</p>
        </div>
        <p className="shrink-0 text-xs text-muted-foreground">
          {targetLabel} <span className="font-semibold tabular-nums text-foreground">{target}</span>
        </p>
      </div>
      <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-foreground/[0.07]" role="img" aria-label={`${label} ${value} of ${targetLabel.toLowerCase()} ${target}`}>
        <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(0, Math.min(1, share ?? 0)) * 100}%` }} />
      </div>
    </div>
  );
}

const PILL_TONES = {
  good: "border-success/25 bg-success/10 text-success",
  warn: "border-warning/30 bg-warning/10 text-warning",
  bad: "border-destructive/25 bg-destructive/10 text-destructive",
  quiet: "border-border bg-foreground/[0.04] text-muted-foreground",
} as const;

export function StatusPill({ tone, children }: { tone: keyof typeof PILL_TONES; children: ReactNode }) {
  return <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium", PILL_TONES[tone])}>{children}</span>;
}

/** The pill tabs under a page title. */
export function PillTabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: ReadonlyArray<{ label: string; value: T }>;
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <nav aria-label={label} className="flex gap-1 overflow-x-auto rounded-2xl border border-border/70 bg-foreground/[0.02] p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          aria-current={value === tab.value ? "page" : undefined}
          onClick={() => onChange(tab.value)}
          className={cn(
            "h-8 shrink-0 rounded-xl px-3.5 text-sm font-medium transition",
            value === tab.value ? "bg-primary/12 text-primary ring-1 ring-primary/25" : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground",
          )}
        >
          {tab.label}
        </button>
      ))}
    </nav>
  );
}


/**
 * How many of `dates` fall in this calendar month so far, and the change
 * against last month up to the same day. Like is compared with like: on the
 * 5th, five days of this month against the first five of last month, not
 * against all of it. `change` is null when that stretch of last month had none.
 */
export function monthOverMonth(dates: Array<string | null | undefined>) {
  const now = new Date();
  const month = now.getFullYear() * 12 + now.getMonth();
  const day = now.getDate();
  let current = 0;
  let previous = 0;
  for (const date of dates) {
    if (!date) continue;
    const at = new Date(date);
    const index = at.getFullYear() * 12 + at.getMonth();
    if (index === month) current += 1;
    else if (index === month - 1 && at.getDate() <= day) previous += 1;
  }
  return { current, previous, change: previous ? ((current - previous) / previous) * 100 : null };
}

const TREND_STEPS = ["Weekly", "Monthly"] as const;

/**
 * "How much, over the last twelve weeks or months": a big total, its change
 * against the twelve before, and the pill bars under it. Each item is one thing
 * that happened at a time (`at`), worth `value` (1 to count things, an amount
 * to add money up).
 */
export function TrendCard({
  title,
  items,
  asOf,
  format,
  tickFormat,
  what,
  each,
  onSelect,
  className,
  height = 240,
}: {
  title: string;
  items: Array<{ at: string | null | undefined; value: number }>;
  /** "Now", fixed when the data loaded, so the bars don't shift on every render. */
  asOf: number;
  format: (value: number) => string;
  tickFormat?: (value: number) => string;
  /** What the total is, after the number: "new leads", "won". */
  what: string;
  /** Names the things behind one bar when `value` is an amount: ["deal won", "deals won"]. */
  each?: [string, string];
  onSelect?: () => void;
  className?: string;
  height?: number;
}) {
  const [step, setStep] = useState<(typeof TREND_STEPS)[number]>("Weekly");
  const trend = useMemo(() => {
    const now = new Date(asOf || 0);
    const dated = items.map((item) => ({ at: item.at ? Date.parse(item.at) : NaN, value: item.value })).filter((item) => Number.isFinite(item.at));
    // Bar starts, oldest first: 24 of them, so the first 12 are the period before.
    const starts: Date[] = [];
    for (let back = 23; back >= 0; back -= 1) {
      starts.push(
        step === "Monthly"
          ? new Date(now.getFullYear(), now.getMonth() - back, 1)
          : new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) - back * 7),
      );
    }
    const totals = starts.map((start, index) => {
      const end = starts[index + 1]?.getTime() ?? Infinity;
      const inside = dated.filter((item) => item.at >= start.getTime() && item.at < end);
      return { start, value: inside.reduce((sum, item) => sum + item.value, 0), n: inside.length };
    });
    const current = totals.slice(12);
    const before = totals.slice(0, 12).reduce((sum, bar) => sum + bar.value, 0);
    const total = current.reduce((sum, bar) => sum + bar.value, 0);
    return {
      total,
      delta: before ? ((total - before) / before) * 100 : null,
      bars: current.map<BarPoint>((bar) => ({
        label: step === "Monthly" ? bar.start.toLocaleDateString("en-US", { month: "short" }) : bar.start.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
        title: step === "Monthly" ? bar.start.toLocaleDateString("en-US", { month: "long", year: "numeric" }) : `Week of ${bar.start.toLocaleDateString("en-US", { month: "short", day: "numeric" })}`,
        value: bar.value,
        note: each ? `${bar.n} ${bar.n === 1 ? each[0] : each[1]}` : undefined,
      })),
    };
  }, [items, asOf, step, each]);
  const span = step === "Monthly" ? "12 months" : "12 weeks";
  return (
    <InsightCard title={title} className={className} action={<Segmented options={TREND_STEPS} value={step} onChange={setStep} label="Bar size" />}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 pt-1">
        <span className="text-[30px] font-semibold leading-9 tracking-tight tabular-nums text-foreground">{format(trend.total)}</span>
        <Delta value={trend.delta} />
        <span className="text-xs text-muted-foreground">
          {what} in the last {span}
          {trend.delta === null ? "" : ` · vs the ${span} before`}
        </span>
      </div>
      <PillBars data={trend.bars} format={format} tickFormat={tickFormat} height={height} ariaLabel={`${title}, last ${span}`} onSelect={onSelect} empty={`Nothing in the last ${span}.`} />
    </InsightCard>
  );
}
