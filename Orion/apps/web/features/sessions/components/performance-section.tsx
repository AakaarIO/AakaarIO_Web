"use client";

import { useState } from "react";
import { ArrowDown, ArrowLeft, Bug } from "lucide-react";

import { LevelBadge } from "@/features/access/components/level-badge";
import { SIZES, shortDay } from "@/features/tasks/api";
import { KpiCard } from "@/shared/components/ui/kpi-card";
import { friendlyError } from "@/shared/lib/friendly-error";
import { cn } from "@/shared/lib/utils";
import { AlarmClock, CheckCircle2, ClipboardList, Timer } from "lucide-react";
import { useProfile, useTeamPerformance, type Figures, type Profile } from "../api";

const PERIODS = [[7, "7 days"], [30, "30 days"], [90, "90 days"]] as const;
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const inTime = (p: Figures) => (p.on_time_percent === null ? "—" : `${p.on_time_percent}%`);

function Period({ days, onChange }: { days: number; onChange: (days: number) => void }) {
  return (
    <div className="flex rounded-lg border border-border p-0.5" role="group" aria-label="Period">
      {PERIODS.map(([n, label]) => <button key={n} type="button" aria-pressed={days === n} onClick={() => onChange(n)} className={cn("h-7 rounded-md px-3 text-xs", days === n ? "bg-foreground/10 text-foreground" : "text-muted-foreground")}>{label}</button>)}
    </div>
  );
}

