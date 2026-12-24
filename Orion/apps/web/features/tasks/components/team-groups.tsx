"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Bug, UsersRound } from "lucide-react";

import type { ApiTask } from "@/features/crm/api";
import { cn } from "@/shared/lib/utils";
import { isLate, shortDay, stageMeta } from "../api";
import { PriorityBadge, TimelinessBadge, priorityRank } from "../priority";

const open = (t: ApiTask) => t.stage !== "done";
/** Most pressing first: priority, then late, then soonest due. */
export const byUrgency = (a: ApiTask, b: ApiTask) =>
  priorityRank(a.priority) - priorityRank(b.priority) || Number(isLate(b)) - Number(isLate(a)) || (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999");
const byDelivered = (a: ApiTask, b: ApiTask) => (b.completed_at ?? "").localeCompare(a.completed_at ?? "");

/** One task as a row: priority, title, who, due date and stage. */
export function TaskLine({ task, onOpen, who = true, delivered = false }: { task: ApiTask; onOpen?: (t: ApiTask) => void; who?: boolean; delivered?: boolean }) {
  const inner = (
    <>
      <PriorityBadge priority={task.priority} />
      <span className={cn("min-w-0 flex-1 basis-40 truncate text-sm text-foreground", delivered && "opacity-75")}>
        {task.kind === "bug" ? <Bug className="mr-1.5 inline h-3.5 w-3.5 text-destructive" aria-label="Bug" /> : null}{task.title}
      </span>
      {who ? <span className="w-32 truncate text-xs text-muted-foreground">{task.assignee_name ?? "Nobody yet"}</span> : null}
      {delivered ? (
        <>
          <span className="w-24 text-right text-xs text-muted-foreground">{task.completed_at ? shortDay(task.completed_at.slice(0, 10)) : "—"}</span>
          <TimelinessBadge task={task} />
        </>
      ) : (
        <>
          <span className={cn("w-24 text-right text-xs text-muted-foreground", isLate(task) && "font-medium text-destructive")}>{task.due_date ? `${isLate(task) ? "Late · " : ""}${shortDay(task.due_date)}` : "No due date"}</span>
          <span className={cn("rounded border px-2 py-0.5 text-xs", stageMeta(task.stage).badge)}>{stageMeta(task.stage).label}</span>
        </>
      )}
    </>
  );
  const row = "flex w-full flex-wrap items-center gap-x-3 gap-y-1 py-2 text-left hover:text-primary";
  return onOpen
    ? <button type="button" onClick={() => onOpen(task)} className={row}>{inner}</button>
    : <Link href={`/tasks?task=${task.id}`} className={row}>{inner}</Link>;
}

export function TaskList({ tasks, onOpen, who = true, delivered = false, limit = 6, empty = "Nothing here." }: {
  tasks: ApiTask[]; onOpen?: (t: ApiTask) => void; who?: boolean; delivered?: boolean; limit?: number; empty?: string;
}) {
  const [all, setAll] = useState(false);
  if (!tasks.length) return <p className="py-2 text-xs text-muted-foreground">{empty}</p>;
  const order = [...tasks].sort(delivered ? byDelivered : byUrgency);
  return (
    <>
      <ul className="divide-y divide-border">{(all ? order : order.slice(0, limit)).map((t) => <li key={t.id}><TaskLine task={t} onOpen={onOpen} who={who} delivered={delivered} /></li>)}</ul>
      {order.length > limit ? <button type="button" onClick={() => setAll(!all)} className="mt-1 text-xs font-medium text-primary">{all ? "Show fewer" : `Show all ${order.length}`}</button> : null}
    </>
  );
}

/** Counts for a set of tasks: open, late, P0/P1 open, delivered and on time. */
export function workCounts(tasks: ApiTask[]) {
  const done = tasks.filter((t) => !open(t));
  const judged = done.filter((t) => t.timeliness);
  return {
    open: tasks.filter(open).length,
    late: tasks.filter(isLate).length,
    pressing: tasks.filter((t) => open(t) && priorityRank(t.priority) <= 1).length,
    done: done.length,
    onTime: judged.length ? Math.round((judged.filter((t) => t.timeliness !== "late").length / judged.length) * 100) : null,
  };
}

export function Counts({ tasks, className }: { tasks: ApiTask[]; className?: string }) {
  const c = workCounts(tasks);
  return (
    <p className={cn("flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums", className)}>
      <span><strong className="font-semibold text-foreground">{c.open}</strong> open</span>
      {c.pressing ? <span className="text-orange-400">{c.pressing} P0/P1</span> : null}
      {c.late ? <span className="text-destructive">{c.late} late</span> : null}
      <span>{c.done} delivered</span>
      {c.onTime !== null ? <span>{c.onTime}% on time</span> : null}
    </p>
  );
}

/** Every team's work, a section each, with a last section for work in no team. */
export function TeamGroups({ tasks, teams, onOpen }: { tasks: ApiTask[]; teams: { id: string; name: string }[]; onOpen?: (t: ApiTask) => void }) {
  const known = new Set(teams.map((t) => t.id));
  const groups = [
    ...teams.map((t) => ({ id: t.id, name: t.name, rows: tasks.filter((x) => x.team_id === t.id) })),
    // a team you can't see in the list still shows by name
    ...[...new Map(tasks.filter((x) => x.team_id && !known.has(x.team_id)).map((x) => [x.team_id!, x.team_name ?? "Another team"]))].map(([id, name]) => ({ id, name, rows: tasks.filter((x) => x.team_id === id) })),
    { id: "", name: "No team", rows: tasks.filter((x) => !x.team_id) },
  ].filter((g) => g.rows.length);
  if (!groups.length) return <p className="p-6 text-center text-sm text-muted-foreground">No tasks match.</p>;
  return (
    <div className="grid gap-3 p-3 xl:grid-cols-2">
      {groups.map((g) => {
        const live = g.rows.filter(open), done = g.rows.filter((t) => !open(t));
        return (
          <section key={g.id || "none"} aria-label={g.name} className="min-w-0 rounded-xl border border-border bg-foreground/[0.02] p-3">
            <header className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground"><UsersRound className="h-4 w-4 text-primary" aria-hidden="true" />{g.name}</h2>
                <Counts tasks={g.rows} className="mt-1" />
              </div>
              {g.id && known.has(g.id) ? <Link href={`/team?view=teams&id=${g.id}`} className="inline-flex items-center gap-1 text-xs font-medium text-primary">Open team<ArrowUpRight className="h-3 w-3" aria-hidden="true" /></Link> : null}
            </header>
            <div className="mt-2"><TaskList tasks={live} onOpen={onOpen} empty="Nothing open." /></div>
            {done.length ? (
              <details className="mt-2 border-t border-border pt-2">
                <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">Delivered ({done.length})</summary>
                <TaskList tasks={done} onOpen={onOpen} delivered limit={5} />
              </details>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}
