"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Loader2,
  Plus,
  Send,
  Sparkles,
  TrendingDown,
  TrendingUp,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/shared/lib/utils";
import { dataBeltHref } from "../../constants/sections";
import { WorkspaceStatusStrip } from "./workspace-status-strip";
import {
  barTotal,
  bucketVolume,
  buildMetrics,
  flowStages,
  formatAge,
  formatVolume,
  granularityOptions,
  niceCeiling,
  platformServices,
  qualityBreakdown,
  runsInRange,
  sectionShortcuts,
  sliceVolume,
  timeRanges,
  volumeLegend,
  type Granularity,
  type OverviewMetric,
  type PipelineRun,
  type TimeRange,
  type VolumeBar,
} from "../../constants/overview";

/* ────────────────────────────── metric card ───────────────────────────── */

function MetricCard({ metric }: { metric: OverviewMetric }) {
  const Icon = metric.icon;
  const Arrow = metric.trend === "up" ? TrendingUp : TrendingDown;

  return (
    <Link
      href={dataBeltHref(metric.slug)}
      className="orion-panel orion-panel-hover block p-3"
    >
      <div className="flex items-start justify-between gap-2">
        <p className="truncate text-[11px] text-muted-foreground">{metric.label}</p>
        <span
          className="grid h-7 w-7 shrink-0 place-items-center rounded-lg"
          style={{ backgroundColor: `${metric.tone}1f`, color: metric.tone }}
        >
          <Icon className="h-3.5 w-3.5" />
        </span>
      </div>

      <p className="mt-2 flex items-baseline gap-1.5">
        <span className="text-[20px] font-semibold leading-none tracking-tight text-foreground">
          {metric.value}
        </span>
        <span
          className={cn(
            "flex items-center gap-0.5 text-[10px] font-medium",
            metric.trend === "up" ? "text-success" : "text-destructive",
          )}
        >
          <Arrow className="h-3 w-3" />
          {metric.delta}
        </span>
      </p>

      <p className="mt-1.5 truncate text-[10px] text-muted-foreground">
        {metric.detail}
      </p>
    </Link>
  );
}

/* ───────────────────────────── flow diagram ───────────────────────────── */

/**
 * Fixed design geometry.
 *
 * Cards and connectors are placed from the same numbers, in one 1100x300
 * coordinate space, so a curve always meets the edge of the card it points at.
 * Measuring the DOM instead would need a resize observer and would still drift
 * for a frame on every layout change.
 */
const FLOW = {
  // Sized so all six stages fit the panel without horizontal scrolling: at a
  // 1600px viewport the flow panel is ~1036px, leaving 972 inside the panel and
  // frame padding. Anything wider clipped CONSUME off the right edge.
  width: 944,
  height: 276,
  cardW: 134,
  pitch: 162,
  /** Vertical centre of the node area, below the stage headings. */
  axis: 152,
  plainH: 38,
  captionH: 50,
};

function stageX(index: number) {
  return index * FLOW.pitch;
}

/** Lay a column out around the shared axis and return each node's box. */
function layoutColumn(count: number, height: number, gap: number) {
  const total = count * height + (count - 1) * gap;
  const top = FLOW.axis - total / 2;
  return Array.from({ length: count }, (_, i) => {
    const y = top + i * (height + gap);
    return { y, height, centerY: y + height / 2 };
  });
}