function Trend({ trend }: { trend: Profile["trend"] }) {
  const peak = Math.max(1, ...trend.map((w) => w.done));
  const series = [["late", "Late", "bg-red-500"], ["none", "No due date", "bg-foreground/30"], ["in_time", "In time", "bg-emerald-500"]] as const;
  return (
    <section className="orion-panel p-4">
      <header className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-sm font-semibold text-foreground">Finished each week</h2>
        <p className="flex gap-3 text-xs text-muted-foreground">{[...series].reverse().map(([key, label, tone]) => <span key={key} className="flex items-center gap-1.5"><i className={cn("h-2.5 w-2.5 rounded-sm", tone)} />{label}</span>)}</p></header>
      <ol className="mt-4 flex h-36 items-end gap-2">
        {trend.map((w) => {
          const part = { in_time: w.in_time, late: w.late, none: w.done - w.in_time - w.late };
          return (
            <li key={w.week} className="flex h-full min-w-0 flex-1 flex-col justify-end text-center" aria-label={`Week of ${shortDay(w.week)}: ${w.done} finished, ${w.in_time} in time, ${w.late} late`}>
              <span className="mb-1 text-xs text-foreground tabular-nums">{w.done || ""}</span>
              <span className="mx-auto flex w-full max-w-9 flex-col overflow-hidden rounded-t" style={{ height: `${(70 * w.done) / peak}%` }}>
                {series.map(([key, , tone]) => (part[key] ? <span key={key} className={tone} style={{ flexGrow: part[key] }} /> : null))}
              </span>
              <span className="mt-1 truncate border-t border-border pt-1 text-xs text-muted-foreground">{shortDay(w.week)}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

const MARK = { early: ["Early", "text-emerald-500"], on_time: ["On time", "text-emerald-500"], late: ["Late", "text-destructive"] } as const;

/** One person's figures. `id` "me" is your own. */
export function PerformanceProfile({ id, onBack }: { id: string; onBack?: () => void }) {
  const [days, setDays] = useState(30);
  const { data: p, isLoading, isError, error } = useProfile(id, days);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          {onBack ? <button type="button" onClick={onBack} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" />Everyone</button> : null}
          {p && onBack ? <><h2 className="text-base font-semibold text-foreground">{p.name}</h2><LevelBadge level={p.level} /></> : null}
        </div>
        <Period days={days} onChange={setDays} />
      </div>
      {isLoading ? <div className="orion-panel h-64 animate-pulse" aria-busy="true" /> : isError || !p ? <p role="alert" className="orion-panel p-6 text-center text-sm text-muted-foreground">{friendlyError(error)}</p> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <KpiCard label="Finished" value={p.done.toLocaleString()} note={`Size points: ${p.points}`} icon={CheckCircle2} color="#22c55e" />
            <KpiCard label="In time" value={inTime(p)} note={p.on_time_percent === null ? "Nothing with a due date yet" : `${p.early} early, ${p.on_time} on time`} icon={Timer} color="#6aa9ff" />
            <KpiCard label="Finished late" value={p.late.toLocaleString()} note={p.late ? `${plural(p.average_delay_days, "day")} late on average` : "None"} icon={AlarmClock} color="#ef4444" />
            <KpiCard label="Open now" value={p.open.toLocaleString()} note={`${p.overdue} overdue, ${p.in_review} in review`} icon={ClipboardList} color="#f5b84a" />
          </div>
          <p className="text-xs text-muted-foreground">
            Timing is judged by the first due date and the day work was handed in. Due dates were extended {plural(p.extensions, "time")}, and work was sent back {plural(p.sent_back, "time")}.
          </p>
          <Trend trend={p.trend} />
          <section className="orion-panel p-4"><h2 className="text-sm font-semibold text-foreground">Finished recently</h2>
            {p.recent.length ? (
              <ul className="mt-1 divide-y divide-border">
                {p.recent.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2.5 text-sm">
                    <span className="min-w-0 break-words text-foreground">{t.kind === "bug" ? <Bug className="mr-1.5 inline h-3.5 w-3.5 text-destructive" aria-label="Bug" /> : null}{t.title} <span className="text-xs text-muted-foreground">{SIZES[t.size]}</span></span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      Handed in {shortDay(t.handed_in)}{t.original_due_date ? `, due ${shortDay(t.original_due_date)}` : ""}{t.extended ? " (extended)" : ""}{" · "}
                      {t.timeliness ? <span className={MARK[t.timeliness][1]}>{MARK[t.timeliness][0]}{t.days_late ? ` by ${plural(Math.abs(t.days_late), "day")}` : ""}</span> : "No due date"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : <p className="mt-2 text-xs text-muted-foreground">Nothing finished in this period.</p>}
          </section>
        </>
      )}
    </div>
  );
}

type SortKey = "name" | "done" | "points" | "early" | "on_time" | "late" | "on_time_percent" | "average_delay_days" | "overdue";
const COLUMNS: [SortKey, string][] = [["name", "Name"], ["done", "Finished"], ["points", "Size points"], ["early", "Early"], ["on_time", "On time"], ["late", "Late"], ["on_time_percent", "In time"], ["average_delay_days", "Avg delay"], ["overdue", "Overdue now"]];

/** Everyone the signed-in person manages. Sorted as they choose; nobody is ranked. */
export function PerformanceSection() {
  const [days, setDays] = useState(30);
  const [open, setOpen] = useState<string | null>(null);
  const [sort, setSort] = useState<SortKey>("name");
  const { data, isLoading, isError, error } = useTeamPerformance(days);
  if (open) return <PerformanceProfile id={open} onBack={() => setOpen(null)} />;
  const people = [...(data?.people ?? [])].sort((a, b) => (sort === "name" ? a.name.localeCompare(b.name) : (b[sort] ?? -1) - (a[sort] ?? -1) || a.name.localeCompare(b.name)));
  return (
    <section className="orion-panel p-4">
      <header className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-prose text-xs text-muted-foreground">Choose a name to see their profile; opening one is recorded in the audit log. Compare size points as well as counts, because one large task can be more work than several small ones.</p>
        <Period days={days} onChange={setDays} />
      </header>
      {isLoading ? <div className="h-40 animate-pulse rounded-lg bg-foreground/5" aria-busy="true" /> : isError ? <p role="alert" className="py-4 text-xs text-destructive">{friendlyError(error)}</p> : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[46rem] text-sm">
            <thead><tr className="text-xs text-muted-foreground">
              {COLUMNS.map(([key, label]) => <th key={key} aria-sort={sort === key ? (key === "name" ? "ascending" : "descending") : undefined} className={cn("py-1.5 font-medium", key === "name" ? "text-left" : "text-right")}><button type="button" onClick={() => setSort(key)} className={cn("inline-flex items-center gap-1 hover:text-foreground", sort === key && "text-foreground")}>{label}{sort === key ? <ArrowDown className="h-3 w-3" aria-hidden="true" /> : null}</button></th>)}
            </tr></thead>
            <tbody className="divide-y divide-border tabular-nums">
              {people.map((p) => (
                <tr key={p.id} className="text-right text-muted-foreground">
                  <td className="py-2.5 text-left"><button type="button" onClick={() => setOpen(p.id)} className="inline-flex items-center gap-2 font-medium text-foreground hover:text-primary">{p.name}<LevelBadge level={p.level} /></button></td>
                  <td className="text-foreground">{p.done}</td><td>{p.points}</td><td>{p.early}</td><td>{p.on_time}</td><td>{p.late}</td><td className="text-foreground">{inTime(p)}</td><td>{p.average_delay_days ? plural(p.average_delay_days, "day") : "—"}</td><td className={cn(p.overdue > 0 && "font-medium text-destructive")}>{p.overdue}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
