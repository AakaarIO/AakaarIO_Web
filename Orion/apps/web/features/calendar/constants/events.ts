import type { CalendarEventKind } from "../types";

export const eventKindMeta: Record<CalendarEventKind, { label: string; color: string; className: string }> = {
  meeting: { label: "Meeting", color: "#38bdf8", className: "border-sky-500/25 bg-sky-500/15 text-sky-100" },
  call: { label: "Call", color: "#10d6ad", className: "border-emerald-500/25 bg-emerald-500/15 text-emerald-100" },
  task: { label: "Task", color: "#9b7cff", className: "border-violet-500/25 bg-violet-500/15 text-violet-100" },
  review: { label: "Review", color: "#f59e0b", className: "border-amber-500/25 bg-amber-500/15 text-amber-100" },
  other: { label: "Other", color: "#64748b", className: "border-slate-500/25 bg-slate-500/15 text-slate-100" },
};
