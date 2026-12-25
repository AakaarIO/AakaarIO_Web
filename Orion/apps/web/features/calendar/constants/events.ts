import type { CalendarEventKind } from "../types";

/** The light card an event is drawn as on the grid: a soft body, a deeper band, dark text. */
export interface EventCardPalette {
  /** The card. */
  body: string;
  /** The band along the top that holds the label chip. */
  band: string;
  border: string;
  /** Dark text in the hue, for the time on short cards and the focus ring. */
  ink: string;
}

export const eventKindMeta: Record<
  CalendarEventKind,
  { label: string; color: string; className: string; card: EventCardPalette }
> = {
  meeting: {
    label: "Meeting",
    color: "#34c38f",
    className: "border-emerald-500/25 bg-emerald-500/15 text-emerald-100",
    card: { body: "#eef8f2", band: "#d6eedf", border: "#cbe6d6", ink: "#167a4a" },
  },
  call: {
    label: "Call",
    color: "#4a9eff",
    className: "border-sky-500/25 bg-sky-500/15 text-sky-100",
    card: { body: "#ecf3fd", band: "#d3e4fa", border: "#c6dbf6", ink: "#1f5fbf" },
  },
  task: {
    label: "Task",
    color: "#9b7cff",
    className: "border-violet-500/25 bg-violet-500/15 text-violet-100",
    card: { body: "#f3effd", band: "#e2d9fa", border: "#d8cbf5", ink: "#6941c6" },
  },
  review: {
    label: "Review",
    color: "#f5a524",
    className: "border-amber-500/25 bg-amber-500/15 text-amber-100",
    card: { body: "#fdf6e9", band: "#f8e6c4", border: "#f0dab0", ink: "#a35f00" },
  },
  other: {
    label: "Other",
    color: "#94a3b8",
    className: "border-slate-500/25 bg-slate-500/15 text-slate-100",
    card: { body: "#f2f4f7", band: "#e3e7ed", border: "#d6dbe3", ink: "#475467" },
  },
};
