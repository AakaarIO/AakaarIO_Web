"use client";

import Link from "next/link";
import { CalendarClock, CalendarPlus, Check, MailPlus, MailWarning, Circle, ContactRound, ListTodo, Loader2, Minus, PencilLine, Repeat, Target, UserPlus, Users, Video, X } from "lucide-react";

import { cn } from "@/shared/lib/utils";
import type { PlanStep } from "../api";

const ICON: Record<PlanStep["action"], typeof Users> = {
  create_team: Users,
  add_to_team: UserPlus,
  create_task: ListTodo,
  update_task: PencilLine,
  create_session: Target,
  schedule_meeting: CalendarPlus,
  create_capsule: Video,
  schedule_capsule_meeting: Repeat,
  update_meeting: CalendarClock,
  create_lead: ContactRound,
  draft_email_reply: MailPlus,
  mark_email: MailWarning,
};

/** "Create the team **SDE team**" with the names in bold. */
export function Bold({ text }: { text: string }) {
  return <>{text.split("**").map((part, i) => (i % 2 ? <strong key={i} className="font-semibold text-foreground">{part}</strong> : part))}</>;
}

function Mark({ state }: { state: PlanStep["state"] }) {
  if (state === "running") return <Loader2 className="h-4 w-4 animate-spin text-primary motion-reduce:animate-none" aria-hidden="true" />;
  if (state === "done") return <Check className="h-4 w-4 text-success" aria-hidden="true" />;
  if (state === "failed") return <X className="h-4 w-4 text-destructive" aria-hidden="true" />;
  if (state === "skipped") return <Minus className="h-4 w-4 text-muted-foreground" aria-hidden="true" />;
  return <Circle className="h-4 w-4 text-muted-foreground/60" aria-hidden="true" />;
}

const SAID: Record<PlanStep["state"], string> = { waiting: "Not done yet", running: "Doing now", done: "Done", failed: "Couldn't be done", skipped: "Not done" };

/** The steps of a plan, each with how it went. */
export function PlanSteps({ steps, compact = false, onOpen }: { steps: PlanStep[]; compact?: boolean; onOpen?: () => void }) {
  return (
    <ol className="space-y-1.5">
      {steps.map((s, i) => {
        const Icon = ICON[s.action] ?? ListTodo;
        return (
          <li key={i} className={cn("flex items-start gap-2.5 rounded-xl border px-3 py-2", s.state === "running" ? "border-primary/40 bg-primary/[0.06]" : "border-border", s.state === "skipped" && "opacity-60")}>
            <span className="mt-0.5 flex shrink-0 items-center gap-1.5" title={SAID[s.state]}>
              <Mark state={s.state} />
              <span className="sr-only">{SAID[s.state]}: </span>
              {compact ? null : <Icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />}
            </span>
            <span className="min-w-0 flex-1 text-sm leading-relaxed text-muted-foreground">
              <span className="mr-1 text-xs tabular-nums text-muted-foreground/70">{i + 1}.</span>
              <Bold text={s.summary} />
              {s.note ? <span className={cn("mt-0.5 block text-xs", s.state === "failed" ? "text-destructive" : "text-amber-500")}>{s.note}</span> : null}
            </span>
            {s.state === "done" && s.href ? <Link href={s.href} onClick={onOpen} className="shrink-0 pt-0.5 text-xs font-medium text-primary underline-offset-2 hover:underline">Open</Link> : null}
          </li>
        );
      })}
    </ol>
  );
}