/** Cubic bezier between two column edges, flat at both ends. */
function connector(x1: number, y1: number, x2: number, y2: number) {
  const dx = (x2 - x1) * 0.6;
  return `M ${x1},${y1} C ${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
}

function FlowDiagram() {
  // Columns, in order, with their per-node boxes.
  const columns = flowStages.map((stage, index) => {
    const hasCaption = stage.nodes.some((node) => node.caption);
    const height = hasCaption ? FLOW.captionH : FLOW.plainH;
    const gap = hasCaption ? (stage.nodes.length > 2 ? 12 : 24) : 10;
    return {
      stage,
      x: stageX(index),
      boxes: layoutColumn(stage.nodes.length, height, gap),
    };
  });

  // Every hop from one column to the next, fanning in and out as needed. The
  // path stops just short of the target card so the arrowhead lands on its
  // edge rather than overlapping it.
  const links: { d: string; color: string; key: string }[] = [];
  for (let i = 0; i < columns.length - 1; i += 1) {
    const from = columns[i];
    const to = columns[i + 1];
    const x1 = from.x + FLOW.cardW;
    const x2 = to.x - 2;
    from.boxes.forEach((box, fi) => {
      to.boxes.forEach((target) => {
        links.push({
          key: `${from.stage.key}-${fi}-${target.y}`,
          d: connector(x1, box.centerY, x2, target.centerY),
          // Colour by origin so a fan reads as one source branching out.
          color: from.stage.nodes[fi].tone,
        });
      });
    });
  }

  // One arrowhead marker per colour in play; markers cannot inherit a stroke.
  const arrowColors = [...new Set(links.map((link) => link.color))];

  // Dotted separators sit in the middle of each inter-column gap.
  const dividers = columns
    .slice(0, -1)
    .map(({ x }) => x + FLOW.cardW + (FLOW.pitch - FLOW.cardW) / 2);

  return (
    <div className="overflow-x-auto">
      {/* One frame around the whole flow, so the six stages read as a single
          system rather than six loose columns on the panel background. */}
      <div className="w-max rounded-2xl border border-border bg-foreground/[0.02] p-4">
        <div
          className="relative"
          style={{ width: FLOW.width, height: FLOW.height }}
        >
          <svg
            width={FLOW.width}
            height={FLOW.height}
            viewBox={`0 0 ${FLOW.width} ${FLOW.height}`}
            className="absolute inset-0"
            aria-hidden="true"
          >
            <defs>
              {arrowColors.map((color) => (
                <marker
                  key={color}
                  id={`flow-arrow-${color.replace("#", "")}`}
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerUnits="userSpaceOnUse"
                  markerWidth="9"
                  markerHeight="9"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 1 L 9 5 L 0 9 z" fill={color} />
                </marker>
              ))}
            </defs>

            {/* Stage dividers. */}
            {dividers.map((x) => (
              <line
                key={x}
                x1={x}
                y1={26}
                x2={x}
                y2={FLOW.height}
                stroke="currentColor"
                className="text-border"
                strokeWidth="1.5"
                strokeDasharray="3 6"
                strokeLinecap="round"
              />
            ))}

            {links.map((link) => (
              <path
                key={link.key}
                d={link.d}
                fill="none"
                stroke={link.color}
                strokeWidth="2"
                strokeOpacity="0.9"
                strokeLinecap="round"
                markerEnd={`url(#flow-arrow-${link.color.replace("#", "")})`}
              />
            ))}
          </svg>

          {columns.map(({ stage, x, boxes }) => (
            <div key={stage.key}>
              <p
                className="absolute text-center text-[9px] font-semibold uppercase tracking-[0.18em] text-muted-foreground"
                style={{ left: x, top: 0, width: FLOW.cardW }}
              >
                {stage.title}
              </p>

              {stage.nodes.map((node, nodeIndex) => {
                const box = boxes[nodeIndex];
                const NodeIcon = node.icon;
                const inner = (
                  <span
                    className="flex h-full w-full items-center gap-2 rounded-xl border border-border bg-[#0b1220] px-2.5 transition group-hover:border-primary/40"
                    style={{ boxShadow: "0 4px 14px rgba(2, 6, 18, 0.45)" }}
                  >
                    <span
                      className="grid h-6 w-6 shrink-0 place-items-center rounded-lg"
                      style={{
                        backgroundColor: `${node.tone}1f`,
                        color: node.tone,
                      }}
                    >
                      <NodeIcon className="h-3 w-3" />
                    </span>
                    <span className="min-w-0 flex-1 text-left">
                      <span className="block truncate text-[11px] font-medium text-foreground">
                        {node.label}
                      </span>
                      {node.caption ? (
                        <span className="block truncate text-[9px] text-muted-foreground">
                          {node.caption}
                        </span>
                      ) : null}
                    </span>
                  </span>
                );

                const style = {
                  left: x,
                  top: box.y,
                  width: FLOW.cardW,
                  height: box.height,
                } as const;

                return stage.slug ? (
                  <Link
                    key={node.label}
                    href={dataBeltHref(stage.slug)}
                    className="group absolute"
                    style={style}
                  >
                    {inner}
                  </Link>
                ) : (
                  <span key={node.label} className="group absolute" style={style}>
                    {inner}
                  </span>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────── volume bar chart ─────────────────────────── */

function VolumeChart({ series }: { series: VolumeBar[] }) {
  const peak = Math.max(...series.map(barTotal), 0);
  // A ceiling that divides into four clean ticks at any magnitude — a 90-day
  // roll-up is an order of magnitude bigger than a single day.
  const ceiling = niceCeiling(peak);
  const ticks = [ceiling, ceiling * 0.75, ceiling * 0.5, ceiling * 0.25, 0];

  return (
    <div className="mt-3 flex min-h-0 flex-1 flex-col">
      {/* Plot row: axis gutter + plot, both exactly the same height so a tick
          lines up with the gridline it names. */}
      <div className="flex min-h-0 flex-1 gap-2">
        {/* Gutter is sized to the widest tick ("750 GB" at 9px is ~32px), not
            padded out — extra width here just pushes the plot right and leaves
            a gap between the labels and the first bar. */}
        <div className="flex h-full w-9 shrink-0 flex-col justify-between whitespace-nowrap text-right text-[9px] leading-none text-muted-foreground">
          {ticks.map((tick) => (
            <span key={tick}>{formatVolume(tick)}</span>
          ))}
        </div>

        {/* The plot owns a definite height via flex, which every bar and
            segment below needs: a percentage height against an auto-height
            parent resolves to auto and collapses the chart. */}
        <div className="relative min-h-[140px] min-w-0 flex-1">
          <div className="pointer-events-none absolute inset-0 flex flex-col justify-between">
            {ticks.map((tick) => (
              <span key={tick} className="h-px w-full bg-border/60" />
            ))}
          </div>

          <div className="relative flex h-full items-stretch gap-1">
            {series.map((bar) => {
              const total = barTotal(bar);
              return (
                <div
                  key={bar.day}
                  className="group flex h-full min-w-0 flex-1 flex-col justify-end"
                  title={`${bar.day} · ${total} GB`}
                >
                  <div
                    className="mx-auto flex w-[62%] max-w-[30px] flex-col-reverse overflow-hidden rounded-t-md transition group-hover:brightness-125"
                    style={{ height: `${(total / ceiling) * 100}%` }}
                  >
                    {volumeLegend.map((series) => (
                      <span
                        key={series.key}
                        className="w-full shrink-0"
                        style={{
                          height: `${(bar[series.key] / total) * 100}%`,
                          backgroundColor: series.color,
                        }}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Day labels sit outside the plot row, indented past the axis gutter
          (w-14 + gap-2) so each label centres under its bar. */}
      <div className="mt-1.5 flex shrink-0 gap-1 pl-11">
        {series.map((bar) => (
          <span
            key={bar.day}
            className="min-w-0 flex-1 truncate text-center text-[9px] text-muted-foreground"
          >
            {bar.day}
          </span>
        ))}
      </div>
    </div>
  );
}

/* ────────────────────────── quality donut ─────────────────────────────── */

function QualityDonut() {
  const { score, passed, failed, warnings, total } = qualityBreakdown;
  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  const filled = (score / 100) * circumference;

  return (
    <div className="mt-3 flex min-h-0 flex-1 items-center gap-4">
      <div className="relative grid h-[116px] w-[116px] shrink-0 place-items-center">
        <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
          <circle
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth="10"
            className="text-foreground/[0.07]"
          />
          <circle
            cx="60"
            cy="60"
            r={radius}
            fill="none"
            stroke="#22c55e"
            strokeWidth="10"
            strokeLinecap="round"
            strokeDasharray={`${filled} ${circumference - filled}`}
          />
        </svg>
        <span className="absolute text-center">
          <span className="block text-[20px] font-semibold leading-none text-foreground">
            {score}
          </span>
          <span className="text-[9px] text-muted-foreground">/ 100</span>
        </span>
      </div>

      <ul className="min-w-0 flex-1 space-y-2">
        {[
          { label: "Passed", value: passed, color: "#22c55e" },
          { label: "Failed", value: failed, color: "#ef4444" },
          { label: "Warnings", value: warnings, color: "#f59e0b" },
          { label: "Total Checks", value: total, color: "#64748b" },
        ].map((row) => (
          <li key={row.label} className="text-[12px]">
            <Link
              href={dataBeltHref("data-quality")}
              className="-mx-1 flex items-center gap-2.5 rounded-lg px-1 py-0.5 transition hover:bg-foreground/[0.06]"
            >
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: row.color }}
            />
            <span className="flex-1 truncate text-muted-foreground">
              {row.label}
            </span>
            <span className="text-[13px] font-semibold text-foreground">
              {row.value}
            </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ────────────────────────── pipeline run row ──────────────────────────── */

const runStatusMeta: Record<
  PipelineRun["status"],
  { label: string; className: string; icon: LucideIcon }
> = {
  success: {
    label: "Success",
    className: "bg-success/12 text-success",
    icon: CheckCircle2,
  },
  running: {
    label: "Running",
    className: "bg-info/12 text-info",
    icon: Loader2,
  },
  failed: {
    label: "Failed",
    className: "bg-destructive/12 text-destructive",
    icon: XCircle,
  },
};

/* ──────────────────────────────── page ────────────────────────────────── */

export function DataBeltOverview() {
  const router = useRouter();
  const [range, setRange] = useState<TimeRange>(timeRanges[1]);
  const [rangeOpen, setRangeOpen] = useState(false);
  const [granularity, setGranularity] = useState<Granularity>(
    timeRanges[1].granularity,
  );
  const [grainOpen, setGrainOpen] = useState(false);
  const [question, setQuestion] = useState("");

  // Everything on the page reads from the selected window, so the picker is a
  // real filter rather than a label.
  const metrics = useMemo(() => buildMetrics(range), [range]);
  const series = useMemo(
    () => bucketVolume(sliceVolume(range.days), granularity),
    [range, granularity],
  );
  const runs = useMemo(() => runsInRange(range.days), [range]);

  function pickRange(next: TimeRange) {
    setRange(next);
    // A 90-day span at daily resolution is 90 slivers; move to the bucketing
    // that suits the new window, which the user can still override.
    setGranularity(next.granularity);
    setRangeOpen(false);
  }

  function askNova(prompt: string) {
    const value = prompt.trim();
    if (!value) return;
    // Nova already knows how to answer; the belt hands the question over
    // rather than growing a second assistant of its own.
    router.push(`/ai?prompt=${encodeURIComponent(value)}`);
  }

  return (
    <div className="flex flex-col gap-3">
      {/* ── header ────────────────────────────────────────────────────── */}
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <nav className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <Link href={dataBeltHref("overview")} className="hover:text-foreground">
              Data Belt
            </Link>
            <ChevronRight className="h-3 w-3" />
            <span className="text-foreground">Overview</span>
          </nav>
          <h1 className="mt-0.5 text-[22px] font-semibold leading-tight tracking-tight text-foreground">
            Data Belt
          </h1>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Unify your data. From ingestion to insights — built for modern teams.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div className="relative">
            <button
              type="button"
              aria-expanded={rangeOpen}
              onClick={() => setRangeOpen((open) => !open)}
              className="orion-glass-control flex h-9 items-center gap-2 rounded-lg px-3 text-[12px] text-foreground"
            >
              {range.label}
              <ChevronDown
                className={cn(
                  "h-3.5 w-3.5 text-muted-foreground transition-transform",
                  rangeOpen && "rotate-180",
                )}
              />
            </button>
            {rangeOpen ? (
              <>
                <button
                  type="button"
                  aria-label="Close range picker"
                  onClick={() => setRangeOpen(false)}
                  className="fixed inset-0 z-30 cursor-default"
                />
                <div className="neon-panel absolute right-0 top-11 z-40 w-44 rounded-xl p-1.5">
                  {timeRanges.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => pickRange(option)}
                      className={cn(
                        "block w-full rounded-lg px-2.5 py-2 text-left text-[12px] transition hover:bg-foreground/[0.06]",
                        option.id === range.id
                          ? "text-primary"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </>
            ) : null}
          </div>

          <button
            type="button"
            onClick={() => {
              toast.info("Pipeline builder is not available yet", {
                description: "The Pipelines surface is still scaffolding.",
              });
              router.push(dataBeltHref("pipelines"));
            }}
            className="orion-add-widget flex h-9 items-center gap-2 rounded-lg px-3.5 text-[12px] font-semibold transition hover:brightness-110 active:scale-[0.98]"
          >
            <Plus className="h-4 w-4" />
            Create Pipeline
          </button>
        </div>
      </header>

      {/* ── live workspace status, from the Data Belt API ─────────────── */}
      <WorkspaceStatusStrip />

      {/* ── sample telemetry for the selected window ──────────────────── */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-6">
        {metrics.map((metric) => (
          <MetricCard key={metric.id} metric={metric} />
        ))}
      </section>

      {/* ── section shortcuts ─────────────────────────────────────────── */}
      {/* Each shortcut is its own card rather than a cell in one panel, so the
          row reads as eleven destinations instead of one striped block. */}
      <section className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6 2xl:grid-cols-11">
        {sectionShortcuts.map((shortcut) => {
          const Icon = shortcut.icon;
          return (
            <Link
              key={shortcut.slug}
              href={dataBeltHref(shortcut.slug)}
              className="orion-panel orion-panel-hover group flex flex-col items-center gap-1.5 px-2 py-3 text-center"
            >
              <span
                className="grid h-9 w-9 place-items-center rounded-xl transition group-hover:scale-105"
                style={{
                  backgroundColor: `${shortcut.tone}1f`,
                  color: shortcut.tone,
                }}
              >
                <Icon className="h-[18px] w-[18px]" />
              </span>
              <span className="w-full truncate text-[11px] font-semibold text-foreground">
                {shortcut.label}
              </span>
              <span className="w-full truncate text-[9px] text-muted-foreground">
                {shortcut.caption}
              </span>
            </Link>
          );
        })}
      </section>

      {/* ── flow + health ─────────────────────────────────────────────── */}
      <section className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="orion-panel min-w-0 p-4">
          <header className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-[13px] font-semibold text-foreground">
                End-to-End Data Pipeline
              </h2>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                From source to insights — orchestrated by Orion.
              </p>
            </div>
            <Link
              href={dataBeltHref("pipelines")}
              className="orion-glass-control flex h-8 items-center gap-1.5 rounded-lg px-3 text-[11px] text-foreground"
            >
              View Pipeline Templates
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </header>
          <div className="mt-4">
            <FlowDiagram />
          </div>
        </div>

        <div className="orion-panel flex min-w-0 flex-col p-4">
          <header className="flex items-center justify-between gap-2">
            <h2 className="text-[13px] font-semibold text-foreground">
              Platform Health
            </h2>
            <Link
              href={dataBeltHref("monitoring")}
              className="text-[11px] text-primary transition hover:text-primary/80"
            >
              View details
            </Link>
          </header>

          <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-success">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-success" />
            </span>
            All Systems Operational
          </p>

          {/* Each service is its own bordered row, so the panel reads as a
              status table rather than a run of loose text. */}
          <ul className="mt-3 flex flex-col gap-1.5">
            {platformServices.map((service) => {
              const Icon = service.icon;
              return (
                <li key={service.name}>
                  <Link
                    href={dataBeltHref(service.slug)}
                    className="flex items-center gap-2.5 rounded-xl border border-border bg-foreground/[0.03] px-2.5 py-2 transition hover:border-primary/30 hover:bg-foreground/[0.07]"
                  >
                    <span
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-lg"
                      style={{
                        backgroundColor: `${service.tone}1f`,
                        color: service.tone,
                      }}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-[11px] text-foreground">
                      {service.name}
                    </span>
                    <span className="shrink-0 rounded-full bg-success/12 px-2 py-0.5 text-[9px] font-medium text-success">
                      Healthy
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* ── volume / quality / runs ───────────────────────────────────── */}
      <section className="grid gap-3 xl:grid-cols-[1.3fr_1fr_1fr]">
        {/* Flex column: this panel is stretched by the taller Recent Runs panel
            beside it, so the plot takes the slack instead of leaving a band of
            dead space under the day labels. */}
        <div className="orion-panel flex min-w-0 flex-col p-4">
          <header className="flex shrink-0 items-center justify-between gap-2">
            <h2 className="text-[13px] font-semibold text-foreground">
              Data Volume Over Time
            </h2>
            <div className="relative">
              <button
                type="button"
                aria-expanded={grainOpen}
                onClick={() => setGrainOpen((open) => !open)}
                className="orion-glass-control flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[10px] text-foreground"
              >
                {
                  granularityOptions.find((o) => o.id === granularity)?.label
                }
                <ChevronDown
                  className={cn(
                    "h-3 w-3 text-muted-foreground transition-transform",
                    grainOpen && "rotate-180",
                  )}
                />
              </button>
              {grainOpen ? (
                <>
                  <button
                    type="button"
                    aria-label="Close granularity picker"
                    onClick={() => setGrainOpen(false)}
                    className="fixed inset-0 z-30 cursor-default"
                  />
                  <div className="neon-panel absolute right-0 top-8 z-40 w-32 rounded-xl p-1.5">
                    {granularityOptions.map((option) => {
                      // Bucketing finer than the window is meaningless.
                      const tooCoarse =
                        (option.id === "weekly" && range.days < 7) ||
                        (option.id === "monthly" && range.days < 30);
                      return (
                        <button
                          key={option.id}
                          type="button"
                          disabled={tooCoarse}
                          onClick={() => {
                            setGranularity(option.id);
                            setGrainOpen(false);
                          }}
                          className={cn(
                            "block w-full rounded-lg px-2.5 py-1.5 text-left text-[11px] transition hover:bg-foreground/[0.06] disabled:cursor-not-allowed disabled:opacity-40",
                            option.id === granularity
                              ? "text-primary"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : null}
            </div>
          </header>
          <div className="mt-2 flex shrink-0 flex-wrap justify-end gap-3">
            {volumeLegend.map((series) => (
              <span
                key={series.key}
                className="flex items-center gap-1.5 text-[10px] text-muted-foreground"
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: series.color }}
                />
                {series.label}
              </span>
            ))}
          </div>
          <VolumeChart series={series} />
        </div>

        {/* Same stretch as the volume panel: the taller Recent Runs panel sets
            this row's height, so the donut takes the slack and the footnotes
            sit at the bottom instead of the content bunching at the top. */}
        <div className="orion-panel flex min-w-0 flex-col p-4">
          <header className="flex shrink-0 items-center justify-between gap-2">
            <h2 className="text-[13px] font-semibold text-foreground">
              Data Quality Overview
            </h2>
            <Link
              href={dataBeltHref("data-quality")}
              className="text-[11px] text-primary transition hover:text-primary/80"
            >
              View full report
            </Link>
          </header>
          <QualityDonut />
          <div className="mt-3 shrink-0 border-t border-border pt-3">
            <p className="flex items-center gap-1 text-[10px] text-success">
              <TrendingUp className="h-3 w-3" />
              {qualityBreakdown.delta}
            </p>
            <p className="mt-1 text-[10px] text-muted-foreground">
              {qualityBreakdown.note}
            </p>
          </div>
        </div>

        <div className="orion-panel min-w-0 p-4">
          <header className="flex items-center justify-between gap-2">
            <h2 className="text-[13px] font-semibold text-foreground">
              Recent Pipeline Runs
            </h2>
            <Link
              href={dataBeltHref("pipelines")}
              className="text-[11px] text-primary transition hover:text-primary/80"
            >
              View all
            </Link>
          </header>

          {/* Header columns line up with the boxed rows below, so the panel
              reads as a table rather than a list with a caption. */}
          <div className="mt-2 grid grid-cols-[1.4fr_0.9fr_0.8fr_1fr] gap-2 px-2.5 pb-1.5 text-[9px] uppercase tracking-wider text-muted-foreground">
            <span>Pipeline</span>
            <span>Status</span>
            <span>Duration</span>
            <span className="text-right">Started</span>
          </div>

          {runs.length === 0 ? (
            <p className="mt-4 text-[11px] text-muted-foreground">
              No pipeline runs started in this window.
            </p>
          ) : null}

          <ul className="flex flex-col gap-1.5">
            {runs.map((run) => {
              const meta = runStatusMeta[run.status];
              return (
                <li key={run.id}>
                  <Link
                    href={dataBeltHref("pipelines")}
                    className="grid grid-cols-[1.4fr_0.9fr_0.8fr_1fr] items-center gap-2 rounded-xl border border-border bg-foreground/[0.03] px-2.5 py-2 text-[11px] transition hover:border-primary/30 hover:bg-foreground/[0.07]"
                  >
                  <span className="truncate font-mono text-[10px] text-foreground">
                    {run.pipeline}
                  </span>
                  <span>
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-medium",
                        meta.className,
                      )}
                    >
                      <meta.icon
                        className={cn(
                          "h-2.5 w-2.5",
                          // A run in flight is the one status that is still
                          // changing; spin it so the table reads as live.
                          run.status === "running" && "animate-spin",
                        )}
                      />
                      {meta.label}
                    </span>
                  </span>
                  <span className="truncate text-muted-foreground">
                    {run.duration}
                  </span>
                  <span className="truncate text-right text-muted-foreground">
                    {formatAge(run.ageHours)}
                  </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* ── Nova strip ────────────────────────────────────────────────── */}
      <section className="orion-panel flex flex-wrap items-center gap-3 p-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
          <Sparkles className="h-4 w-4" />
        </span>
        <div className="min-w-[200px] flex-1">
          <p className="text-[12px] font-semibold text-foreground">
            Turn your data into intelligence with Nova
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Ask questions, compare pipelines, or get insights from your data — in
            natural language.
          </p>
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            askNova(question);
          }}
          className="orion-glass-control flex h-9 min-w-[240px] flex-1 items-center gap-2 rounded-lg px-3"
        >
          <input
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ask Nova... e.g. 'Show me last month's sales by region'"
            className="min-w-0 flex-1 bg-transparent text-[11px] text-foreground outline-none placeholder:text-muted-foreground"
          />
          <button
            type="submit"
            aria-label="Ask Nova"
            disabled={!question.trim()}
            className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-primary text-primary-foreground transition hover:brightness-110 disabled:opacity-40"
          >
            <Send className="h-3 w-3" />
          </button>
        </form>

        <button
          type="button"
          onClick={() =>
            askNova(
              "Generate a data pipeline for me. Ask me what sources and destinations I need.",
            )
          }
          className="orion-add-widget flex h-9 shrink-0 items-center gap-2 rounded-lg px-3.5 text-[12px] font-semibold transition hover:brightness-110 active:scale-[0.98]"
        >
          <Sparkles className="h-4 w-4" />
          Generate Pipeline with AI
        </button>
      </section>

      {/* The page is populated with sample telemetry; say so once, quietly,
          rather than letting the numbers imply a live platform. */}
      <p className="px-1 pb-1 text-[10px] text-muted-foreground">
        Sample data — the Data Belt is not connected to a live platform yet.
      </p>
    </div>
  );
}
