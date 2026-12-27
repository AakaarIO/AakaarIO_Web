"use client";

import { CalendarClock, CheckSquare, Clock3, Palmtree, UsersRound, Workflow, type LucideIcon } from "lucide-react";
import type { Category, Note } from "@/features/people/api";
import { cn } from "@/shared/lib/utils";

export const CATEGORY: Record<Category, { label: string; icon: LucideIcon; tone: string }> = {
  task: { label: "Tasks", icon: CheckSquare, tone: "text-primary bg-primary/10" },
  leave: { label: "Leave", icon: Palmtree, tone: "text-success bg-success/10" },
  meeting: { label: "Meetings", icon: CalendarClock, tone: "text-info bg-info/10" },
  attendance: { label: "Attendance", icon: Clock3, tone: "text-warning bg-warning/10" },
  team: { label: "Your team", icon: UsersRound, tone: "text-foreground bg-foreground/10" },
  automation: { label: "Automations", icon: Workflow, tone: "text-primary bg-primary/10" },
};

export function ago(iso: string, now = Date.now()) {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  if (s < 7 * 86400) return `${Math.round(s / 86400)} d ago`;
  return new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

/** Facts worth a glance in a list; the email carries all of them. */
const SHOWN = new Set(["When", "Due", "Time", "Location", "Days", "Note", "Days late"]);

export function NoteRow({
  note,
  onOpen,
  compact = false,
}: {
  note: Note;
  onOpen: (note: Note) => void;
  compact?: boolean;
}) {
  const meta = CATEGORY[note.category] ?? CATEGORY.team;
  const Icon = meta.icon;
  const facts = note.facts.filter(([k]) => SHOWN.has(k)).slice(0, compact ? 1 : 3);
  return (
    <button
      type="button"
      onClick={() => onOpen(note)}
      className={cn(
        "flex w-full gap-3 rounded-2xl border border-border/60 p-3.5 text-left transition hover:bg-glass-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        note.read ? "bg-card/40" : "bg-primary/[0.06]",
      )}
    >
      <span className={cn("mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl", meta.tone)}>
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className={cn("truncate text-sm", note.read ? "font-medium" : "font-semibold")}>{note.title}</span>
          {!note.read && <span className="h-2 w-2 shrink-0 rounded-full bg-primary" aria-label="Unread" />}
        </span>
        {note.body ? <span className="mt-0.5 block text-xs text-muted-foreground">{note.body}</span> : null}
        {facts.length ? (
          <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
            {facts.map(([k, v]) => (
              <span key={k} className="max-w-full truncate">
                <span className="text-muted-foreground/70">{k}:</span> {v}
              </span>
            ))}
          </span>
        ) : null}
      </span>
      <span className="shrink-0 text-[11px] text-muted-foreground">{ago(note.at)}</span>
    </button>
  );
}
