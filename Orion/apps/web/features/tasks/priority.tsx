import type { ApiTask } from "@/features/crm/api";
import { cn } from "@/shared/lib/utils";

/** Priority, most pressing first: P0 (urgent) to P3 (low). */
export const PRIORITIES = [
  { id: "urgent", code: "P0", label: "Urgent", color: "#ef4444", badge: "border-red-500/35 bg-red-500/15 text-red-400" },
  { id: "high", code: "P1", label: "High", color: "#f97316", badge: "border-orange-500/30 bg-orange-500/10 text-orange-400" },
  { id: "medium", code: "P2", label: "Medium", color: "#f59e0b", badge: "border-amber-500/25 bg-amber-500/10 text-amber-400" },
  { id: "low", code: "P3", label: "Low", color: "#22c55e", badge: "border-emerald-500/25 bg-emerald-500/10 text-emerald-400" },
] as const satisfies readonly { id: ApiTask["priority"]; code: string; label: string; color: string; badge: string }[];

export const priorityMeta = (p: ApiTask["priority"]) => PRIORITIES.find((x) => x.id === p) ?? PRIORITIES[2];
/** For sorting: 0 is most pressing. */
export const priorityRank = (p: ApiTask["priority"]) => PRIORITIES.findIndex((x) => x.id === p);

export function PriorityBadge({ priority, full = false, className }: { priority: ApiTask["priority"]; full?: boolean; className?: string }) {
  const m = priorityMeta(priority);
  return (
    <span title={`${m.code} · ${m.label} priority`} className={cn("inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-xs font-semibold tabular-nums", m.badge, className)}>
      {m.code}{full ? <span className="ml-1 font-normal">{m.label}</span> : null}
    </span>
  );
}

const TIMELINESS = {
  early: { label: "Early", badge: "border-sky-500/25 bg-sky-500/10 text-sky-400" },
  on_time: { label: "On time", badge: "border-emerald-500/25 bg-emerald-500/10 text-emerald-400" },
  late: { label: "Late", badge: "border-red-500/25 bg-red-500/10 text-red-400" },
} as const;

/** How finished work went against its first due date. */
export function TimelinessBadge({ task }: { task: ApiTask }) {
  if (!task.timeliness) return <span className="rounded border border-border px-1.5 py-0.5 text-xs text-muted-foreground">No due date</span>;
  const m = TIMELINESS[task.timeliness];
  return <span className={cn("rounded border px-1.5 py-0.5 text-xs", m.badge)}>{m.label}</span>;
}
